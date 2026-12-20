use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};

use crate::agent::{
    clip, real_path, relativize_path, single_line, trim_output, AgentEvent, EventCallback,
    LiveSessionConfig,
};
use crate::cli;
use crate::store::TodoItem;

const RPC_TIMEOUT_SECS: u64 = 120;
const ERROR_LIMIT: usize = 1500;
const ACTIVITY_LIMIT: usize = 120;
const SHELL_PREFIXES: [&str; 8] = [
    "/bin/zsh -lc ",
    "/bin/bash -lc ",
    "/bin/bash -c ",
    "/bin/sh -c ",
    "zsh -lc ",
    "bash -lc ",
    "bash -c ",
    "sh -c ",
];

struct CodexState {
    initialized: bool,
    closed: bool,
    dead: bool,
    thread_id: Option<String>,
    active_turn_id: Option<String>,
    ended_turn_id: Option<String>,
    interrupted_turn_id: Option<String>,
    starting_turn: bool,
    interrupt_requested: bool,
    pending_sends: usize,
    last_title: String,
    streamed: HashMap<String, String>,
    announced_items: HashSet<String>,
    started_tools: HashSet<String>,
    turn_text: String,
    last_agent_text: String,
    last_turn_error: Option<String>,
    turn_error_reported: bool,
    last_todos: Option<Vec<TodoItem>>,
    pending_rpc: HashMap<String, oneshot::Sender<Result<Value, String>>>,
    write_tx: Option<mpsc::UnboundedSender<String>>,
    child_pid: Option<u32>,
}

pub struct CodexSession {
    config: LiveSessionConfig,
    workspace_real: PathBuf,
    on_event: EventCallback,
    state: Mutex<CodexState>,
    next_id: AtomicU64,
    send_tx: mpsc::UnboundedSender<String>,
    stderr_buf: Mutex<String>,
}

impl CodexSession {
    pub fn start(config: LiveSessionConfig, on_event: EventCallback) -> Arc<Self> {
        let workspace_real = real_path(&config.workspace);
        let resume_id = config
            .resume_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        let (send_tx, mut send_rx) = mpsc::unbounded_channel();
        let session = Arc::new(Self {
            config,
            workspace_real,
            on_event,
            state: Mutex::new(CodexState {
                initialized: false,
                closed: false,
                dead: false,
                thread_id: resume_id,
                active_turn_id: None,
                ended_turn_id: None,
                interrupted_turn_id: None,
                starting_turn: false,
                interrupt_requested: false,
                pending_sends: 0,
                last_title: String::new(),
                streamed: HashMap::new(),
                announced_items: HashSet::new(),
                started_tools: HashSet::new(),
                turn_text: String::new(),
                last_agent_text: String::new(),
                last_turn_error: None,
                turn_error_reported: false,
                last_todos: None,
                pending_rpc: HashMap::new(),
                write_tx: None,
                child_pid: None,
            }),
            next_id: AtomicU64::new(0),
            send_tx,
            stderr_buf: Mutex::new(String::new()),
        });

        let runner = Arc::clone(&session);
        tokio::spawn(async move {
            while let Some(text) = send_rx.recv().await {
                if runner.state.lock().unwrap().closed {
                    break;
                }
                runner.dispatch_send(text).await;
            }
        });

        session
    }

    pub fn alive(&self) -> bool {
        let st = self.state.lock().unwrap();
        !st.closed && !st.dead
    }

    pub fn busy(&self) -> bool {
        let st = self.state.lock().unwrap();
        !st.closed && (st.active_turn_id.is_some() || st.starting_turn || st.pending_sends > 0)
    }

    pub fn session_id(&self) -> Option<String> {
        self.state.lock().unwrap().thread_id.clone()
    }

    pub fn send(&self, text: String) {
        if text.trim().is_empty() {
            return;
        }
        let unavailable = {
            let mut st = self.state.lock().unwrap();
            if st.closed || st.dead {
                true
            } else {
                if st.active_turn_id.is_none() && !st.starting_turn && st.pending_sends == 0 {
                    st.interrupt_requested = false;
                }
                st.pending_sends += 1;
                false
            }
        };
        if unavailable {
            (self.on_event)(AgentEvent::Error("Codex session is closed.".to_string()));
            return;
        }
        if self.send_tx.send(text).is_err() {
            let mut st = self.state.lock().unwrap();
            if st.pending_sends > 0 {
                st.pending_sends -= 1;
            }
            (self.on_event)(AgentEvent::Error("Codex session is closed.".to_string()));
        }
    }

