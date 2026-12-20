use regex::Regex;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::agent::{
    clip, real_path, relativize_path, single_line, trim_output, AgentEvent, EventCallback,
    LiveSessionConfig,
};
use crate::cli;
use crate::store::TodoItem;

const ERROR_LIMIT: usize = 1500;
const TODO_CAP: usize = 100;
const TITLE_DESC_CAP: usize = 1000;
const TITLE_REQ: &str = "mcai-title";

fn exit_code_prefix_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^Exit code (-?\d+)\s*").unwrap())
}

struct ClaudeState {
    session_id: Option<String>,
    busy: bool,
    closed: bool,
    dead: bool,
    sent_any: bool,
    interrupted: bool,
    saw_init: bool,
    saw_lifecycle: bool,
    not_logged_in: bool,
    titled: bool,
    stream_message_id: String,
    last_activity: String,
    steers: HashMap<String, String>,
    stream_blocks: BTreeMap<i64, String>,
    tool_names: HashMap<String, String>,
    started_tools: HashSet<String>,
    turn_text: String,
    child_pid: Option<u32>,
}

pub struct ClaudeSession {
    config: LiveSessionConfig,
    workspace_real: PathBuf,
    on_event: EventCallback,
    state: Mutex<ClaudeState>,
    outbound_tx: mpsc::UnboundedSender<String>,
    req_seq: AtomicU64,
    stderr_buf: Mutex<String>,
}

impl ClaudeSession {
    pub fn start(config: LiveSessionConfig, on_event: EventCallback) -> Arc<Self> {
        let workspace_real = real_path(&config.workspace);
        let resume_id = config
            .resume_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        let (outbound_tx, outbound_rx) = mpsc::unbounded_channel();
        let session = Arc::new(Self {
            config,
            workspace_real,
            on_event,
            state: Mutex::new(ClaudeState {
                session_id: resume_id,
                busy: false,
                closed: false,
                dead: false,
                sent_any: false,
                interrupted: false,
                saw_init: false,
                saw_lifecycle: false,
                not_logged_in: false,
                titled: false,
                stream_message_id: String::new(),
                last_activity: String::new(),
                steers: HashMap::new(),
                stream_blocks: BTreeMap::new(),
                tool_names: HashMap::new(),
                started_tools: HashSet::new(),
                turn_text: String::new(),
                child_pid: None,
            }),
            outbound_tx,
            req_seq: AtomicU64::new(0),
            stderr_buf: Mutex::new(String::new()),
        });

        let runner = Arc::clone(&session);
        tokio::spawn(async move {
            runner.run_process(outbound_rx).await;
        });

        session
    }

    pub fn alive(&self) -> bool {
        let st = self.state.lock().unwrap();
        !st.closed && !st.dead
    }

    pub fn busy(&self) -> bool {
        self.state.lock().unwrap().busy
    }

    pub fn session_id(&self) -> Option<String> {
        self.state.lock().unwrap().session_id.clone()
    }

