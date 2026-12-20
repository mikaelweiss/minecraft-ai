use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot, Notify};

use crate::agent::{
    clip, first_non_blank, real_path, relativize_path, single_line, trim_output, AgentEvent,
    EventCallback, LiveSessionConfig,
};
use crate::cli;
use crate::store::TodoItem;

const RPC_TIMEOUT_SECS: u64 = 120;
const PARK_QUIET_MS: u64 = 3000;
const ERROR_LIMIT: usize = 4096;
const ACTIVITY_CAP: usize = 160;
const TODO_CAP: usize = 100;
const TODO_TEXT_CAP: usize = 500;
const ACP_AUTH_REQUIRED: i64 = -32000;
const ACP_METHOD_NOT_FOUND: i64 = -32601;

struct AgyState {
    next_id: u64,
    ready: bool,
    closed: bool,
    turn_active: bool,
    text_ended: bool,
    auth_failed: bool,
    session_id: Option<String>,
    failure_message: Option<String>,
    turn_text: String,
    pending_prompts: VecDeque<String>,
    in_flight_prompts: HashSet<String>,
    parked_prompts: HashSet<String>,
    pending_rpc: HashMap<String, oneshot::Sender<Result<Value, String>>>,
    open_tools: HashSet<String>,
    commands: HashSet<String>,
    shells: HashSet<String>,
    tool_names: HashMap<String, String>,
    tool_labels: HashMap<String, String>,
    tool_emitted: HashMap<String, String>,
    tool_kinds: HashMap<String, String>,
    started_tools: HashSet<String>,
    park_seq: u64,
    last_title: String,
    last_todos: Option<Vec<TodoItem>>,
    child_pid: Option<u32>,
}

pub struct AgySession {
    config: LiveSessionConfig,
    workspace_real: PathBuf,
    on_event: EventCallback,
    state: Mutex<AgyState>,
    write_tx: mpsc::UnboundedSender<String>,
    prompt_notify: Notify,
    stderr_buf: Mutex<String>,
}

impl AgySession {
    pub fn start(config: LiveSessionConfig, on_event: EventCallback) -> Arc<Self> {
        let workspace_real = real_path(&config.workspace);
        let resume_id = config
            .resume_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        let (write_tx, write_rx) = mpsc::unbounded_channel();
        let session = Arc::new(Self {
            config,
            workspace_real,
            on_event,
            state: Mutex::new(AgyState {
                next_id: 0,
                ready: false,
                closed: false,
                turn_active: false,
                text_ended: false,
                auth_failed: false,
                session_id: resume_id,
                failure_message: None,
                turn_text: String::new(),
                pending_prompts: VecDeque::new(),
                in_flight_prompts: HashSet::new(),
                parked_prompts: HashSet::new(),
                pending_rpc: HashMap::new(),
                open_tools: HashSet::new(),
                commands: HashSet::new(),
                shells: HashSet::new(),
                tool_names: HashMap::new(),
                tool_labels: HashMap::new(),
                tool_emitted: HashMap::new(),
                tool_kinds: HashMap::new(),
                started_tools: HashSet::new(),
                park_seq: 0,
                last_title: String::new(),
                last_todos: None,
                child_pid: None,
            }),
            write_tx,
            prompt_notify: Notify::new(),
            stderr_buf: Mutex::new(String::new()),
        });

        let runner = Arc::clone(&session);
        tokio::spawn(async move {
            runner.run_session(write_rx).await;
        });

        session
    }

    pub fn alive(&self) -> bool {
        !self.state.lock().unwrap().closed
    }

    pub fn busy(&self) -> bool {
        let st = self.state.lock().unwrap();
        !st.closed
            && (st.turn_active || !st.pending_prompts.is_empty() || !st.in_flight_prompts.is_empty())
    }

    pub fn session_id(&self) -> Option<String> {
        self.state.lock().unwrap().session_id.clone()
    }