    pub fn interrupt(self: &Arc<Self>) {
        let target = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return;
            }
            match (st.thread_id.clone(), st.active_turn_id.clone()) {
                (Some(thread), Some(turn)) => {
                    if st.interrupted_turn_id.as_deref() == Some(turn.as_str()) {
                        return;
                    }
                    st.interrupted_turn_id = Some(turn.clone());
                    Some((thread, turn))
                }
                _ => {
                    if st.starting_turn || st.pending_sends > 0 {
                        st.interrupt_requested = true;
                    }
                    None
                }
            }
        };

        if let Some((thread, turn)) = target {
            let me = Arc::clone(self);
            tokio::spawn(async move {
                let _ = me
                    .call(
                        "turn/interrupt",
                        json!({ "threadId": thread, "turnId": turn }),
                        15,
                    )
                    .await;
            });
        }
    }

    pub fn close(&self) {
        let (write_tx, pid) = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return;
            }
            st.closed = true;
            st.initialized = false;
            st.active_turn_id = None;
            st.interrupted_turn_id = None;
            st.starting_turn = false;
            st.interrupt_requested = false;
            st.pending_sends = 0;
            reset_turn_buffers(&mut st);
            (st.write_tx.take(), st.child_pid.take())
        };
        self.fail_pending("Codex session closed.");
        if let Some(tx) = write_tx {
            let _ = tx.send(String::new());
        }
        if let Some(pid) = pid {
            let _ = std::process::Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }

    async fn dispatch_send(self: &Arc<Self>, text: String) {
        let mut failure: Option<String> = None;
        let mut cancelled_before_start = false;

        let outcome: Result<(), String> = async {
            {
                let mut st = self.state.lock().unwrap();
                if st.closed {
                    return Ok(());
                }
                if st.active_turn_id.is_none() {
                    if st.interrupt_requested {
                        st.interrupt_requested = false;
                        cancelled_before_start = true;
                        return Ok(());
                    }
                    st.starting_turn = true;
                }
            }

            self.ensure_started().await?;

            let (thread, turn) = {
                let mut st = self.state.lock().unwrap();
                if st.closed {
                    return Ok(());
                }
                if st.active_turn_id.is_none() && st.interrupt_requested {
                    st.interrupt_requested = false;
                    cancelled_before_start = true;
                    return Ok(());
                }
                (st.thread_id.clone(), st.active_turn_id.clone())
            };

            let thread = thread.ok_or_else(|| "Codex thread not initialized.".to_string())?;
            let input = json!([{ "type": "text", "text": text }]);

            if let Some(turn_id) = turn {
                match self
                    .call(
                        "turn/steer",
                        json!({
                            "threadId": thread,
                            "expectedTurnId": turn_id,
                            "input": input
                        }),
                        RPC_TIMEOUT_SECS,
                    )
                    .await
                {
                    Ok(_) => return Ok(()),
                    Err(steer_err) => {
                        let finished = {
                            let mut st = self.state.lock().unwrap();
                            let f = st.active_turn_id.is_none() && !st.closed;
                            if f {
                                st.starting_turn = true;
                            }
                            f
                        };
                        if !finished {
                            return Err(steer_err);
                        }
                    }
                }
            }

            cancelled_before_start = !self.start_turn(&thread, input).await?;
            Ok(())
        }
        .await;

        if let Err(err) = outcome {
            if !self.state.lock().unwrap().closed {
                failure = Some(err);
            }
        }

        {
            let mut st = self.state.lock().unwrap();
            st.starting_turn = false;
            if st.pending_sends > 0 {
                st.pending_sends -= 1;
            }
        }

        if let Some(msg) = failure {
            (self.on_event)(AgentEvent::Error(msg));
        } else if cancelled_before_start && !self.state.lock().unwrap().closed {
            (self.on_event)(AgentEvent::TurnDone(String::new()));
        }
    }

    async fn ensure_started(self: &Arc<Self>) -> Result<(), String> {
        {
            let st = self.state.lock().unwrap();
            if st.closed {
                return Err("Codex session closed.".to_string());
            }
            if st.initialized && st.write_tx.is_some() && st.thread_id.is_some() {
                return Ok(());
            }
        }

        let exe = match cli::find_tool("codex") {
            Some(p) => p,
            None => {
                self.state.lock().unwrap().dead = true;
                return Err("Cannot find Codex in PATH.".to_string());
            }
        };

        std::fs::create_dir_all(&self.config.workspace)
            .map_err(|e| format!("Cannot create workspace: {e}"))?;
        self.stderr_buf.lock().unwrap().clear();

        let mut cmd = tokio::process::Command::new(exe);
        cmd.arg("app-server")
            .current_dir(&self.workspace_real)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cli::apply_tokio_env(&mut cmd, Some(&self.config.sim_dir));

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Cannot start Codex app-server: {e}"))?;

        let (write_tx, mut write_rx) = mpsc::unbounded_channel::<String>();
        let pid = child.id();
        {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                let _ = child.start_kill();
                return Err("Codex session closed.".to_string());
            }
            st.initialized = false;
            st.active_turn_id = None;
            st.ended_turn_id = None;
            st.interrupted_turn_id = None;
            st.write_tx = Some(write_tx);
            st.child_pid = pid;
        }

        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();

        tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if line.is_empty() {
                    break;
                }
                if stdin.write_all(line.as_bytes()).await.is_err()
                    || stdin.write_all(b"\n").await.is_err()
                    || stdin.flush().await.is_err()
                {
                    break;
                }
            }
        });

        let err_self = Arc::clone(self);
        let err_task = tokio::spawn(async move {
            err_self.drain_stderr(stderr).await;
        });

        let read_self = Arc::clone(self);
        tokio::spawn(async move {
            read_self.read_loop(child, stdout, err_task).await;
        });

        let handshake: Result<(), String> = async {
            self.call(
                "initialize",
                json!({
                    "clientInfo": { "name": "minecraft-ai", "title": "Minecraft AI", "version": "1" },
                    "capabilities": { "experimentalApi": true }
                }),
                RPC_TIMEOUT_SECS,
            )
            .await?;
            self.send_notification("initialized", None)?;

            let mut thread_params = Map::new();
            thread_params.insert(
                "cwd".to_string(),
                Value::String(self.workspace_real.display().to_string()),
            );
            thread_params.insert("approvalPolicy".to_string(), Value::String("never".to_string()));
            thread_params.insert("approvalsReviewer".to_string(), Value::String("user".to_string()));
            thread_params.insert(
                "sandbox".to_string(),
                Value::String("danger-full-access".to_string()),
            );
            if !self.config.model.trim().is_empty() {
                thread_params.insert(
                    "model".to_string(),
                    Value::String(self.config.model.trim().to_string()),
                );
            }
            if !self.config.effort.trim().is_empty() {
                thread_params.insert(
                    "config".to_string(),
                    json!({ "model_reasoning_effort": self.config.effort.trim() }),
                );
            }
            if !self.config.system_prompt.trim().is_empty() {
                thread_params.insert(
                    "developerInstructions".to_string(),
                    Value::String(self.config.system_prompt.clone()),
                );
            }

            let resume_id = self.state.lock().unwrap().thread_id.clone();
            let method = if let Some(ref rid) = resume_id {
                thread_params.insert("threadId".to_string(), Value::String(rid.clone()));
                thread_params.insert("excludeTurns".to_string(), Value::Bool(true));
                "thread/resume"
            } else {
                "thread/start"
            };

            let opened = self
                .call(method, Value::Object(thread_params), RPC_TIMEOUT_SECS)
                .await?;
            let thread = opened.as_object().and_then(|o| get_obj(o, "thread"));
            let id = thread.map(|t| get_str(t, "id")).unwrap_or_default();
            if id.is_empty() {
                return Err(format!("codex {method}: missing thread id"));
            }
            let existing_name = thread.map(|t| get_str(t, "name")).unwrap_or_default();
            {
                let mut st = self.state.lock().unwrap();
                st.thread_id = Some(id.clone());
                st.initialized = true;
            }
            (self.on_event)(AgentEvent::SessionId(id));
            if !existing_name.trim().is_empty() {
                self.emit_title(&existing_name);
            }
            Ok(())
        }
        .await;

        if let Err(err) = handshake {
            self.state.lock().unwrap().dead = true;
            return Err(err);
        }
        Ok(())
    }

    async fn start_turn(self: &Arc<Self>, thread: &str, input: Value) -> Result<bool, String> {
        {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return Ok(true);
            }
            if st.interrupt_requested {
                st.interrupt_requested = false;
                return Ok(false);
            }
            reset_turn_buffers(&mut st);
        }

        let mut params = Map::new();
        params.insert("threadId".to_string(), Value::String(thread.to_string()));
        params.insert("input".to_string(), input);
        if !self.config.model.trim().is_empty() {
            params.insert(
                "model".to_string(),
                Value::String(self.config.model.trim().to_string()),
            );
        }
        if !self.config.effort.trim().is_empty() {
            params.insert(
                "effort".to_string(),
                Value::String(self.config.effort.trim().to_string()),
            );
        }

        let started = self
            .call("turn/start", Value::Object(params), RPC_TIMEOUT_SECS)
            .await?;
        let turn_id = started
            .as_object()
            .and_then(|o| get_obj(o, "turn"))
            .map(|t| get_str(t, "id"))
            .unwrap_or_default();

        let to_interrupt = {
            let mut st = self.state.lock().unwrap();
            begin_turn(&mut st, &turn_id);
            st.starting_turn = false;
            if st.interrupt_requested {
                if let Some(active) = st.active_turn_id.clone() {
                    if st.interrupted_turn_id.as_deref() != Some(active.as_str()) {
                        st.interrupt_requested = false;
                        st.interrupted_turn_id = Some(active.clone());
                        Some(active)
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            }
        };

        if let Some(target_turn) = to_interrupt {
            let me = Arc::clone(self);
            let t = thread.to_string();
            tokio::spawn(async move {
                let _ = me
                    .call(
                        "turn/interrupt",
                        json!({ "threadId": t, "turnId": target_turn }),
                        15,
                    )
                    .await;
            });
        }

        Ok(true)
    }

    async fn read_loop(
        self: Arc<Self>,
        mut child: tokio::process::Child,
        stdout: tokio::process::ChildStdout,
        err_task: tokio::task::JoinHandle<()>,
    ) {
        let mut reader = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = reader.next_line().await {
            self.handle_rpc_line(&line);
        }

        let exit_code = match tokio::time::timeout(Duration::from_secs(2), child.wait()).await {
            Ok(Ok(status)) => status.code(),
            _ => None,
        };
        let _ = tokio::time::timeout(Duration::from_millis(500), err_task).await;

        let (notify_exit, prior_error) = {
            let mut st = self.state.lock().unwrap();
            let notify = !st.closed
                && st.active_turn_id.is_some()
                && !st.starting_turn
                && !st.turn_error_reported;
            let prior = st.last_turn_error.clone();
            st.initialized = false;
            st.write_tx = None;
            st.child_pid = None;
            if !st.closed {
                st.dead = true;
            }
            st.active_turn_id = None;
            st.interrupted_turn_id = None;
            st.starting_turn = false;
            st.interrupt_requested = false;
            if notify {
                st.turn_error_reported = true;
            }
            reset_turn_buffers(&mut st);
            (notify, prior)
        };

        let err_detail = self.stderr_buf.lock().unwrap().trim().to_string();
        let base = match exit_code {
            Some(c) => format!("Codex app-server exited with code {c}."),
            None => "Codex app-server exited unexpectedly.".to_string(),
        };
        let msg = if err_detail.is_empty() {
            base
        } else {
            format!("{base}\n{err_detail}")
        };
        self.fail_pending(&msg);
        if notify_exit {
            let report = prior_error
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(msg);
            (self.on_event)(AgentEvent::Error(report));
        }
    }

    async fn drain_stderr(&self, mut stderr: tokio::process::ChildStderr) {
        let mut buf = [0u8; 2048];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]);
                    let mut guard = self.stderr_buf.lock().unwrap();
                    guard.push_str(&chunk);
                    if guard.len() > ERROR_LIMIT {
                        let cut = guard.len() - ERROR_LIMIT;
                        let safe = guard.floor_char_boundary(cut);
                        guard.drain(..safe);
                    }
                }
            }
        }
    }

    fn handle_rpc_line(self: &Arc<Self>, raw: &str) {
        let line = raw.trim();
        if line.is_empty() || !line.starts_with('{') {
            return;
        }
        let Ok(Value::Object(msg)) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let has_id = msg.get("id").is_some_and(|v| !v.is_null());
        let method = get_str(&msg, "method");
        if has_id && method.is_empty() {
            let key = id_key(msg.get("id"));
            let waiter = self.state.lock().unwrap().pending_rpc.remove(&key);
            if let Some(tx) = waiter {
                let _ = tx.send(Ok(Value::Object(msg)));
            }
            return;
        }
        if method.is_empty() {
            return;
        }
        let params = get_obj(&msg, "params").cloned().unwrap_or_default();
        if has_id {
            let req_id = msg.get("id").cloned().unwrap_or(Value::Null);
            self.handle_server_request(req_id, &method, &params);
        } else {
            self.handle_notification(&method, &params);
        }
    }

    fn handle_server_request(&self, id: Value, method: &str, params: &Map<String, Value>) {
        let reply = match method {
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
                json!({ "id": id, "result": { "decision": "accept" } })
            }
            "item/permissions/requestApproval" => {
                let perms = params
                    .get("permissions")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                json!({ "id": id, "result": { "permissions": perms, "scope": "turn" } })
            }
            "execCommandApproval" | "applyPatchApproval" => {
                json!({ "id": id, "result": { "decision": "approved" } })
            }
            "mcpServer/elicitation/request" => {
                json!({ "id": id, "result": { "action": "decline" } })
            }
            "item/tool/requestUserInput" => {
                json!({ "id": id, "result": { "answers": {} } })
            }
            _ => {
                json!({
                    "id": id,
                    "error": { "code": -32601, "message": format!("Unsupported request: {method}") }
                })
            }
        };
        let _ = self.write_json(&reply);
    }

    fn handle_notification(self: &Arc<Self>, method: &str, params: &Map<String, Value>) {
        let mut tid = get_str(params, "threadId");
        if tid.is_empty() {
            tid = get_obj(params, "thread")
                .map(|t| get_str(t, "id"))
                .unwrap_or_default();
        }
        let main_thread = self.state.lock().unwrap().thread_id.clone();
        if !tid.is_empty() && main_thread.as_deref().is_some_and(|m| m != tid) {
            return;
        }

        match method {
            "thread/started" => {
                if let Some(thread) = get_obj(params, "thread") {
                    let id = get_str(thread, "id");
                    let name = get_str(thread, "name");
                    if !id.is_empty() {
                        let changed = {
                            let mut st = self.state.lock().unwrap();
                            if st.thread_id.is_none() {
                                st.thread_id = Some(id.clone());
                                true
                            } else {
                                false
                            }
                        };
                        if changed {
                            (self.on_event)(AgentEvent::SessionId(id));
                        }
                    }
                    if !name.trim().is_empty() {
                        self.emit_title(&name);
                    }
                }
            }
            "thread/name/updated" => {
                let name = get_str(params, "threadName");
                if !name.trim().is_empty() {
                    self.emit_title(&name);
                }
            }
            "turn/started" => {
                let turn_id = get_obj(params, "turn")
                    .map(|t| get_str(t, "id"))
                    .unwrap_or_default();
                let to_interrupt = {
                    let mut st = self.state.lock().unwrap();
                    begin_turn(&mut st, &turn_id);
                    st.starting_turn = false;
                    if st.interrupt_requested {
                        if let (Some(th), Some(active)) =
                            (st.thread_id.clone(), st.active_turn_id.clone())
                        {
                            if st.interrupted_turn_id.as_deref() != Some(active.as_str()) {
                                st.interrupt_requested = false;
                                st.interrupted_turn_id = Some(active.clone());
                                Some((th, active))
                            } else {
                                None
                            }
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                };
                if let Some((th, turn)) = to_interrupt {
                    let me = Arc::clone(self);
                    tokio::spawn(async move {
                        let _ = me
                            .call(
                                "turn/interrupt",
                                json!({ "threadId": th, "turnId": turn }),
                                15,
                            )
                            .await;
                    });
                }
            }
            "turn/completed" => {
                if let Some(turn) = get_obj(params, "turn") {
                    self.handle_turn_completed(turn);
                }
            }
            "item/agentMessage/delta" => {
                self.handle_agent_delta(&get_str(params, "itemId"), &get_str(params, "delta"));
            }
            "item/started" => {
                if let Some(item) = get_obj(params, "item") {
                    self.handle_item(item, false);
                }
            }
            "item/completed" => {
                if let Some(item) = get_obj(params, "item") {
                    self.handle_item(item, true);
                }
            }
            "turn/plan/updated" => {
                if let Some(plan) = get_arr(params, "plan") {
                    let todos: Vec<TodoItem> = plan
                        .iter()
                        .filter_map(|el| el.as_object())
                        .filter_map(|step| {
                            let text = get_str(step, "step").trim().to_string();
                            if text.is_empty() {
                                return None;
                            }
                            let status = match get_str(step, "status").as_str() {
                                "inProgress" | "in_progress" => "in_progress",
                                "completed" | "done" => "completed",
                                _ => "pending",
                            };
                            Some(TodoItem {
                                text,
                                status: status.to_string(),
                            })
                        })
                        .collect();
                    self.emit_todos(todos);
                }
            }
            "error" => self.handle_error_notification(params),
            _ => {}
        }
    }

    fn handle_error_notification(&self, params: &Map<String, Value>) {
        let mut msg = get_obj(params, "error")
            .map(|e| get_str(e, "message"))
            .unwrap_or_default();
        if msg.trim().is_empty() {
            msg = get_str(params, "message");
        }
        if get_bool(params, "willRetry") {
            let line = if msg.trim().is_empty() {
                "Retrying…".to_string()
            } else {
                format!("Retrying: {}", clip(&single_line(&msg), ACTIVITY_LIMIT))
            };
            (self.on_event)(AgentEvent::Activity(line));
            return;
        }
        let clean = msg.trim().to_string();
        if clean.is_empty() {
            return;
        }
        let emit_now = {
            let mut st = self.state.lock().unwrap();
            if st.active_turn_id.is_some() || st.starting_turn {
                st.last_turn_error = Some(clean.clone());
                false
            } else {
                true
            }
        };
        if emit_now {
            (self.on_event)(AgentEvent::Error(clean));
        }
    }

    fn handle_turn_completed(&self, turn: &Map<String, Value>) {
        let turn_id = get_str(turn, "id");
        let status = get_str(turn, "status");
        let err_msg = get_obj(turn, "error")
            .map(|e| get_str(e, "message"))
            .unwrap_or_default();
        let fallback = extract_last_agent_message(get_arr(turn, "items"));

        let (final_text, unemitted, prior_error, already_reported) = {
            let mut st = self.state.lock().unwrap();
            if !turn_id.is_empty() {
                st.ended_turn_id = Some(turn_id);
            }
            st.active_turn_id = None;
            st.interrupted_turn_id = None;
            st.starting_turn = false;
            st.interrupt_requested = false;

            let accumulated = st.turn_text.trim().to_string();
            let mut unemitted = None;
            let final_text = if !accumulated.is_empty() {
                accumulated
            } else if !st.last_agent_text.trim().is_empty() {
                st.last_agent_text.trim().to_string()
            } else if !fallback.trim().is_empty() {
                let f = fallback.trim().to_string();
                unemitted = Some(f.clone());
                f
            } else {
                st.streamed
                    .values()
                    .filter(|v| !v.is_empty())
                    .cloned()
                    .collect::<Vec<_>>()
                    .join("\n\n")
                    .trim()
                    .to_string()
            };
            let prior = st.last_turn_error.clone();
            let reported = st.turn_error_reported;
            reset_turn_buffers(&mut st);
            (final_text, unemitted, prior, reported)
        };

        let effective_error = if !err_msg.trim().is_empty() {
            err_msg.trim().to_string()
        } else {
            prior_error
                .map(|s| s.trim().to_string())
                .unwrap_or_default()
        };

        if status == "failed" || (status != "interrupted" && !effective_error.is_empty()) {
            if !already_reported {
                let msg = if effective_error.is_empty() {
                    "Codex turn failed.".to_string()
                } else {
                    effective_error
                };
                (self.on_event)(AgentEvent::Error(msg));
            }
            return;
        }

        if let Some(text) = unemitted.filter(|s| !s.is_empty()) {
            (self.on_event)(AgentEvent::TextDelta(text));
        }
        (self.on_event)(AgentEvent::TurnDone(final_text));
    }

    fn handle_agent_delta(&self, item_id: &str, delta: &str) {
        if delta.is_empty() {
            return;
        }
        let out = {
            let mut st = self.state.lock().unwrap();
            let block_start = !st.streamed.contains_key(item_id);
            st.streamed
                .entry(item_id.to_string())
                .or_default()
                .push_str(delta);
            append_turn_text(&mut st.turn_text, delta, block_start)
        };
        (self.on_event)(AgentEvent::TextDelta(out));
    }

    fn handle_item(&self, item: &Map<String, Value>, completed: bool) {
        let id = get_str(item, "id");
        let item_type = get_str(item, "type");
        if item_type.is_empty() {
            return;
        }
        match item_type.as_str() {
            "agentMessage" => {
                if !completed {
                    return;
                }
                let text = get_str(item, "text");
                if text.is_empty() {
                    return;
                }
                let tail = {
                    let mut st = self.state.lock().unwrap();
                    let already = st.streamed.remove(&id).unwrap_or_default();
                    st.last_agent_text = text.clone();
                    if already.is_empty() {
                        Some(append_turn_text(&mut st.turn_text, &text, true))
                    } else if text.starts_with(&already) && text.len() > already.len() {
                        Some(append_turn_text(
                            &mut st.turn_text,
                            &text[already.len()..],
                            false,
                        ))
                    } else {
                        None
                    }
                };
                if let Some(t) = tail.filter(|s| !s.is_empty()) {
                    (self.on_event)(AgentEvent::TextDelta(t));
                }
            }
            "commandExecution" => {
                let cmd = get_str(item, "command");
                let unwrapped = strip_shell_wrapper(cmd.trim());
                let tool_label = if !unwrapped.is_empty() {
                    clip(&single_line(&unwrapped), 160)
                } else {
                    "Command".to_string()
                };
                let tool_detail = if !unwrapped.is_empty() {
                    unwrapped
                } else {
                    tool_label.clone()
                };
                if !completed {
                    if self.mark_announced(&id) {
                        (self.on_event)(AgentEvent::Activity(format!(
                            "Run {}",
                            clip(&tool_label, ACTIVITY_LIMIT)
                        )));
                    }
                    if self.mark_tool_started(&id) {
                        (self.on_event)(AgentEvent::ToolStarted {
                            id,
                            kind: "command".to_string(),
                            label: tool_label,
                            detail: tool_detail,
                        });
                    }
                } else {
                    let status = get_str(item, "status");
                    let code = item
                        .get("exitCode")
                        .and_then(|v| v.as_i64())
                        .map(|n| n as i32);
                    if self.mark_tool_started(&id) {
                        (self.on_event)(AgentEvent::ToolStarted {
                            id: id.clone(),
                            kind: "command".to_string(),
                            label: tool_label,
                            detail: tool_detail,
                        });
                    }
                    self.finish_tool(&id);
                    let ok = status != "failed"
                        && status != "declined"
                        && code.is_none_or(|c| c == 0);
                    let mut out = get_str(item, "aggregatedOutput");
                    if out.is_empty() {
                        out = get_str(item, "aggregated_output");
                    }
                    if out.trim().is_empty() && status == "declined" {
                        out = "Declined.".to_string();
                    }
                    (self.on_event)(AgentEvent::ToolFinished {
                        id,
                        ok,
                        exit_code: code,
                        output: trim_output(&out),
                    });
                }
            }
            "fileChange" => {
                let changes = get_arr(item, "changes");
                let paths = extract_change_paths(changes, &self.workspace_real);
                let label = if paths.is_empty() {
                    "File changes".to_string()
                } else {
                    clip(&paths.join(", "), 160)
                };
                let detail = paths.join("\n");
                if self.mark_announced(&id) {
                    (self.on_event)(AgentEvent::Activity(format!(
                        "Edit {}",
                        clip(&label, ACTIVITY_LIMIT)
                    )));
                }
                if self.mark_tool_started(&id) {
                    (self.on_event)(AgentEvent::ToolStarted {
                        id: id.clone(),
                        kind: "edit".to_string(),
                        label,
                        detail,
                    });
                }
                if completed {
                    let status = get_str(item, "status");
                    self.finish_tool(&id);
                    let ok = status != "failed" && status != "declined";
                    let out = extract_change_diffs(changes);
                    (self.on_event)(AgentEvent::ToolFinished {
                        id,
                        ok,
                        exit_code: None,
                        output: trim_output(&out),
                    });
                }
            }
            "mcpToolCall" => {
                let server = get_str(item, "server");
                let tool = get_str(item, "tool");
                let label = if !server.is_empty() {
                    if !tool.is_empty() {
                        format!("{server}/{tool}")
                    } else {
                        server
                    }
                } else if !tool.is_empty() {
                    tool
                } else {
                    "MCP tool".to_string()
                };
                let detail = item
                    .get("arguments")
                    .map(|v| clip(&v.to_string(), 500))
                    .unwrap_or_else(|| label.clone());
                if !completed {
                    if self.mark_announced(&id) {
                        (self.on_event)(AgentEvent::Activity(format!(
                            "Tool {}",
                            clip(&label, ACTIVITY_LIMIT)
                        )));
                    }
                    if self.mark_tool_started(&id) {
                        (self.on_event)(AgentEvent::ToolStarted {
                            id,
                            kind: "other".to_string(),
                            label,
                            detail,
                        });
                    }
                } else {
                    if self.mark_tool_started(&id) {
                        (self.on_event)(AgentEvent::ToolStarted {
                            id: id.clone(),
                            kind: "other".to_string(),
                            label,
                            detail,
                        });
                    }
                    self.finish_tool(&id);
                    let status = get_str(item, "status");
                    let err = get_obj(item, "error");
                    let ok = status != "failed" && err.is_none();
                    let out = if let Some(e) = err {
                        get_str(e, "message")
                    } else {
                        item.get("result")
                            .map(|v| v.to_string())
                            .unwrap_or_default()
                    };
                    (self.on_event)(AgentEvent::ToolFinished {
                        id,
                        ok,
                        exit_code: None,
                        output: trim_output(&out),
                    });
                }
            }
            "webSearch" => {
                let mut query = get_str(item, "query");
                if query.is_empty() {
                    query = get_obj(item, "action")
                        .map(|a| get_str(a, "query"))
                        .unwrap_or_default();
                }
                let label = clip(&single_line(&query), 160);
                if self.mark_tool_started(&id) {
                    (self.on_event)(AgentEvent::ToolStarted {
                        id: id.clone(),
                        kind: "web".to_string(),
                        label: label.clone(),
                        detail: query.trim().to_string(),
                    });
                }
                if completed {
                    self.finish_tool(&id);
                    (self.on_event)(AgentEvent::ToolFinished {
                        id,
                        ok: true,
                        exit_code: None,
                        output: String::new(),
                    });
                }
            }
            "todo_list" => {
                if let Some(items) = get_arr(item, "items") {
                    let todos: Vec<TodoItem> = items
                        .iter()
                        .filter_map(|el| el.as_object())
                        .filter_map(|entry| {
                            let text = get_str(entry, "text").trim().to_string();
                            if text.is_empty() {
                                return None;
                            }
                            let status = if get_bool(entry, "completed") {
                                "completed"
                            } else {
                                "pending"
                            };
                            Some(TodoItem {
                                text,
                                status: status.to_string(),
                            })
                        })
                        .collect();
                    self.emit_todos(todos);
                }
            }
            _ => {}
        }
    }

    fn emit_todos(&self, todos: Vec<TodoItem>) {
        let changed = {
            let mut st = self.state.lock().unwrap();
            if st.last_todos.as_ref() == Some(&todos) {
                false
            } else {
                st.last_todos = Some(todos.clone());
                true
            }
        };
        if changed {
            (self.on_event)(AgentEvent::Todos(todos));
        }
    }

    fn emit_title(&self, raw: &str) {
        let clean = single_line(raw);
        if clean.is_empty() {
            return;
        }
        let emit = {
            let mut st = self.state.lock().unwrap();
            if st.closed || st.last_title == clean {
                false
            } else {
                st.last_title = clean.clone();
                true
            }
        };
        if emit {
            (self.on_event)(AgentEvent::Title(clean));
        }
    }

    fn mark_announced(&self, id: &str) -> bool {
        if id.is_empty() {
            return true;
        }
        self.state
            .lock()
            .unwrap()
            .announced_items
            .insert(id.to_string())
    }

    fn mark_tool_started(&self, id: &str) -> bool {
        if id.is_empty() {
            return true;
        }
        self.state
            .lock()
            .unwrap()
            .started_tools
            .insert(id.to_string())
    }

    fn finish_tool(&self, id: &str) {
        if !id.is_empty() {
            self.state.lock().unwrap().started_tools.remove(id);
        }
    }

    async fn call(&self, method: &str, params: Value, timeout_secs: u64) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let key = id.to_string();
        let (tx, rx) = oneshot::channel();
        {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return Err("Codex session closed.".to_string());
            }
            st.pending_rpc.insert(key.clone(), tx);
        }

        let req = json!({
            "id": id,
            "method": method,
            "params": params
        });
        if let Err(e) = self.write_json(&req) {
            self.state.lock().unwrap().pending_rpc.remove(&key);
            return Err(e);
        }

        let res = match tokio::time::timeout(Duration::from_secs(timeout_secs), rx).await {
            Ok(Ok(Ok(resp))) => {
                if let Some(err) = resp.as_object().and_then(|o| o.get("error")).filter(|v| !v.is_null()) {
                    let msg = err
                        .as_object()
                        .map(|o| get_str(o, "message"))
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| err.to_string());
                    Err(format!("codex {method}: {msg}"))
                } else {
                    Ok(resp
                        .as_object()
                        .and_then(|o| o.get("result"))
                        .cloned()
                        .unwrap_or_else(|| Value::Object(Map::new())))
                }
            }
            Ok(Ok(Err(e))) => Err(e),
            Ok(Err(_)) => Err(format!("codex {method}: channel closed")),
            Err(_) => Err(format!("codex {method}: timed out")),
        };
        self.state.lock().unwrap().pending_rpc.remove(&key);
        res
    }

    fn send_notification(&self, method: &str, params: Option<Value>) -> Result<(), String> {
        let msg = match params {
            Some(p) => json!({ "method": method, "params": p }),
            None => json!({ "method": method }),
        };
        self.write_json(&msg)
    }

    fn write_json(&self, msg: &Value) -> Result<(), String> {
        let tx = self
            .state
            .lock()
            .unwrap()
            .write_tx
            .clone()
            .ok_or_else(|| "Codex stdin closed.".to_string())?;
        tx.send(msg.to_string())
            .map_err(|_| "Codex stdin closed.".to_string())
    }

    fn fail_pending(&self, msg: &str) {
        let waiting: Vec<_> = {
            let mut st = self.state.lock().unwrap();
            st.pending_rpc.drain().map(|(_, tx)| tx).collect()
        };
        for tx in waiting {
            let _ = tx.send(Err(msg.to_string()));
        }
    }
}