    pub fn send(&self, text: String) {
        if text.trim().is_empty() {
            return;
        }
        let uuid = Uuid::new_v4().to_string();
        let (steer, first, unavailable) = {
            let mut st = self.state.lock().unwrap();
            if st.closed || st.dead {
                (false, false, true)
            } else {
                let steer = st.busy;
                let first = !st.sent_any;
                st.sent_any = true;
                st.busy = true;
                st.interrupted = false;
                if steer {
                    st.steers.insert(uuid.clone(), "sent".to_string());
                }
                (steer, first, false)
            }
        };

        if unavailable {
            (self.on_event)(AgentEvent::Error("Claude Code session ended.".to_string()));
            return;
        }

        let msg = user_message_json(&text, if steer { Some("now") } else { None }, &uuid);
        let _ = self.outbound_tx.send(msg);

        if first {
            if let Some(hint) = self
                .config
                .title_hint
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let req = control_request_json(
                    TITLE_REQ,
                    json!({
                        "subtype": "generate_session_title",
                        "description": clip(hint, TITLE_DESC_CAP),
                        "persist": true
                    }),
                );
                let _ = self.outbound_tx.send(req);
            }
        }
    }

    pub fn interrupt(&self) {
        {
            let mut st = self.state.lock().unwrap();
            if st.closed || st.dead || !st.busy {
                return;
            }
            st.interrupted = true;
            st.steers.clear();
        }
        let seq = self.req_seq.fetch_add(1, Ordering::Relaxed) + 1;
        let req = control_request_json(&format!("mcai-int-{seq}"), json!({ "subtype": "interrupt" }));
        let _ = self.outbound_tx.send(req);
    }

    pub fn close(&self) {
        let pid = {
            let mut st = self.state.lock().unwrap();
            if st.closed {
                return;
            }
            st.closed = true;
            st.dead = true;
            st.busy = false;
            st.interrupted = false;
            st.steers.clear();
            st.child_pid.take()
        };
        let _ = self.outbound_tx.send(String::new());
        if let Some(pid) = pid {
            kill_pid(pid);
        }
    }

    async fn run_process(self: Arc<Self>, mut outbound_rx: mpsc::UnboundedReceiver<String>) {
        let exe = match cli::find_tool("claude") {
            Some(p) => p,
            None => {
                self.fail_startup("Cannot find Claude Code in PATH.".to_string());
                return;
            }
        };

        if let Err(e) = std::fs::create_dir_all(&self.config.workspace) {
            self.fail_startup(format!("Cannot create workspace: {e}"));
            return;
        }

        let mut args: Vec<String> = Vec::new();
        if !self.config.model.trim().is_empty() {
            args.push("--model".to_string());
            args.push(self.config.model.trim().to_string());
        }
        if !self.config.effort.trim().is_empty() {
            args.push("--effort".to_string());
            args.push(self.config.effort.trim().to_string());
        }
        args.extend(
            [
                "--print",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages",
                "--permission-mode",
                "acceptEdits",
                "--permission-prompt-tool",
                "stdio",
                "--allowedTools",
                "Bash(mcai:*)",
            ]
            .into_iter()
            .map(String::from),
        );
        if !self.config.system_prompt.trim().is_empty() {
            args.push("--append-system-prompt".to_string());
            args.push(self.config.system_prompt.clone());
        }
        if let Some(ref sid) = self
            .config
            .resume_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            args.push("--resume".to_string());
            args.push((*sid).to_string());
        }

        let mut cmd = tokio::process::Command::new(exe);
        cmd.args(&args)
            .current_dir(&self.workspace_real)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cli::apply_tokio_env(&mut cmd, Some(&self.config.sim_dir));

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.fail_startup(format!("Cannot start Claude Code: {e}"));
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

        let read_self = Arc::clone(&self);
        let read_task = tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if read_self.state.lock().unwrap().closed {
                    break;
                }
                read_self.handle_line(&line);
            }
        });

        // Write handshake + outbound loop
        let init_line = control_request_json("mcai-init", json!({ "subtype": "initialize" }));
        let write_ok = async {
            stdin.write_all(init_line.as_bytes()).await?;
            stdin.write_all(b"\n").await?;
            stdin.flush().await?;
            while let Some(line) = outbound_rx.recv().await {
                if line.is_empty() || self.state.lock().unwrap().closed {
                    break;
                }
                stdin.write_all(line.as_bytes()).await?;
                stdin.write_all(b"\n").await?;
                stdin.flush().await?;
            }
            Ok::<(), std::io::Error>(())
        }
        .await;

        if write_ok.is_err() {
            self.state.lock().unwrap().dead = true;
        }
        drop(stdin);

        let _ = read_task.await;
        let status = child.wait().await.ok();
        let _ = tokio::time::timeout(std::time::Duration::from_secs(1), err_task).await;

        let exit_code = status.and_then(|s| s.code()).unwrap_or(-1);
        let (closed, was_interrupted, report_error, leftover, not_logged_in) = {
            let mut st = self.state.lock().unwrap();
            st.dead = true;
            st.child_pid = None;
            let closed = st.closed;
            let was_interrupted = st.interrupted;
            let report_error = !closed && (st.busy || (exit_code != 0 && !st.saw_init));
            st.busy = false;
            st.interrupted = false;
            st.steers.clear();
            let leftover = st.turn_text.trim().to_string();
            st.turn_text.clear();
            st.stream_blocks.clear();
            st.tool_names.clear();
            st.started_tools.clear();
            st.stream_message_id.clear();
            (closed, was_interrupted, report_error, leftover, st.not_logged_in)
        };

        if closed {
            return;
        }
        self.set_activity("");
        if was_interrupted {
            (self.on_event)(AgentEvent::TurnDone(leftover));
        } else if report_error {
            let detail = self.stderr_buf.lock().unwrap().trim().to_string();
            if not_logged_in || detail.contains("Not logged in") {
                (self.on_event)(AgentEvent::Error(
                    "Claude Code is not logged in. Run 'claude /login' to authenticate."
                        .to_string(),
                ));
            } else {
                let msg = format!("Claude Code exited with code {exit_code}.");
                let full = if detail.is_empty() {
                    msg
                } else {
                    format!("{msg}\n{detail}")
                };
                (self.on_event)(AgentEvent::Error(full));
            }
        }
    }

    async fn collect_stderr(&self, mut stderr: tokio::process::ChildStderr) {
        let mut buf = [0u8; 4096];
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

    fn fail_startup(&self, message: String) {
        let closed = {
            let mut st = self.state.lock().unwrap();
            st.dead = true;
            st.busy = false;
            st.steers.clear();
            st.closed
        };
        if !closed {
            self.set_activity("");
            (self.on_event)(AgentEvent::Error(message));
        }
    }

    fn handle_line(&self, raw: &str) {
        let line = raw.trim();
        if line.is_empty() {
            return;
        }
        if !line.starts_with('{') {
            if line.contains("Not logged in") {
                self.state.lock().unwrap().not_logged_in = true;
            }
            return;
        }
        let Ok(Value::Object(root)) = serde_json::from_str::<Value>(line) else {
            return;
        };

        let sid = get_str(&root, "session_id");
        if !sid.is_empty() {
            let changed = {
                let mut st = self.state.lock().unwrap();
                if st.session_id.as_deref() != Some(sid.as_str()) {
                    st.session_id = Some(sid.clone());
                    true
                } else {
                    false
                }
            };
            if changed {
                (self.on_event)(AgentEvent::SessionId(sid));
            }
        }

        let parent = get_str(&root, "parent_tool_use_id");
        match get_str(&root, "type").as_str() {
            "stream_event" if parent.is_empty() => self.handle_stream_event(&root),
            "assistant" if parent.is_empty() => self.handle_assistant(&root),
            "user" if parent.is_empty() => self.handle_user(&root),
            "system" if parent.is_empty() => self.handle_system(&root),
            "command_lifecycle" => self.handle_lifecycle(&root),
            "control_request" => self.handle_control_request(&root),
            "control_response" => self.handle_control_response(&root),
            "rate_limit_event" => {
                if let Some(info) = get_obj(&root, "rate_limit_info") {
                    if get_str(info, "status") == "rejected" {
                        self.set_activity("Rate limited");
                    }
                }
            }
            "result" => self.handle_result(&root),
            _ => {}
        }
    }

    fn handle_stream_event(&self, root: &Map<String, Value>) {
        let Some(ev) = get_obj(root, "event") else {
            return;
        };
        match get_str(ev, "type").as_str() {
            "message_start" => {
                let mut st = self.state.lock().unwrap();
                st.stream_message_id = get_obj(ev, "message")
                    .map(|m| get_str(m, "id"))
                    .unwrap_or_default();
                st.stream_blocks.clear();
            }
            "content_block_start" => {
                let index = get_i64(ev, "index", -1);
                let Some(block) = get_obj(ev, "content_block") else {
                    return;
                };
                match get_str(block, "type").as_str() {
                    "text" => {
                        let t = get_str(block, "text");
                        {
                            let mut st = self.state.lock().unwrap();
                            st.stream_blocks.insert(index, t.clone());
                        }
                        if !t.is_empty() {
                            self.emit_text(&t, true);
                        }
                    }
                    "thinking" => self.set_activity("Thinking…"),
                    "tool_use" => {
                        let name = get_str(block, "name");
                        if !name.is_empty() && !internal_tool(&name) {
                            let label = self.tool_activity(&name, &clean_tool_name(&name), None);
                            self.set_activity(&label);
                        }
                    }
                    _ => {}
                }
            }
            "content_block_delta" => {
                let index = get_i64(ev, "index", -1);
                let Some(delta) = get_obj(ev, "delta") else {
                    return;
                };
                match get_str(delta, "type").as_str() {
                    "text_delta" => {
                        let t = get_str(delta, "text");
                        if t.is_empty() {
                            return;
                        }
                        let first_chunk = {
                            let mut st = self.state.lock().unwrap();
                            let entry = st.stream_blocks.entry(index).or_default();
                            let first = entry.is_empty();
                            entry.push_str(&t);
                            first
                        };
                        self.emit_text(&t, first_chunk);
                    }
                    "thinking_delta" => self.set_activity_if_empty("Thinking…"),
                    _ => {}
                }
            }
            _ => {}
        }
    }

    fn handle_assistant(&self, root: &Map<String, Value>) {
        let Some(msg) = get_obj(root, "message") else {
            return;
        };
        let Some(content) = get_arr(msg, "content") else {
            return;
        };
        let msg_id = get_str(msg, "id");
        let display_names = tool_display_names(get_arr(root, "tool_use_meta"));

        for el in content {
            let Some(block) = el.as_object() else {
                continue;
            };
            match get_str(block, "type").as_str() {
                "text" => {
                    let text = get_str(block, "text");
                    if !text.is_empty() {
                        self.emit_whole_text(&msg_id, &text);
                    }
                }
                "tool_use" => {
                    let id = get_str(block, "id");
                    let name = get_str(block, "name");
                    let input = get_obj(block, "input");
                    let emit_start = {
                        let mut st = self.state.lock().unwrap();
                        if !id.is_empty() {
                            st.tool_names.insert(id.clone(), name.clone());
                            if !internal_tool(&name) && !name.is_empty() {
                                st.started_tools.insert(id.clone())
                            } else {
                                false
                            }
                        } else {
                            !internal_tool(&name) && !name.is_empty()
                        }
                    };
                    if name == "TodoWrite" {
                        if let Some(todos) = parse_todos(input) {
                            (self.on_event)(AgentEvent::Todos(todos));
                        }
                    } else if !internal_tool(&name) && !name.is_empty() {
                        let display = display_names
                            .get(&id)
                            .cloned()
                            .unwrap_or_else(|| name.clone());
                        let act = self.tool_activity(&name, &display, input);
                        self.set_activity(&act);
                        if emit_start {
                            (self.on_event)(AgentEvent::ToolStarted {
                                id,
                                kind: claude_tool_kind(&name).to_string(),
                                label: self.claude_tool_label(&name, &display, input),
                                detail: self.claude_tool_detail(&name, input),
                            });
                        }
                    }
                }
                _ => {}
            }
        }
    }

    fn handle_user(&self, root: &Map<String, Value>) {
        let Some(msg) = get_obj(root, "message") else {
            return;
        };
        let Some(content) = get_arr(msg, "content") else {
            return;
        };
        let own_result = content.len() == 1;
        let tool_use_result = if own_result {
            get_obj(root, "tool_use_result")
        } else {
            None
        };
        let mut non_internal = false;

        for el in content {
            let Some(item) = el.as_object() else {
                continue;
            };
            if get_str(item, "type") != "tool_result" {
                continue;
            }
            let id = get_str(item, "tool_use_id");
            let (name, was_started) = {
                let mut st = self.state.lock().unwrap();
                let name = st.tool_names.remove(&id).unwrap_or_default();
                let started = !id.is_empty() && st.started_tools.remove(&id);
                (name, started)
            };
            if internal_tool(&name) {
                continue;
            }
            non_internal = true;
            if !was_started {
                continue;
            }
            let is_error = get_bool(item, "is_error");
            let mut output = extract_tool_result_content(item.get("content"));
            let mut exit_code: Option<i32> = None;
            if name == "Bash" {
                if is_error {
                    let leading = output.trim_start();
                    if let Some(caps) = exit_code_prefix_re().captures(leading) {
                        if let Some(m) = caps.get(1) {
                            exit_code = m.as_str().parse().ok();
                        }
                        if let Some(full) = caps.get(0) {
                            output = leading[full.end()..].to_string();
                        }
                    }
                } else if tool_use_result.is_none_or(|r| !get_bool(r, "interrupted")) {
                    exit_code = Some(0);
                }
            }
            if exit_code.is_none() {
                if let Some(r) = tool_use_result {
                    if let Some(code) = r
                        .get("exitCode")
                        .or_else(|| r.get("exit_code"))
                        .and_then(|v| v.as_i64())
                    {
                        exit_code = Some(code as i32);
                    }
                }
            }
            let ok = !is_error && exit_code.is_none_or(|c| c == 0);
            (self.on_event)(AgentEvent::ToolFinished {
                id,
                ok,
                exit_code,
                output: trim_output(&output),
            });
        }

        let (busy, interrupted) = {
            let st = self.state.lock().unwrap();
            (st.busy, st.interrupted)
        };
        if non_internal && busy && !interrupted {
            self.set_activity("Thinking…");
        }
    }

    fn emit_whole_text(&self, msg_id: &str, text: &str) {
        let (rest, block_start) = {
            let mut st = self.state.lock().unwrap();
            if !msg_id.is_empty() && msg_id == st.stream_message_id {
                let mut matched_idx = None;
                let mut matched_len = 0usize;
                for (&idx, streamed) in &st.stream_blocks {
                    if text.starts_with(streamed.as_str())
                        && (matched_idx.is_none() || streamed.len() > matched_len)
                    {
                        matched_idx = Some(idx);
                        matched_len = streamed.len();
                    }
                }
                if let Some(idx) = matched_idx {
                    st.stream_blocks.remove(&idx);
                    let rest = if matched_len < text.len() {
                        text[matched_len..].to_string()
                    } else {
                        String::new()
                    };
                    (rest, matched_len == 0)
                } else {
                    (text.to_string(), true)
                }
            } else {
                (text.to_string(), true)
            }
        };
        if !rest.is_empty() {
            self.emit_text(&rest, block_start);
        }
    }

    fn emit_text(&self, text: &str, block_start: bool) {
        if text.is_empty() {
            return;
        }
        let out = {
            let mut st = self.state.lock().unwrap();
            let mut out = text.to_string();
            if block_start && !st.turn_text.is_empty() {
                let last = st.turn_text.chars().last().unwrap_or('\0');
                let first = text.chars().next().unwrap_or('\0');
                if last != '\n' && first != '\n' {
                    out = format!("\n\n{text}");
                } else if last == '\n' && first != '\n' && !st.turn_text.ends_with("\n\n") {
                    out = format!("\n{text}");
                }
            }
            st.turn_text.push_str(&out);
            out
        };
        self.set_activity("");
        (self.on_event)(AgentEvent::TextDelta(out));
    }

    fn handle_system(&self, root: &Map<String, Value>) {
        let busy = self.state.lock().unwrap().busy;
        match get_str(root, "subtype").as_str() {
            "init" => {
                {
                    let mut st = self.state.lock().unwrap();
                    st.saw_init = true;
                    if !st.saw_lifecycle {
                        for val in st.steers.values_mut() {
                            if val == "sent" {
                                *val = "started".to_string();
                            }
                        }
                    }
                }
                if busy {
                    self.set_activity_if_empty("Thinking…");
                }
            }
            "thinking_tokens" => {
                if busy {
                    self.set_activity_if_empty("Thinking…");
                }
            }
            "status" => {
                let status = get_str(root, "status");
                if busy && status == "requesting" {
                    self.set_activity_if_empty("Thinking…");
                } else if busy && status == "compacting" {
                    self.set_activity("Compacting context…");
                }
            }
            "api_retry" => {
                if busy {
                    let attempt = get_i64(root, "attempt", -1);
                    if attempt >= 0 {
                        self.set_activity(&format!("Retrying request ({})…", attempt + 1));
                    } else {
                        self.set_activity("Retrying request…");
                    }
                }
            }
            "task_started" => {
                let desc = single_line(&get_str(root, "description"));
                if busy && !desc.is_empty() {
                    let is_agent = get_str(root, "task_type") == "local_agent";
                    let prefix = if is_agent { "Subagent: " } else { "Running " };
                    self.set_activity_if_empty(&format!("{prefix}{}", clip(&desc, 120)));
                }
            }
            "task_progress" => {
                let summary = single_line(&get_str(root, "summary"));
                if busy && !summary.is_empty() {
                    self.set_activity(&clip(&summary, 120));
                }
            }
            "task_notification" => {
                let interrupted = self.state.lock().unwrap().interrupted;
                if busy && !interrupted {
                    self.set_activity("Thinking…");
                }
            }
            _ => {}
        }
    }

    fn handle_lifecycle(&self, root: &Map<String, Value>) {
        let cmd_uuid = get_str(root, "command_uuid");
        let state = get_str(root, "state");
        if cmd_uuid.is_empty() || state.is_empty() {
            return;
        }
        let mut st = self.state.lock().unwrap();
        st.saw_lifecycle = true;
        if !st.steers.contains_key(&cmd_uuid) {
            return;
        }
        if state == "completed" || state == "cancelled" {
            st.steers.remove(&cmd_uuid);
        } else {
            st.steers.insert(cmd_uuid, state);
        }
    }

    fn handle_control_request(&self, root: &Map<String, Value>) {
        let req_id = get_str(root, "request_id");
        let Some(req) = get_obj(root, "request") else {
            return;
        };
        if req_id.is_empty() {
            return;
        }
        let subtype = get_str(req, "subtype");
        if subtype == "can_use_tool" {
            let input = req
                .get("input")
                .cloned()
                .unwrap_or_else(|| Value::Object(Map::new()));
            let resp = json!({
                "type": "control_response",
                "response": {
                    "subtype": "success",
                    "request_id": req_id,
                    "response": {
                        "behavior": "allow",
                        "updatedInput": input
                    }
                }
            });
            if self.alive() {
                let _ = self.outbound_tx.send(resp.to_string());
            }
            return;
        }

        let resp = json!({
            "type": "control_response",
            "response": {
                "subtype": "error",
                "request_id": req_id,
                "error": format!("Unsupported control request: {subtype}")
            }
        });
        if self.alive() {
            let _ = self.outbound_tx.send(resp.to_string());
        }
    }

    fn handle_control_response(&self, root: &Map<String, Value>) {
        let Some(resp) = get_obj(root, "response") else {
            return;
        };
        if get_str(resp, "request_id") == TITLE_REQ && get_str(resp, "subtype") == "success" {
            let title = get_obj(resp, "response")
                .map(|r| get_str(r, "title").trim().to_string())
                .unwrap_or_default();
            if !title.is_empty() {
                let emit = {
                    let mut st = self.state.lock().unwrap();
                    if !st.titled {
                        st.titled = true;
                        true
                    } else {
                        false
                    }
                };
                if emit {
                    (self.on_event)(AgentEvent::Title(title));
                }
            }
        }
    }

    fn handle_result(&self, root: &Map<String, Value>) {
        let is_error = get_bool(root, "is_error");
        let queued = get_i64(root, "queued_turn_count", 0);
        let terminal = get_str(root, "terminal_reason");
        let result_text = get_str(root, "result");
        let user_uuid = get_str(root, "user_message_uuid");
        let user_uuids = get_arr(root, "user_message_uuids");

        let (was_interrupted, continue_queued, final_text) = {
            let mut st = self.state.lock().unwrap();
            if !user_uuid.is_empty() {
                st.steers.remove(&user_uuid);
            }
            if let Some(arr) = user_uuids {
                for el in arr {
                    if let Some(s) = el.as_str() {
                        st.steers.remove(s);
                    }
                }
            }
            st.steers.retain(|_, v| v != "started");
            let was_interrupted = st.interrupted;
            let continue_queued = !was_interrupted
                && (queued > 0 || st.steers.values().any(|s| s == "sent" || s == "queued"));
            let mut final_text = st.turn_text.trim().to_string();
            if final_text.is_empty() && !result_text.trim().is_empty() {
                final_text = result_text.trim().to_string();
            }
            st.turn_text.clear();
            st.stream_blocks.clear();
            st.tool_names.clear();
            st.started_tools.clear();
            st.stream_message_id.clear();
            if !continue_queued {
                st.interrupted = false;
                st.busy = false;
            }
            (was_interrupted, continue_queued, final_text)
        };

        if continue_queued {
            self.set_activity("Thinking…");
            if terminal != "aborted_tools" && !final_text.is_empty() {
                (self.on_event)(AgentEvent::TurnDone(final_text));
            }
            return;
        }
        self.set_activity("");
        if was_interrupted {
            (self.on_event)(AgentEvent::TurnDone(final_text));
        } else if is_error {
            (self.on_event)(AgentEvent::Error(extract_error(root)));
        } else {
            (self.on_event)(AgentEvent::TurnDone(final_text));
        }
    }

    fn set_activity(&self, line: &str) {
        let changed = {
            let mut st = self.state.lock().unwrap();
            if st.last_activity == line {
                false
            } else {
                st.last_activity = line.to_string();
                true
            }
        };
        if changed {
            (self.on_event)(AgentEvent::Activity(line.to_string()));
        }
    }

    fn set_activity_if_empty(&self, line: &str) {
        let changed = {
            let mut st = self.state.lock().unwrap();
            if !st.last_activity.is_empty() || st.last_activity == line {
                false
            } else {
                st.last_activity = line.to_string();
                true
            }
        };
        if changed {
            (self.on_event)(AgentEvent::Activity(line.to_string()));
        }
    }

    fn tool_activity(&self, name: &str, display_name: &str, input: Option<&Map<String, Value>>) -> String {
        match name {
            "Bash" => {
                let mut cmd = single_line(&opt_str(input, "command"));
                if cmd.is_empty() {
                    cmd = single_line(&opt_str(input, "description"));
                }
                if cmd.is_empty() {
                    "Running command…".to_string()
                } else {
                    format!("Running {}", clip(&cmd, 120))
                }
            }
            "Read" => {
                let p = relativize_path(&self.workspace_real, &opt_str(input, "file_path"));
                if p.is_empty() {
                    "Reading file…".to_string()
                } else {
                    format!("Reading {}", clip(&p, 120))
                }
            }
            "Write" => {
                let p = relativize_path(&self.workspace_real, &opt_str(input, "file_path"));
                if p.is_empty() {
                    "Writing file…".to_string()
                } else {
                    format!("Writing {}", clip(&p, 120))
                }
            }
            "Edit" | "MultiEdit" => {
                let p = relativize_path(&self.workspace_real, &opt_str(input, "file_path"));
                if p.is_empty() {
                    "Editing file…".to_string()
                } else {
                    format!("Editing {}", clip(&p, 120))
                }
            }
            "Glob" => {
                let pat = single_line(&opt_str(input, "pattern"));
                if pat.is_empty() {
                    "Finding files…".to_string()
                } else {
                    format!("Finding {}", clip(&pat, 120))
                }
            }
            "Grep" => {
                let pat = single_line(&opt_str(input, "pattern"));
                if pat.is_empty() {
                    "Searching files…".to_string()
                } else {
                    format!("Searching {}", clip(&pat, 120))
                }
            }
            _ => {
                let label = if display_name.is_empty() {
                    clean_tool_name(name)
                } else {
                    display_name.to_string()
                };
                let d = single_line(&opt_str(input, "description"));
                if d.is_empty() {
                    format!("Using {label}…")
                } else {
                    format!("{label}: {}", clip(&d, 120))
                }
            }
        }
    }

    fn claude_tool_label(
        &self,
        name: &str,
        display_name: &str,
        input: Option<&Map<String, Value>>,
    ) -> String {
        match name {
            "Bash" => {
                let mut cmd = single_line(&opt_str(input, "command"));
                if cmd.is_empty() {
                    cmd = single_line(&opt_str(input, "description"));
                }
                clip(&cmd, 160)
            }
            "Read" | "Write" | "Edit" | "MultiEdit" => {
                clip(&relativize_path(&self.workspace_real, &opt_str(input, "file_path")), 160)
            }
            "NotebookEdit" => clip(
                &relativize_path(&self.workspace_real, &opt_str(input, "notebook_path")),
                160,
            ),
            "Glob" | "Grep" => clip(&single_line(&opt_str(input, "pattern")), 160),
            "WebSearch" => clip(&single_line(&opt_str(input, "query")), 160),
            "WebFetch" => clip(&single_line(&opt_str(input, "url")), 160),
            "Agent" | "Task" => {
                let mut d = single_line(&opt_str(input, "description"));
                if d.is_empty() {
                    d = single_line(&opt_str(input, "subagent_type"));
                }
                if d.is_empty() {
                    "Subagent".to_string()
                } else {
                    format!("Subagent: {}", clip(&d, 140))
                }
            }
            "Skill" => {
                let s = single_line(&opt_str(input, "skill"));
                if s.is_empty() {
                    "Skill".to_string()
                } else {
                    format!("Skill {}", clip(&s, 140))
                }
            }
            _ => {
                let label = if display_name.is_empty() {
                    clean_tool_name(name)
                } else {
                    display_name.to_string()
                };
                let d = single_line(&opt_str(input, "description"));
                if d.is_empty() {
                    label
                } else {
                    format!("{label}: {}", clip(&d, 120))
                }
            }
        }
    }

    fn claude_tool_detail(&self, name: &str, input: Option<&Map<String, Value>>) -> String {
        match name {
            "Bash" => {
                let cmd = opt_str(input, "command").trim().to_string();
                if cmd.is_empty() {
                    opt_str(input, "description").trim().to_string()
                } else {
                    cmd
                }
            }
            "Read" | "Write" | "Edit" | "MultiEdit" => {
                opt_str(input, "file_path").trim().to_string()
            }
            "NotebookEdit" => opt_str(input, "notebook_path").trim().to_string(),
            "Glob" | "Grep" => {
                let pat = opt_str(input, "pattern").trim().to_string();
                let path = relativize_path(&self.workspace_real, &opt_str(input, "path"));
                if path.is_empty() {
                    pat
                } else {
                    format!("{pat} ({path})")
                }
            }
            "WebSearch" => opt_str(input, "query").trim().to_string(),
            "WebFetch" => opt_str(input, "url").trim().to_string(),
            "Agent" | "Task" => {
                let d = opt_str(input, "description").trim().to_string();
                if d.is_empty() {
                    opt_str(input, "prompt").trim().to_string()
                } else {
                    d
                }
            }
            _ => {
                let d = opt_str(input, "description").trim().to_string();
                if !d.is_empty() {
                    return d;
                }
                input
                    .filter(|m| !m.is_empty())
                    .map(|m| clip(&Value::Object(m.clone()).to_string(), 500))
                    .unwrap_or_default()
            }
        }
    }
}