    pub fn send(&self, text: String) {
        if text.trim().is_empty() {
            return;
        }
        let err = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                Some(
                    st.failure_message
                        .clone()
                        .unwrap_or_else(|| "Antigravity session is closed.".to_string()),
                )
            } else {
                st.pending_prompts.push_back(text);
                None
            }
        };
        if let Some(msg) = err {
            (self.on_event)(AgentEvent::Error(msg));
        } else {
            self.prompt_notify.notify_one();
        }
    }

    pub fn interrupt(&self) {
        let (sid, send_cancel, dropped_queued) = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return;
            }
            let had_queued = !st.pending_prompts.is_empty();
            st.pending_prompts.clear();
            st.park_seq += 1;
            let send_cancel = !st.in_flight_prompts.is_empty()
                && st.session_id.as_deref().is_some_and(|s| !s.is_empty());
            let dropped_queued = had_queued && st.in_flight_prompts.is_empty();
            if dropped_queued {
                st.turn_active = false;
                st.turn_text.clear();
                st.text_ended = false;
            }
            (st.session_id.clone(), send_cancel, dropped_queued)
        };

        if dropped_queued {
            (self.on_event)(AgentEvent::TurnDone(String::new()));
        } else if send_cancel {
            if let Some(sid) = sid {
                let cancel = json!({
                    "jsonrpc": "2.0",
                    "method": "session/cancel",
                    "params": { "sessionId": sid }
                });
                let _ = self.write_tx.send(cancel.to_string());
            }
        }
    }

    pub fn close(&self) {
        let (cancel_sid, pid) = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return;
            }
            let cancel_sid = if !st.in_flight_prompts.is_empty() {
                st.session_id.clone().filter(|s| !s.is_empty())
            } else {
                None
            };
            st.closed = true;
            st.turn_active = false;
            st.in_flight_prompts.clear();
            st.parked_prompts.clear();
            st.pending_prompts.clear();
            st.open_tools.clear();
            st.commands.clear();
            st.shells.clear();
            st.tool_names.clear();
            st.tool_labels.clear();
            st.tool_emitted.clear();
            st.tool_kinds.clear();
            st.started_tools.clear();
            st.park_seq += 1;
            (cancel_sid, st.child_pid.take())
        };
        self.fail_pending_rpc("Antigravity session closed.");
        if let Some(sid) = cancel_sid {
            let cancel = json!({
                "jsonrpc": "2.0",
                "method": "session/cancel",
                "params": { "sessionId": sid }
            });
            let _ = self.write_tx.send(cancel.to_string());
        }
        let _ = self.write_tx.send(String::new());
        self.prompt_notify.notify_waiters();
        if let Some(pid) = pid {
            let _ = std::process::Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }

    async fn run_session(self: Arc<Self>, mut write_rx: mpsc::UnboundedReceiver<String>) {
        if let Err(e) = std::fs::create_dir_all(&self.config.workspace) {
            self.fail_session(format!("Cannot create workspace: {e}"));
            return;
        }
        let exe = match cli::find_tool("agy") {
            Some(p) => p,
            None => {
                self.fail_session("Cannot find Antigravity (agy) in PATH.".to_string());
                return;
            }
        };

        let mut cmd = tokio::process::Command::new(exe);
        cmd.args(["acp", "--dangerously-skip-permissions"])
            .current_dir(&self.workspace_real)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cli::apply_tokio_env(&mut cmd, Some(&self.config.sim_dir));
        cmd.env("AGY_CLI_DISABLE_AUTO_UPDATE", "true");

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.fail_session(format!("Cannot start Antigravity: {e}"));
                return;
            }
        };

        let pid = child.id();
        {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                let _ = child.start_kill();
                return;
            }
            st.child_pid = pid;
        }

        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();

        let err_self = Arc::clone(&self);
        let err_task = tokio::spawn(async move {
            err_self.collect_stderr(stderr).await;
        });

        let write_self = Arc::clone(&self);
        let writer_task = tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if line.is_empty() {
                    break;
                }
                if stdin.write_all(line.as_bytes()).await.is_err()
                    || stdin.write_all(b"\n").await.is_err()
                    || stdin.flush().await.is_err()
                {
                    write_self.fail_session("Antigravity stdin write failed.".to_string());
                    break;
                }
            }
        });

        let read_self = Arc::clone(&self);
        tokio::spawn(async move {
            read_self.read_loop(child, stdout, err_task).await;
        });

        if let Err(err) = self.handshake().await {
            self.fail_session(err);
            let _ = self.write_tx.send(String::new());
            let _ = writer_task.await;
            return;
        }

        // Dispatch loop for queued prompts
        loop {
            let next_prompt = {
                let mut st = self.state.lock().unwrap();
                if st.closed {
                    None
                } else if let Some(text) = st.pending_prompts.pop_front() {
                    st.park_seq += 1;
                    if !st.turn_active {
                        st.turn_active = true;
                        st.turn_text.clear();
                        st.text_ended = false;
                    } else if !st.turn_text.is_empty() {
                        st.text_ended = true;
                    }
                    st.next_id += 1;
                    let id = st.next_id;
                    let id_key = id.to_string();
                    st.in_flight_prompts.insert(id_key.clone());
                    let sid = st.session_id.clone().unwrap_or_default();
                    Some((id, id_key, sid, text))
                } else {
                    Some((0, String::new(), String::new(), String::new()))
                }
            };

            match next_prompt {
                None => break,
                Some((0, _, _, _)) => {
                    self.prompt_notify.notified().await;
                }
                Some((id, id_key, sid, text)) => {
                    let req = json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "method": "session/prompt",
                        "params": {
                            "sessionId": sid,
                            "prompt": [{ "type": "text", "text": text }]
                        }
                    });
                    if self.write_tx.send(req.to_string()).is_err() {
                        self.state.lock().unwrap().in_flight_prompts.remove(&id_key);
                        self.fail_session("Failed to send prompt to Antigravity.".to_string());
                        break;
                    }
                }
            }
        }

        let _ = writer_task.await;
    }

    async fn handshake(&self) -> Result<(), String> {
        let init_result = self
            .call(
                "initialize",
                json!({
                    "protocolVersion": 1,
                    "clientInfo": { "name": "minecraft-ai", "title": "Minecraft AI", "version": "1" },
                    "clientCapabilities": {
                        "fs": { "readTextFile": false, "writeTextFile": false },
                        "terminal": false
                    }
                }),
            )
            .await?;

        let version = init_result
            .as_object()
            .and_then(|o| get_obj(o, "agentInfo"))
            .map(|o| get_str(o, "version"))
            .unwrap_or_default();
        if is_too_old(&version) {
            return Err(format!(
                "Antigravity {} is too old for ACP: update Antigravity CLI to 1.5.1 or newer.",
                version.trim()
            ));
        }

        let resume_id = self
            .config
            .resume_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        let mut params = Map::new();
        params.insert(
            "cwd".to_string(),
            Value::String(self.workspace_real.display().to_string()),
        );
        params.insert("mcpServers".to_string(), Value::Array(Vec::new()));
        if !self.config.system_prompt.trim().is_empty() {
            params.insert(
                "_meta".to_string(),
                json!({
                    "antigravity": {
                        "systemPrompt": {
                            "append": self.config.system_prompt
                        }
                    }
                }),
            );
        }

        let method = if let Some(ref rid) = resume_id {
            params.insert("sessionId".to_string(), Value::String(rid.clone()));
            "session/resume"
        } else {
            "session/new"
        };

        let opened = self.call(method, Value::Object(params)).await?;
        let mut sid = opened
            .as_object()
            .map(|o| get_str(o, "sessionId"))
            .unwrap_or_default();
        if sid.is_empty() {
            sid = resume_id.unwrap_or_default();
        }
        if sid.is_empty() {
            return Err(format!("agy {method}: no session id"));
        }

        {
            let mut st = self.state.lock().unwrap();
            st.session_id = Some(sid.clone());
        }
        (self.on_event)(AgentEvent::SessionId(sid.clone()));

        let mut config_source = opened;
        let model = self.config.model.trim();
        if !model.is_empty() {
            let model_resp = self
                .call(
                    "session/set_config_option",
                    json!({
                        "sessionId": sid,
                        "configId": "model",
                        "value": model
                    }),
                )
                .await?;
            if model_resp
                .as_object()
                .is_some_and(|o| o.contains_key("configOptions"))
            {
                config_source = model_resp;
            }
        }
        let effort = self.config.effort.trim();
        if !effort.is_empty() && supports_config_option(&config_source, "thought_level", effort) {
            let _ = self
                .call(
                    "session/set_config_option",
                    json!({
                        "sessionId": sid,
                        "configId": "thought_level",
                        "value": effort
                    }),
                )
                .await?;
        }

        {
            let mut st = self.state.lock().unwrap();
            st.ready = true;
        }
        Ok(())
    }

    async fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let (tx, rx) = oneshot::channel();
        let (id, key) = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return Err("Antigravity session closed.".to_string());
            }
            st.next_id += 1;
            let id = st.next_id;
            let key = id.to_string();
            st.pending_rpc.insert(key.clone(), tx);
            (id, key)
        };

        let req = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        if self.write_tx.send(req.to_string()).is_err() {
            self.state.lock().unwrap().pending_rpc.remove(&key);
            return Err(format!("agy {method}: stdin closed"));
        }

        let res = match tokio::time::timeout(Duration::from_secs(RPC_TIMEOUT_SECS), rx).await {
            Ok(Ok(Ok(msg))) => {
                if let Some(err) = msg.as_object().and_then(|o| get_obj(o, "error")) {
                    Err(format_rpc_error(err))
                } else {
                    Ok(msg
                        .as_object()
                        .and_then(|o| o.get("result"))
                        .cloned()
                        .unwrap_or_else(|| Value::Object(Map::new())))
                }
            }
            Ok(Ok(Err(e))) => Err(e),
            Ok(Err(_)) => Err(format!("agy {method}: channel closed")),
            Err(_) => Err(format!("agy {method}: timed out waiting for response")),
        };
        self.state.lock().unwrap().pending_rpc.remove(&key);
        res
    }

    async fn read_loop(
        self: Arc<Self>,
        mut child: tokio::process::Child,
        stdout: tokio::process::ChildStdout,
        err_task: tokio::task::JoinHandle<()>,
    ) {
        let mut non_json_hint = String::new();
        let mut reader = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = reader.next_line().await {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if !trimmed.starts_with('{') {
                if is_auth_hint(trimmed) {
                    non_json_hint = trimmed.to_string();
                    self.state.lock().unwrap().auth_failed = true;
                }
                continue;
            }
            let Ok(Value::Object(msg)) = serde_json::from_str::<Value>(trimmed) else {
                if is_auth_hint(trimmed) {
                    non_json_hint = trimmed.to_string();
                    self.state.lock().unwrap().auth_failed = true;
                }
                continue;
            };
            self.dispatch(&msg);
        }

        let exit_code = match tokio::time::timeout(Duration::from_secs(2), child.wait()).await {
            Ok(Ok(status)) => status.code(),
            _ => None,
        };
        let _ = tokio::time::timeout(Duration::from_secs(1), err_task).await;

        let stderr = self.stderr_buf.lock().unwrap().trim().to_string();
        let (auth, should_fail) = {
            let st = self.state.lock().unwrap();
            let should_fail = !st.closed
                && (!st.ready
                    || st.turn_active
                    || !st.in_flight_prompts.is_empty()
                    || !st.pending_prompts.is_empty()
                    || exit_code.is_some_and(|c| c != 0));
            (st.auth_failed, should_fail)
        };
        let detail = if !non_json_hint.is_empty() {
            non_json_hint
        } else {
            stderr
        };
        let message = if auth {
            "Antigravity is not signed in. Run 'agy' and sign in with Google.".to_string()
        } else {
            let code_str = exit_code
                .map(|c| format!(" with code {c}"))
                .unwrap_or_default();
            if detail.is_empty() {
                format!("Antigravity exited{code_str}.")
            } else {
                format!("Antigravity exited{code_str}:\n{detail}")
            }
        };

        if should_fail {
            self.fail_session(message);
        } else {
            self.fail_pending_rpc(&message);
            let mut st = self.state.lock().unwrap();
            st.closed = true;
            st.park_seq += 1;
            self.prompt_notify.notify_waiters();
        }
    }

    async fn collect_stderr(&self, mut stderr: tokio::process::ChildStderr) {
        let mut buf = [0u8; 2048];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]);
                    if is_auth_hint(&chunk) {
                        self.state.lock().unwrap().auth_failed = true;
                    }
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

    fn dispatch(self: &Arc<Self>, msg: &Map<String, Value>) {
        let has_id = msg.get("id").is_some_and(|v| !v.is_null());
        let method = get_str(msg, "method");
        if has_id && method.is_empty() {
            self.handle_response(msg);
        } else if has_id {
            self.answer_request(msg);
        } else if method == "session/update" {
            if let Some(update) = get_obj(msg, "params").and_then(|p| get_obj(p, "update")) {
                self.handle_update(update);
            }
        }
    }

    fn handle_response(&self, msg: &Map<String, Value>) {
        let id = id_key(msg.get("id"));
        let (is_prompt, rpc) = {
            let mut st = self.state.lock().unwrap();
            if st.parked_prompts.remove(&id) {
                return;
            }
            if st.in_flight_prompts.contains(&id) {
                (true, None)
            } else {
                (false, st.pending_rpc.remove(&id))
            }
        };
        if is_prompt {
            self.handle_prompt_response(&id, msg);
        } else if let Some(tx) = rpc {
            let _ = tx.send(Ok(Value::Object(msg.clone())));
        }
    }

    fn handle_prompt_response(&self, id: &str, msg: &Map<String, Value>) {
        let error_text = get_obj(msg, "error").map(format_rpc_error);
        let (done, final_text) = {
            let mut st = self.state.lock().unwrap();
            st.in_flight_prompts.remove(id);
            if !st.turn_text.is_empty() {
                st.text_ended = true;
            }
            if st.in_flight_prompts.is_empty() && st.pending_prompts.is_empty() {
                st.park_seq += 1;
                st.turn_active = false;
                let reply = std::mem::take(&mut st.turn_text);
                st.text_ended = false;
                st.open_tools.clear();
                st.commands.clear();
                st.shells.clear();
                st.tool_names.clear();
                st.tool_labels.clear();
                st.tool_emitted.clear();
                st.tool_kinds.clear();
                st.started_tools.clear();
                (true, reply)
            } else {
                (false, String::new())
            }
        };
        if let Some(err) = error_text {
            (self.on_event)(AgentEvent::Error(err));
            return;
        }
        if done {
            (self.on_event)(AgentEvent::TurnDone(final_text));
        }
    }

    fn answer_request(&self, msg: &Map<String, Value>) {
        let id = msg.get("id").cloned().unwrap_or(Value::Null);
        let method = get_str(msg, "method");
        if method == "session/request_permission" {
            if let Some(params) = get_obj(msg, "params") {
                if let Some(option_id) = pick_option(params, "allow_once", "allow") {
                    let resp = json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "outcome": {
                                "outcome": "selected",
                                "optionId": option_id
                            }
                        }
                    });
                    let _ = self.write_tx.send(resp.to_string());
                    return;
                }
            }
        }
        let resp = json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": ACP_METHOD_NOT_FOUND,
                "message": format!("Unsupported method: {method}")
            }
        });
        let _ = self.write_tx.send(resp.to_string());
    }

    fn handle_update(self: &Arc<Self>, update: &Map<String, Value>) {
        match get_str(update, "sessionUpdate").as_str() {
            "agent_message_chunk" => {
                let delta = extract_text(update.get("content"));
                if delta.is_empty() {
                    return;
                }
                {
                    let mut st = self.state.lock().unwrap();
                    background_commands(&mut st);
                    st.park_seq += 1;
                    if st.text_ended {
                        if !delta.trim().is_empty() {
                            st.turn_text.clear();
                            st.text_ended = false;
                            st.turn_text
                                .push_str(delta.trim_start_matches(|c| c == '\r' || c == '\n'));
                        }
                    } else {
                        st.turn_text.push_str(&delta);
                    }
                }
                (self.on_event)(AgentEvent::TextDelta(delta));
            }
            "agent_thought_chunk" => {
                let mut st = self.state.lock().unwrap();
                if !st.turn_text.is_empty() {
                    st.text_ended = true;
                }
                background_commands(&mut st);
                st.park_seq += 1;
            }
            "tool_call" | "tool_call_update" => self.handle_tool_update(update),
            "plan" => {
                {
                    let mut st = self.state.lock().unwrap();
                    if !st.turn_text.is_empty() {
                        st.text_ended = true;
                    }
                    st.park_seq += 1;
                }
                if let Some(todos) = parse_todos(get_arr(update, "entries")) {
                    self.emit_todos(todos);
                }
            }
            "session_info_update" => {
                let title = get_str(update, "title").trim().to_string();
                if title.is_empty() {
                    return;
                }
                let changed = {
                    let mut st = self.state.lock().unwrap();
                    if st.last_title != title {
                        st.last_title = title.clone();
                        true
                    } else {
                        false
                    }
                };
                if changed {
                    (self.on_event)(AgentEvent::Title(title));
                }
            }
            "usage_update" => {
                let seq_opt = {
                    let mut st = self.state.lock().unwrap();
                    if !st.closed
                        && !st.in_flight_prompts.is_empty()
                        && st.pending_prompts.is_empty()
                        && only_shells(&st)
                    {
                        st.park_seq += 1;
                        Some(st.park_seq)
                    } else {
                        None
                    }
                };
                if let Some(seq) = seq_opt {
                    let me = Arc::clone(self);
                    tokio::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(PARK_QUIET_MS)).await;
                        let reply = {
                            let mut st = me.state.lock().unwrap();
                            if st.closed
                                || st.park_seq != seq
                                || st.in_flight_prompts.is_empty()
                                || !st.pending_prompts.is_empty()
                                || !only_shells(&st)
                            {
                                return;
                            }
                            let drained: Vec<String> = st.in_flight_prompts.drain().collect();
                            st.parked_prompts.extend(drained);
                            st.turn_active = false;
                            let reply = std::mem::take(&mut st.turn_text);
                            st.text_ended = false;
                            reply
                        };
                        (me.on_event)(AgentEvent::TurnDone(reply));
                    });
                }
            }
            _ => {}
        }
    }

    fn handle_tool_update(&self, update: &Map<String, Value>) {
        let id = get_str(update, "toolCallId");
        let status = get_str(update, "status");
        let raw_name = get_str(update, "name");
        let raw_acp_kind = get_str(update, "kind");

        let mut activity_to_emit: Option<String> = None;
        let mut steps_to_emit: Option<Vec<TodoItem>> = None;
        let mut tool_start: Option<(String, String, String)> = None;
        let mut tool_finish: Option<(bool, Option<i32>, String)> = None;

        {
            let mut st = self.state.lock().unwrap();
            if !st.turn_text.is_empty() {
                st.text_ended = true;
            }
            st.park_seq += 1;

            let name = if !id.is_empty() {
                if !raw_name.is_empty() {
                    st.tool_names.insert(id.clone(), raw_name.clone());
                    raw_name
                } else {
                    st.tool_names.get(&id).cloned().unwrap_or_default()
                }
            } else {
                raw_name
            };

            let acp_kind = if !id.is_empty() {
                if !raw_acp_kind.is_empty() {
                    st.tool_kinds.insert(id.clone(), raw_acp_kind.clone());
                    raw_acp_kind
                } else {
                    st.tool_kinds.get(&id).cloned().unwrap_or_default()
                }
            } else {
                raw_acp_kind
            };

            let done = status == "completed" || status == "failed";
            if !id.is_empty() {
                if done {
                    st.open_tools.remove(&id);
                    st.commands.remove(&id);
                    st.shells.remove(&id);
                } else {
                    st.open_tools.insert(id.clone());
                    if name == "run_command" && !st.shells.contains(&id) {
                        if is_daemon_command(update.get("args")) {
                            st.shells.insert(id.clone());
                        } else {
                            st.commands.insert(id.clone());
                        }
                    }
                }
            }

            if name == "update_steps" {
                let args = get_obj(update, "args").or_else(|| get_obj(update, "rawInput"));
                steps_to_emit = args.and_then(|a| parse_todos(get_arr(a, "steps")));
            } else {
                let mut label = self.format_activity(&name, update);
                if !id.is_empty() {
                    if !label.is_empty() {
                        st.tool_labels.insert(id.clone(), label.clone());
                    } else {
                        label = st.tool_labels.get(&id).cloned().unwrap_or_default();
                    }
                }

                let tool_kind = acp_tool_kind(&name, &acp_kind).to_string();
                let row_label = self.format_tool_label(&tool_kind, &name, update);
                let row_detail = self.format_tool_detail(&tool_kind, &name, update);
                let emit_start = if !id.is_empty() {
                    st.started_tools.insert(id.clone())
                } else {
                    !done
                };
                if emit_start {
                    tool_start = Some((tool_kind, row_label, row_detail));
                }

                if status == "failed" {
                    activity_to_emit = Some(if label.is_empty() {
                        "Tool failed".to_string()
                    } else {
                        format!("Failed: {label}")
                    });
                } else if status == "completed" {
                    let code = extract_exit_code(update.get("rawOutput"));
                    if let Some(c) = code.filter(|&c| c != 0) {
                        activity_to_emit = Some(if label.is_empty() {
                            format!("Failed (exit {c})")
                        } else {
                            format!("Failed (exit {c}): {label}")
                        });
                    } else if !label.is_empty() && (id.is_empty() || !st.tool_emitted.contains_key(&id)) {
                        activity_to_emit = Some(label);
                    }
                } else if !label.is_empty()
                    && (id.is_empty() || st.tool_emitted.get(&id).map(String::as_str) != Some(label.as_str()))
                {
                    if !id.is_empty() {
                        st.tool_emitted.insert(id.clone(), label.clone());
                    }
                    activity_to_emit = Some(label);
                }

                if done {
                    let code = extract_exit_code(update.get("rawOutput"));
                    let ok = status != "failed" && code.is_none_or(|c| c == 0);
                    let out = trim_output(&extract_tool_output(update));
                    tool_finish = Some((ok, code, out));
                }
            }

            if done && !id.is_empty() {
                st.tool_names.remove(&id);
                st.tool_labels.remove(&id);
                st.tool_emitted.remove(&id);
                st.tool_kinds.remove(&id);
                st.started_tools.remove(&id);
            }
        }

        if let Some(steps) = steps_to_emit {
            self.emit_todos(steps);
        }
        if let Some((kind, label, detail)) = tool_start {
            (self.on_event)(AgentEvent::ToolStarted {
                id: id.clone(),
                kind,
                label,
                detail,
            });
        }
        if let Some((ok, exit_code, output)) = tool_finish {
            (self.on_event)(AgentEvent::ToolFinished {
                id,
                ok,
                exit_code,
                output,
            });
        }
        if let Some(line) = activity_to_emit.filter(|s| !s.is_empty()) {
            (self.on_event)(AgentEvent::Activity(clip(&single_line(&line), ACTIVITY_CAP)));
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

    fn fail_session(&self, message: String) {
        let (notify, pid) = {
            let mut st = self.state.lock().unwrap();
            if st.closed && st.failure_message.is_some() {
                return;
            }
            let notify = !st.closed && st.failure_message.is_none();
            if st.failure_message.is_none() {
                st.failure_message = Some(message.clone());
            }
            st.closed = true;
            st.turn_active = false;
            st.in_flight_prompts.clear();
            st.parked_prompts.clear();
            st.pending_prompts.clear();
            st.open_tools.clear();
            st.commands.clear();
            st.shells.clear();
            st.tool_names.clear();
            st.tool_labels.clear();
            st.tool_emitted.clear();
            st.tool_kinds.clear();
            st.started_tools.clear();
            st.park_seq += 1;
            (notify, st.child_pid.take())
        };
        self.fail_pending_rpc(&message);
        self.prompt_notify.notify_waiters();
        let _ = self.write_tx.send(String::new());
        if let Some(pid) = pid {
            let _ = std::process::Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        if notify {
            (self.on_event)(AgentEvent::Error(message));
        }
    }

    fn fail_pending_rpc(&self, msg: &str) {
        let waiting: Vec<_> = {
            let mut st = self.state.lock().unwrap();
            st.pending_rpc.drain().map(|(_, tx)| tx).collect()
        };
        for tx in waiting {
            let _ = tx.send(Err(msg.to_string()));
        }
    }

    fn format_activity(&self, name: &str, u: &Map<String, Value>) -> String {
        let kind = get_str(u, "kind");
        let title = get_str(u, "title");
        let path = first_location(u);
        let args = get_obj(u, "args").or_else(|| get_obj(u, "rawInput"));

        let detail = if !path.is_empty() {
            relativize_path(&self.workspace_real, &path)
        } else if !title.is_empty() {
            title.clone()
        } else if let Some(a) = args {
            let c = get_str(a, "CommandLine");
            let p = get_str(a, "Path");
            let s = get_str(a, "toolSummary");
            first_non_blank(&[&c, &p, &s]).to_string()
        } else {
            String::new()
        };

        let line = if name == "run_command" || kind == "execute" {
            let cmd = if !title.is_empty() {
                title
            } else if let Some(a) = args {
                let c = get_str(a, "CommandLine");
                if !c.is_empty() {
                    c
                } else {
                    detail
                }
            } else {
                detail
            };
            if cmd.is_empty() {
                "Running command".to_string()
            } else {
                format!("Run: {cmd}")
            }
        } else if name == "read_file" || kind == "read" {
            if detail.is_empty() {
                "Reading file".to_string()
            } else {
                format!("Read {}", strip_file_prefix(&detail))
            }
        } else if name == "write_file" {
            if detail.is_empty() {
                "Writing file".to_string()
            } else {
                format!("Write {}", strip_file_prefix(&detail))
            }
        } else if name == "edit_file" || kind == "edit" {
            if detail.is_empty() {
                "Editing file".to_string()
            } else {
                format!("Edit {}", strip_file_prefix(&detail))
            }
        } else if kind == "search" {
            if detail.is_empty() {
                "Searching".to_string()
            } else {
                format!("Search {detail}")
            }
        } else if kind == "fetch" {
            if detail.is_empty() {
                "Fetching".to_string()
            } else {
                format!("Fetch {detail}")
            }
        } else if !title.is_empty() {
            title
        } else if !name.is_empty() {
            let summary = args.map(|a| get_str(a, "toolSummary")).unwrap_or_default();
            if summary.is_empty() {
                name.to_string()
            } else {
                format!("{name}: {summary}")
            }
        } else {
            detail
        };
        clip(&single_line(&line), ACTIVITY_CAP)
    }

    fn format_tool_label(&self, kind: &str, name: &str, u: &Map<String, Value>) -> String {
        let title = get_str(u, "title");
        let path = first_location(u);
        let args = tool_input_args(u);
        match kind {
            "command" => {
                let c1 = opt_str(args, "CommandLine");
                let c2 = opt_str(args, "command");
                let s = opt_str(args, "toolSummary");
                clip(&single_line(first_non_blank(&[&c1, &c2, &title, &s])), ACTIVITY_CAP)
            }
            "read" | "edit" => {
                let raw_path = if !path.is_empty() {
                    path
                } else {
                    let p1 = opt_str(args, "Path");
                    let p2 = opt_str(args, "path");
                    let p3 = opt_str(args, "TargetFile");
                    let t = strip_file_prefix(&title);
                    first_non_blank(&[&p1, &p2, &p3, t]).to_string()
                };
                let display = if raw_path.is_empty() {
                    title
                } else {
                    relativize_path(&self.workspace_real, &raw_path)
                };
                clip(&single_line(&display), ACTIVITY_CAP)
            }
            "search" => {
                let q1 = opt_str(args, "Query");
                let q2 = opt_str(args, "Pattern");
                let q3 = opt_str(args, "query");
                let q4 = opt_str(args, "pattern");
                clip(
                    &single_line(first_non_blank(&[&q1, &q2, &q3, &q4, &title])),
                    ACTIVITY_CAP,
                )
            }
            "web" => {
                let q1 = opt_str(args, "query");
                let q2 = opt_str(args, "url");
                let q3 = opt_str(args, "Url");
                clip(&single_line(first_non_blank(&[&q1, &q2, &q3, &title])), ACTIVITY_CAP)
            }
            _ => {
                let s = opt_str(args, "toolSummary");
                let summary = first_non_blank(&[&title, &s]);
                if !summary.is_empty() {
                    clip(&single_line(summary), ACTIVITY_CAP)
                } else {
                    name.to_string()
                }
            }
        }
    }

    fn format_tool_detail(&self, kind: &str, _name: &str, u: &Map<String, Value>) -> String {
        let title = get_str(u, "title");
        let path = first_location(u);
        let args = tool_input_args(u);
        match kind {
            "command" => {
                let c1 = opt_str(args, "CommandLine");
                let c2 = opt_str(args, "command");
                first_non_blank(&[&c1, &c2, &title]).trim().to_string()
            }
            "read" | "edit" => {
                if !path.is_empty() {
                    path.trim().to_string()
                } else {
                    let p1 = opt_str(args, "Path");
                    let p2 = opt_str(args, "path");
                    let p3 = opt_str(args, "TargetFile");
                    let t = strip_file_prefix(&title);
                    first_non_blank(&[&p1, &p2, &p3, t]).trim().to_string()
                }
            }
            "search" => {
                let q1 = opt_str(args, "Query");
                let q2 = opt_str(args, "Pattern");
                let q3 = opt_str(args, "query");
                let q4 = opt_str(args, "pattern");
                first_non_blank(&[&q1, &q2, &q3, &q4, &title])
                    .trim()
                    .to_string()
            }
            "web" => {
                let q1 = opt_str(args, "query");
                let q2 = opt_str(args, "url");
                let q3 = opt_str(args, "Url");
                first_non_blank(&[&q1, &q2, &q3, &title]).trim().to_string()
            }
            _ => {
                let s = opt_str(args, "toolSummary");
                let summary = first_non_blank(&[&title, &s]).trim();
                if !summary.is_empty() {
                    return summary.to_string();
                }
                args.filter(|m| !m.is_empty())
                    .map(|m| clip(&Value::Object(m.clone()).to_string(), 500))
                    .unwrap_or_default()
            }
        }
    }
}

fn background_commands(st: &mut AgyState) {
    let cmds: Vec<String> = st.commands.drain().collect();
    for id in cmds {
        if st.open_tools.contains(&id) {
            st.shells.insert(id);
        }
    }
}

fn only_shells(st: &AgyState) -> bool {
    if st.shells.is_empty() {
        return false;
    }
    st.open_tools.iter().all(|id| st.shells.contains(id))
}

fn acp_tool_kind(name: &str, acp_kind: &str) -> &'static str {
    if name == "run_command" || acp_kind == "execute" {
        return "command";
    }
    if name == "read_file" || acp_kind == "read" {
        return "read";
    }
    if name == "write_file" || name == "edit_file" || acp_kind == "edit" {
        return "edit";
    }
    if acp_kind == "search" || name == "grep_search" || name == "find_by_name" {
        return "search";
    }
    if acp_kind == "fetch" || name == "search_web" || name == "read_url_content" {
        return "web";
    }
    "other"
}

fn tool_input_args(u: &Map<String, Value>) -> Option<&Map<String, Value>> {
    get_obj(u, "rawInput")
        .filter(|m| !m.is_empty())
        .or_else(|| get_obj(u, "args"))
}

fn extract_tool_output(u: &Map<String, Value>) -> String {
    let mut parts = Vec::new();
    if let Some(content) = u.get("content") {
        if let Some(arr) = content.as_array() {
            for el in arr {
                let Some(part) = el.as_object() else {
                    continue;
                };
                match get_str(part, "type").as_str() {
                    "content" => {
                        let t = get_obj(part, "content")
                            .map(|c| get_str(c, "text"))
                            .unwrap_or_default();
                        if !t.is_empty() {
                            parts.push(t);
                        }
                    }
                    "diff" => {
                        let p = get_str(part, "path");
                        if !p.is_empty() {
                            parts.push(format!("Updated {p}"));
                        }
                    }
                    _ => {
                        let t = get_str(part, "text");
                        if !t.is_empty() {
                            parts.push(t);
                        }
                    }
                }
            }
        } else if let Some(obj) = content.as_object() {
            let t = get_str(obj, "text");
            if !t.is_empty() {
                parts.push(t);
            }
        }
    }
    if !parts.is_empty() {
        return parts.join("\n");
    }

    let Some(raw_output) = u.get("rawOutput") else {
        return String::new();
    };
    match raw_output {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Object(ro) => {
            let direct = get_str(ro, "output");
            if !direct.is_empty() {
                return direct;
            }
            let stdout = get_str(ro, "stdout");
            let stderr = get_str(ro, "stderr");
            if !stdout.is_empty() || !stderr.is_empty() {
                return if stdout.is_empty() {
                    stderr
                } else if stderr.is_empty() {
                    stdout
                } else {
                    format!("{stdout}\n{stderr}")
                };
            }
            let e = get_str(ro, "error");
            let c = get_str(ro, "content");
            let t = get_str(ro, "text");
            first_non_blank(&[&e, &c, &t]).to_string()
        }
        other => other.to_string(),
    }
}

fn pick_option(params: &Map<String, Value>, exact_kind: &str, prefix: &str) -> Option<String> {
    let options = get_arr(params, "options")?;
    let mut fallback = None;
    for el in options {
        let Some(opt) = el.as_object() else {
            continue;
        };
        let kind = get_str(opt, "kind");
        let option_id = get_str(opt, "optionId");
        if option_id.is_empty() {
            continue;
        }
        if kind == exact_kind {
            return Some(option_id);
        }
        if fallback.is_none() && kind.starts_with(prefix) {
            fallback = Some(option_id);
        }
    }
    fallback
}

fn parse_todos(entries: Option<&Vec<Value>>) -> Option<Vec<TodoItem>> {
    let entries = entries?;
    let mut todos = Vec::new();
    for el in entries.iter().take(TODO_CAP) {
        let Some(entry) = el.as_object() else {
            continue;
        };
        let c = get_str(entry, "content");
        let t = get_str(entry, "title");
        let x = get_str(entry, "text");
        let text = clip(&single_line(first_non_blank(&[&c, &t, &x])), TODO_TEXT_CAP);
        if text.is_empty() {
            continue;
        }
        let status = match get_str(entry, "status").as_str() {
            "in_progress" => "in_progress",
            "completed" | "done" => "completed",
            _ => "pending",
        };
        todos.push(TodoItem {
            text,
            status: status.to_string(),
        });
    }
    Some(todos)
}

fn supports_config_option(res: &Value, config_id: &str, value: &str) -> bool {
    let Some(opts) = res.as_object().and_then(|o| get_arr(o, "configOptions")) else {
        return true;
    };
    for el in opts {
        let Some(opt) = el.as_object() else {
            continue;
        };
        if get_str(opt, "id") != config_id {
            continue;
        }
        let Some(values) = get_arr(opt, "options") else {
            return true;
        };
        return values
            .iter()
            .filter_map(|v| v.as_object())
            .any(|v| get_str(v, "value") == value);
    }
    false
}

fn is_too_old(raw: &str) -> bool {
    let mut s = raw.trim();
    if let Some(rest) = s.strip_prefix("agy_acp_server_") {
        s = rest;
    }
    if let Some(rest) = s.strip_prefix('v') {
        s = rest;
    }
    if s.is_empty() {
        return false;
    }
    if let Some(idx) = s.find(['-', '+']) {
        s = &s[..idx];
    }
    let parts: Vec<&str> = s.split('.').collect();
    if parts.len() < 3 {
        return false;
    }
    let (Ok(maj), Ok(min), Ok(pat)) = (
        parts[0].parse::<u32>(),
        parts[1].parse::<u32>(),
        parts[2].parse::<u32>(),
    ) else {
        return false;
    };
    maj < 1 || (maj == 1 && (min < 5 || (min == 5 && pat < 1)))
}

fn is_auth_hint(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("authentication required") || lower.contains("please sign in")
}

fn format_rpc_error(error: &Map<String, Value>) -> String {
    let code = error.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    if code == ACP_AUTH_REQUIRED {
        return "Antigravity is not signed in. Run 'agy' and sign in with Google.".to_string();
    }
    let message = get_str(error, "message");
    let detail = match error.get("data") {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Object(o)) => get_str(o, "message").trim().to_string(),
        _ => String::new(),
    };
    if !detail.is_empty() && detail != message {
        return if message.is_empty() {
            detail
        } else {
            format!("{message}: {detail}")
        };
    }
    if !message.is_empty() {
        return message;
    }
    format!("RPC error {code}")
}

