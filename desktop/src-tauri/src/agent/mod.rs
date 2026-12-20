pub mod agy;
pub mod claude;
pub mod codex;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::store::{TodoItem, ToolId};

pub const TOOL_OUTPUT_CAP: usize = 4000;

#[derive(Debug, Clone)]
pub enum AgentEvent {
    SessionId(String),
    TextDelta(String),
    Activity(String),
    ToolStarted {
        id: String,
        kind: String,
        label: String,
        detail: String,
    },
    ToolFinished {
        id: String,
        ok: bool,
        exit_code: Option<i32>,
        output: String,
    },
    Todos(Vec<TodoItem>),
    Title(String),
    TurnDone(String),
    Error(String),
}

pub type EventCallback = Arc<dyn Fn(AgentEvent) + Send + Sync>;

#[derive(Debug, Clone)]
pub struct LiveSessionConfig {
    pub workspace: PathBuf,
    pub sim_dir: PathBuf,
    pub model: String,
    pub effort: String,
    pub system_prompt: String,
    pub resume_session_id: Option<String>,
    pub title_hint: Option<String>,
}

pub enum LiveSession {
    Claude(Arc<claude::ClaudeSession>),
    Codex(Arc<codex::CodexSession>),
    Antigravity(Arc<agy::AgySession>),
}

impl LiveSession {
    pub fn spawn(tool: ToolId, config: LiveSessionConfig, on_event: EventCallback) -> Self {
        match tool {
            ToolId::Claude => Self::Claude(claude::ClaudeSession::start(config, on_event)),
            ToolId::Codex => Self::Codex(codex::CodexSession::start(config, on_event)),
            ToolId::Antigravity => Self::Antigravity(agy::AgySession::start(config, on_event)),
        }
    }

    pub fn send(&self, text: String) {
        match self {
            Self::Claude(s) => s.send(text),
            Self::Codex(s) => s.send(text),
            Self::Antigravity(s) => s.send(text),
        }
    }

    pub fn interrupt(&self) {
        match self {
            Self::Claude(s) => s.interrupt(),
            Self::Codex(s) => s.interrupt(),
            Self::Antigravity(s) => s.interrupt(),
        }
    }

    pub fn close(&self) {
        match self {
            Self::Claude(s) => s.close(),
            Self::Codex(s) => s.close(),
            Self::Antigravity(s) => s.close(),
        }
    }

    pub fn busy(&self) -> bool {
        match self {
            Self::Claude(s) => s.busy(),
            Self::Codex(s) => s.busy(),
            Self::Antigravity(s) => s.busy(),
        }
    }

    pub fn alive(&self) -> bool {
        match self {
            Self::Claude(s) => s.alive(),
            Self::Codex(s) => s.alive(),
            Self::Antigravity(s) => s.alive(),
        }
    }

    pub fn session_id(&self) -> Option<String> {
        match self {
            Self::Claude(s) => s.session_id(),
            Self::Codex(s) => s.session_id(),
            Self::Antigravity(s) => s.session_id(),
        }
    }
}

pub fn trim_output(raw: &str) -> String {
    if raw.is_empty() {
        return String::new();
    }
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let s = normalized
        .trim_start_matches('\n')
        .trim_end_matches(|c| c == '\n' || c == ' ' || c == '\t');
    if s.chars().count() <= TOOL_OUTPUT_CAP {
        return s.to_string();
    }
    let total = s.chars().count();
    let skip = total - TOOL_OUTPUT_CAP;
    let tail: String = s.chars().skip(skip).collect();
    let tail = if let Some(nl) = tail.find('\n') {
        if nl < 200 && nl + 1 < tail.len() {
            tail[nl + 1..].to_string()
        } else {
            tail
        }
    } else {
        tail
    };
    format!("… (earlier output omitted)\n{tail}")
}

pub fn single_line(raw: &str) -> String {
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            return trimmed.split_whitespace().collect::<Vec<_>>().join(" ");
        }
    }
    String::new()
}

pub fn clip(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    if max_chars <= 1 {
        return text.chars().take(max_chars).collect();
    }
    let taken: String = text.chars().take(max_chars - 1).collect();
    format!("{taken}…")
}

pub fn real_path(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

pub fn relativize_path(workspace: &Path, raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let candidate = Path::new(trimmed);
    let resolved = std::fs::canonicalize(candidate).unwrap_or_else(|_| candidate.to_path_buf());
    if let Ok(rel) = resolved.strip_prefix(workspace) {
        let s = rel.display().to_string();
        return if s.is_empty() { ".".to_string() } else { s };
    }
    if let Ok(rel) = candidate.strip_prefix(workspace) {
        let s = rel.display().to_string();
        return if s.is_empty() { ".".to_string() } else { s };
    }
    let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() > 3 {
        format!("…/{}/{}", parts[parts.len() - 2], parts[parts.len() - 1])
    } else {
        trimmed.to_string()
    }
}

pub fn first_non_blank<'a>(values: &[&'a str]) -> &'a str {
    for v in values {
        if !v.trim().is_empty() {
            return v;
        }
    }
    ""
}