fn kill_pid(pid: u32) {
    let _ = std::process::Command::new("kill")
        .args(["-TERM", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn claude_tool_kind(name: &str) -> &'static str {
    match name {
        "Bash" => "command",
        "Read" => "read",
        "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => "edit",
        "Glob" | "Grep" => "search",
        "WebSearch" | "WebFetch" => "web",
        _ => "other",
    }
}

fn internal_tool(name: &str) -> bool {
    name == "TodoWrite" || name == "ToolSearch"
}

fn clean_tool_name(name: &str) -> String {
    if name.starts_with("mcp__") {
        if let Some(idx) = name.rfind("__") {
            if idx + 2 < name.len() {
                return name[idx + 2..].to_string();
            }
        }
    }
    name.to_string()
}

fn tool_display_names(meta: Option<&Vec<Value>>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(arr) = meta else {
        return map;
    };
    for el in arr {
        let Some(item) = el.as_object() else {
            continue;
        };
        let id = get_str(item, "id");
        let display = get_str(item, "display_name");
        if !id.is_empty() && !display.is_empty() {
            map.insert(id, display);
        }
    }
    map
}

fn parse_todos(input: Option<&Map<String, Value>>) -> Option<Vec<TodoItem>> {
    let items = input.and_then(|m| get_arr(m, "todos"))?;
    let mut out = Vec::new();
    for el in items.iter().take(TODO_CAP) {
        let Some(item) = el.as_object() else {
            continue;
        };
        let raw_status = get_str(item, "status");
        let status = match raw_status.as_str() {
            "in_progress" | "completed" => raw_status,
            _ => "pending".to_string(),
        };
        let content = single_line(&get_str(item, "content"));
        let active = single_line(&get_str(item, "activeForm"));
        let text = if status == "in_progress" && !active.is_empty() {
            active
        } else if !content.is_empty() {
            content
        } else {
            active
        };
        if text.is_empty() {
            continue;
        }
        out.push(TodoItem {
            text: clip(&text, 500),
            status,
        });
    }
    Some(out)
}

fn extract_tool_result_content(content: Option<&Value>) -> String {
    let Some(val) = content else {
        return String::new();
    };
    match val {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Array(arr) => {
            let mut parts = Vec::new();
            for el in arr {
                match el {
                    Value::String(s) => parts.push(s.clone()),
                    Value::Object(obj) => {
                        let t = get_str(obj, "text");
                        if !t.is_empty() {
                            parts.push(t);
                        }
                    }
                    _ => {}
                }
            }
            parts.join("\n")
        }
        other => other.to_string(),
    }
}

fn extract_error(root: &Map<String, Value>) -> String {
    let err = get_str(root, "error").trim().to_string();
    if !err.is_empty() {
        return err;
    }
    let res = get_str(root, "result").trim().to_string();
    if !res.is_empty() {
        return res;
    }
    if let Some(arr) = get_arr(root, "errors") {
        let parts: Vec<String> = arr
            .iter()
            .filter_map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from))
            .collect();
        if !parts.is_empty() {
            return parts.join("\n");
        }
    }
    let sub = get_str(root, "subtype");
    if sub.is_empty() {
        "Claude Code request failed.".to_string()
    } else {
        format!("Claude Code failed: {sub}")
    }
}

fn user_message_json(text: &str, priority: Option<&str>, uuid: &str) -> String {
    let mut root = json!({
        "type": "user",
        "message": {
            "role": "user",
            "content": [{ "type": "text", "text": text }]
        },
        "uuid": uuid
    });
    if let Some(p) = priority {
        root.as_object_mut()
            .unwrap()
            .insert("priority".to_string(), Value::String(p.to_string()));
    }
    root.to_string()
}

fn control_request_json(id: &str, request: Value) -> String {
    json!({
        "type": "control_request",
        "request_id": id,
        "request": request
    })
    .to_string()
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

fn get_bool(obj: &Map<String, Value>, key: &str) -> bool {
    obj.get(key).and_then(|v| v.as_bool()).unwrap_or(false)
}

fn get_i64(obj: &Map<String, Value>, key: &str, fallback: i64) -> i64 {
    obj.get(key).and_then(|v| v.as_i64()).unwrap_or(fallback)
}