fn extract_text(content: Option<&Value>) -> String {
    let Some(val) = content else {
        return String::new();
    };
    match val {
        Value::Object(o) => get_str(o, "text"),
        Value::Array(arr) => {
            let mut out = String::new();
            for el in arr {
                if let Some(o) = el.as_object() {
                    out.push_str(&get_str(o, "text"));
                }
            }
            out
        }
        _ => String::new(),
    }
}

fn is_daemon_command(args: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = args else {
        return false;
    };
    map.iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("isdaemon") && v.as_bool() == Some(true))
}

fn extract_exit_code(raw_output: Option<&Value>) -> Option<i32> {
    let Value::Object(ro) = raw_output? else {
        return None;
    };
    ro.get("exit_code")
        .or_else(|| ro.get("exitCode"))
        .and_then(|v| v.as_i64())
        .map(|n| n as i32)
}

fn first_location(update: &Map<String, Value>) -> String {
    let Some(locs) = get_arr(update, "locations") else {
        return String::new();
    };
    for el in locs {
        let Some(loc) = el.as_object() else {
            continue;
        };
        let p1 = get_str(loc, "path");
        let p2 = get_str(loc, "Path");
        let chosen = first_non_blank(&[&p1, &p2]);
        if !chosen.is_empty() {
            return chosen.to_string();
        }
    }
    String::new()
}

fn strip_file_prefix(s: &str) -> &str {
    s.strip_prefix("File ").map(str::trim).unwrap_or(s)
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

fn opt_str(obj: Option<&Map<String, Value>>, key: &str) -> String {
    obj.map(|m| get_str(m, key)).unwrap_or_default()
}

fn get_obj<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a Map<String, Value>> {
    obj.get(key).and_then(|v| v.as_object())
}

fn get_arr<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a Vec<Value>> {
    obj.get(key).and_then(|v| v.as_array())
}