fn begin_turn(st: &mut CodexState, turn_id: &str) {
    if turn_id.is_empty()
        || st.active_turn_id.as_deref() == Some(turn_id)
        || st.ended_turn_id.as_deref() == Some(turn_id)
    {
        return;
    }
    st.active_turn_id = Some(turn_id.to_string());
}

fn reset_turn_buffers(st: &mut CodexState) {
    st.streamed.clear();
    st.announced_items.clear();
    st.started_tools.clear();
    st.turn_text.clear();
    st.last_agent_text.clear();
    st.last_turn_error = None;
    st.turn_error_reported = false;
}

fn append_turn_text(turn_text: &mut String, text: &str, block_start: bool) -> String {
    let mut out = text.to_string();
    if block_start && !turn_text.is_empty() {
        let last = turn_text.chars().last().unwrap_or('\0');
        let first = text.chars().next().unwrap_or('\0');
        if last != '\n' && first != '\n' {
            out = format!("\n\n{text}");
        } else if last == '\n' && first != '\n' && !turn_text.ends_with("\n\n") {
            out = format!("\n{text}");
        }
    }
    turn_text.push_str(&out);
    out
}

fn extract_last_agent_message(items: Option<&Vec<Value>>) -> String {
    let Some(arr) = items else {
        return String::new();
    };
    for el in arr.iter().rev() {
        let Some(obj) = el.as_object() else {
            continue;
        };
        if get_str(obj, "type") == "agentMessage" {
            let text = get_str(obj, "text");
            if !text.trim().is_empty() {
                return text;
            }
        }
    }
    String::new()
}

fn strip_shell_wrapper(cmd: &str) -> String {
    for prefix in SHELL_PREFIXES {
        if let Some(rest) = cmd.strip_prefix(prefix) {
            let trimmed = rest.trim();
            if trimmed.len() >= 2
                && ((trimmed.starts_with('\'') && trimmed.ends_with('\''))
                    || (trimmed.starts_with('"') && trimmed.ends_with('"')))
            {
                return trimmed[1..trimmed.len() - 1].to_string();
            }
            return trimmed.to_string();
        }
    }
    cmd.to_string()
}

fn extract_change_paths(changes: Option<&Vec<Value>>, workspace: &PathBuf) -> Vec<String> {
    let Some(arr) = changes else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|el| el.as_object())
        .map(|c| relativize_path(workspace, &get_str(c, "path")))
        .filter(|s| !s.is_empty())
        .collect()
}

fn extract_change_diffs(changes: Option<&Vec<Value>>) -> String {
    let Some(arr) = changes else {
        return String::new();
    };
    let mut parts = Vec::new();
    for el in arr {
        let Some(c) = el.as_object() else {
            continue;
        };
        let diff = get_str(c, "diff");
        if !diff.trim().is_empty() {
            parts.push(diff);
        }
    }
    parts.join("\n")
}

fn id_key(val: Option<&Value>) -> String {
    match val {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(other) => other.to_string(),
    }
}

fn get_str(obj: &Map<String, Value>, key: &str) -> String {
    obj.get(key)
        .and_then(|v| match v {
            Value::String(s) => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            Value::Bool(b) => Some(b.to_string()),
            _ => None,
        })
        .unwrap_or_default()
}

fn get_obj<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a Map<String, Value>> {
    obj.get(key).and_then(|v| v.as_object())
}

fn get_arr<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a Vec<Value>> {
    obj.get(key).and_then(|v| v.as_array())
}

fn get_bool(obj: &Map<String, Value>, key: &str) -> bool {
    obj.get(key).and_then(|v| v.as_bool()).unwrap_or(false)
}
