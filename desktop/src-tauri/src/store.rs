use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::net::TcpListener;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

use crate::cli;

const MAX_RENDER_IMAGE_BYTES: u64 = 15 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolId {
    Claude,
    Codex,
    Antigravity,
}

impl ToolId {
    pub const ALL: [ToolId; 3] = [ToolId::Antigravity, ToolId::Claude, ToolId::Codex];

    pub fn label(self) -> &'static str {
        match self {
            ToolId::Claude => "Claude Code",
            ToolId::Codex => "Codex",
            ToolId::Antigravity => "Antigravity",
        }
    }

    pub fn command(self) -> &'static str {
        match self {
            ToolId::Claude => "claude",
            ToolId::Codex => "codex",
            ToolId::Antigravity => "agy",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelChoice {
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub effort: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabSettings {
    pub default_tool: ToolId,
    #[serde(default)]
    pub choices: HashMap<ToolId, ModelChoice>,
}

impl Default for LabSettings {
    fn default() -> Self {
        let mut choices = HashMap::new();
        choices.insert(
            ToolId::Antigravity,
            ModelChoice {
                model: "gemini-4-neon".to_string(),
                effort: "high".to_string(),
            },
        );
        Self {
            default_tool: ToolId::Antigravity,
            choices,
        }
    }
}

impl LabSettings {
    pub fn choice(&self, tool: ToolId) -> ModelChoice {
        self.choices.get(&tool).cloned().unwrap_or_default()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMeta {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub named: bool,
    pub tool: ToolId,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub effort: String,
    #[serde(default)]
    pub archived: bool,
    pub created_at: u64,
    pub activity_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub port: u16,
    pub rcon_port: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageItem {
    #[serde(rename = "type")]
    pub item_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
}

impl MessageItem {
    pub fn text(s: impl Into<String>) -> Self {
        Self {
            item_type: "text".to_string(),
            text: Some(s.into()),
            id: None,
            kind: None,
            label: None,
            detail: None,
            state: None,
            exit_code: None,
            output: None,
        }
    }

    pub fn tool(
        id: String,
        kind: String,
        label: String,
        detail: String,
        state: String,
        exit_code: Option<i32>,
        output: Option<String>,
    ) -> Self {
        Self {
            item_type: "tool".to_string(),
            text: None,
            id: Some(id),
            kind: Some(kind),
            label: Some(label),
            detail: Some(detail),
            state: Some(state),
            exit_code,
            output: output.filter(|s| !s.is_empty()),
        }
    }

    pub fn is_tool(&self) -> bool {
        self.item_type == "tool"
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub author: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<MessageItem>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoItem {
    pub text: String,
    pub status: String, // "pending" | "in_progress" | "completed"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildBounds {
    pub width: i64,
    pub height: i64,
    pub depth: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildManifest {
    pub label: Option<String>,
    pub block_count: Option<u64>,
    pub entity_count: Option<u64>,
    pub bounds: Option<BuildBounds>,
    pub lint_ok: Option<bool>,
    pub lint_errors: u64,
    pub lint_warnings: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderFile {
    pub name: String,
    pub modified_ms: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub id: String,
    pub title: String,
    pub named: bool,
    pub tool: ToolId,
    pub model: String,
    pub effort: String,
    pub archived: bool,
    pub created_at: u64,
    pub activity_at: u64,
    pub port: u16,
    pub rcon_port: u16,
    pub message_count: usize,
    pub has_build: bool,
    pub busy: bool,
    pub world_state: String,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn lab_root() -> Result<PathBuf, String> {
    Ok(cli::home_dir()?.join(".mcai").join("lab"))
}

pub fn chat_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    validate_segment(id, "chat id")?;
    Ok(root.join(id))
}

pub fn workspace_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    Ok(chat_dir(root, id)?.join("workspace"))
}

pub fn sim_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    Ok(chat_dir(root, id)?.join("sim"))
}

pub fn validate_segment(value: &str, label: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err(format!("Empty {label}."));
    }
    let mut components = Path::new(value).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => Ok(()),
        _ => Err(format!("Invalid {label}: {value}")),
    }
}

pub fn display_path(path: &Path) -> String {
    if let Ok(home) = cli::home_dir() {
        if let Ok(rel) = path.strip_prefix(&home) {
            return format!("~/{}", rel.display());
        }
    }
    path.display().to_string()
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let tmp = path.with_extension(format!("tmp.{}", Uuid::new_v4()));
    fs::write(&tmp, contents).map_err(|e| format!("Failed to write {}: {e}", tmp.display()))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to replace {}: {e}", path.display())
    })
}

pub fn load_settings(root: &Path) -> LabSettings {
    let path = root.join("settings.json");
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<LabSettings>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_settings(root: &Path, settings: &LabSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    write_atomic(&root.join("settings.json"), &json)
}

pub fn read_chat_meta(root: &Path, id: &str) -> Result<ChatMeta, String> {
    let path = chat_dir(root, id)?.join("chat.json");
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read chat.json for {id}: {e}"))?;
    serde_json::from_str::<ChatMeta>(&raw)
        .map_err(|e| format!("Invalid chat.json for {id}: {e}"))
}

pub fn write_chat_meta(root: &Path, meta: &ChatMeta) -> Result<(), String> {
    let dir = chat_dir(root, &meta.id)?;
    let json = serde_json::to_string_pretty(meta)
        .map_err(|e| format!("Failed to serialize chat.json: {e}"))?;
    write_atomic(&dir.join("chat.json"), &json)
}

pub fn read_messages(root: &Path, id: &str) -> Result<Vec<Message>, String> {
    let path = chat_dir(root, id)?.join("messages.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read messages.json for {id}: {e}"))?;
    serde_json::from_str::<Vec<Message>>(&raw)
        .map_err(|e| format!("Invalid messages.json for {id}: {e}"))
}

pub fn write_messages(root: &Path, id: &str, messages: &[Message]) -> Result<(), String> {
    let dir = chat_dir(root, id)?;
    let json = serde_json::to_string_pretty(messages)
        .map_err(|e| format!("Failed to serialize messages.json: {e}"))?;
    write_atomic(&dir.join("messages.json"), &json)
}

pub fn list_chat_metas(root: &Path) -> Vec<ChatMeta> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut chats = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let meta_path = path.join("chat.json");
        if !meta_path.is_file() {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&meta_path) {
            if let Ok(meta) = serde_json::from_str::<ChatMeta>(&raw) {
                chats.push(meta);
            }
        }
    }
    chats.sort_by(|a, b| {
        b.activity_at
            .cmp(&a.activity_at)
            .then_with(|| b.created_at.cmp(&a.created_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    chats
}

fn used_ports(root: &Path) -> HashSet<u16> {
    let mut used = HashSet::new();
    for chat in list_chat_metas(root) {
        if chat.port > 0 {
            used.insert(chat.port);
        }
        if chat.rcon_port > 0 {
            used.insert(chat.rcon_port);
        }
    }
    used
}

fn bind_free_port(avoid: &HashSet<u16>) -> Result<(TcpListener, u16), String> {
    for _ in 0..64 {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| format!("Failed to allocate free TCP port: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read allocated port: {e}"))?
            .port();
        if !avoid.contains(&port) {
            return Ok((listener, port));
        }
    }
    Err("Failed to find a non-colliding free TCP port.".to_string())
}

pub fn allocate_ports(root: &Path) -> Result<(u16, u16), String> {
    let mut avoid = used_ports(root);
    let (l1, port) = bind_free_port(&avoid)?;
    avoid.insert(port);
    let (l2, rcon_port) = bind_free_port(&avoid)?;
    drop(l2);
    drop(l1);
    Ok((port, rcon_port))
}

pub fn create_conversation(
    root: &Path,
    tool: ToolId,
    model: String,
    effort: String,
) -> Result<ChatMeta, String> {
    fs::create_dir_all(root).map_err(|e| format!("Failed to create lab dir: {e}"))?;
    let id = Uuid::new_v4().to_string();
    let dir = chat_dir(root, &id)?;
    fs::create_dir_all(dir.join("workspace"))
        .map_err(|e| format!("Failed to create workspace dir: {e}"))?;
    fs::create_dir_all(dir.join("sim")).map_err(|e| format!("Failed to create sim dir: {e}"))?;

    let (port, rcon_port) = allocate_ports(root)?;
    let now = now_ms();
    let meta = ChatMeta {
        id: id.clone(),
        title: "New Chat".to_string(),
        named: false,
        tool,
        model,
        effort,
        archived: false,
        created_at: now,
        activity_at: now,
        session_id: None,
        port,
        rcon_port,
    };
    write_chat_meta(root, &meta)?;
    write_messages(root, &id, &[])?;
    Ok(meta)
}

pub fn derive_title_from_text(text: &str) -> String {
    let clean = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.is_empty() {
        return "New Chat".to_string();
    }
    let mut chars = clean.chars();
    let taken: String = chars.by_ref().take(72).collect();
    if chars.next().is_some() {
        let trimmed: String = taken.chars().take(71).collect();
        format!("{trimmed}…")
    } else {
        taken
    }
}

pub fn load_build_manifest(workspace: &Path) -> Option<BuildManifest> {
    let raw = fs::read_to_string(workspace.join("out").join("manifest.json")).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let obj = val.as_object()?;

    let bounds = obj.get("bounds").and_then(|b| b.as_object()).and_then(|b| {
        let min_x = b.get("minX")?.as_i64()?;
        let max_x = b.get("maxX")?.as_i64()?;
        let min_y = b.get("minY")?.as_i64()?;
        let max_y = b.get("maxY")?.as_i64()?;
        let min_z = b.get("minZ")?.as_i64()?;
        let max_z = b.get("maxZ")?.as_i64()?;
        Some(BuildBounds {
            width: max_x - min_x + 1,
            height: max_y - min_y + 1,
            depth: max_z - min_z + 1,
        })
    });

    let lint = obj.get("lint").and_then(|l| l.as_object());

    Some(BuildManifest {
        label: obj.get("label").and_then(|v| v.as_str()).map(String::from),
        block_count: obj.get("blockCount").and_then(|v| v.as_u64()),
        entity_count: obj.get("entityCount").and_then(|v| v.as_u64()),
        bounds,
        lint_ok: lint.and_then(|l| l.get("ok")).and_then(|v| v.as_bool()),
        lint_errors: lint
            .and_then(|l| l.get("errorCount"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        lint_warnings: lint
            .and_then(|l| l.get("warningCount"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
    })
}

pub fn has_build_output(workspace: &Path) -> bool {
    let out = workspace.join("out");
    out.join("manifest.json").is_file()
        || out.join("build.litematic").is_file()
        || !list_render_files(workspace).is_empty()
}

/// Lists `workspace/out/*.png` sorted newest first by modified time.
pub fn list_render_files(workspace: &Path) -> Vec<RenderFile> {
    let out_dir = workspace.join("out");
    let Ok(entries) = fs::read_dir(out_dir) else {
        return Vec::new();
    };
    let mut files: Vec<RenderFile> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let meta = fs::metadata(&path).ok()?;
            if !meta.is_file() {
                return None;
            }
            let name = path.file_name()?.to_str()?.to_string();
            if !name.ends_with(".png") {
                return None;
            }
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            Some(RenderFile {
                name,
                modified_ms,
                size: meta.len(),
            })
        })
        .collect();

    files.sort_by(|a, b| {
        b.modified_ms
            .cmp(&a.modified_ms)
            .then_with(|| a.name.cmp(&b.name))
    });
    files
}

pub fn list_workspace_artifacts(workspace: &Path) -> (Vec<String>, Vec<String>) {
    let mut trials = Vec::new();
    let mut schematics = Vec::new();

    if let Ok(entries) = fs::read_dir(workspace) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.ends_with(".java") {
                    trials.push(name.to_string());
                } else if name.ends_with(".litematic") || name.ends_with(".nbt") {
                    schematics.push(name.to_string());
                }
            }
        }
    }

    if let Ok(entries) = fs::read_dir(workspace.join("out")) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.ends_with(".litematic") || name.ends_with(".nbt") {
                    schematics.push(format!("out/{name}"));
                }
            }
        }
    }

    trials.sort();
    schematics.sort();
    (trials, schematics)
}

pub fn read_render_data_url(root: &Path, id: &str, filename: &str) -> Result<String, String> {
    validate_segment(id, "chat id")?;
    validate_segment(filename, "filename")?;
    if !filename.ends_with(".png") {
        return Err("Only PNG render previews can be loaded.".to_string());
    }

    let image_path = workspace_dir(root, id)?.join("out").join(filename);
    let meta = fs::metadata(&image_path).map_err(|e| format!("Render image not found: {e}"))?;
    if !meta.is_file() {
        return Err("Render path is not a file.".to_string());
    }
    if meta.len() > MAX_RENDER_IMAGE_BYTES {
        return Err("Render image exceeds size limit.".to_string());
    }

    let bytes =
        fs::read(&image_path).map_err(|e| format!("Failed to read render image: {e}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/png;base64,{encoded}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("mcai-lab-store-{name}-{}", Uuid::new_v4()))
    }

    #[test]
    fn creates_conversation_allocates_distinct_ports_and_orders_by_activity() {
        let root = temp_root("ports");
        let a = create_conversation(&root, ToolId::Antigravity, "".into(), "".into()).unwrap();
        let b = create_conversation(&root, ToolId::Claude, "sonnet".into(), "high".into()).unwrap();

        assert_ne!(a.port, a.rcon_port);
        assert_ne!(b.port, b.rcon_port);
        assert_ne!(a.port, b.port);
        assert_ne!(a.port, b.rcon_port);
        assert_ne!(a.rcon_port, b.port);
        assert_ne!(a.rcon_port, b.rcon_port);
        assert!(root.join(&a.id).join("workspace").is_dir());
        assert!(root.join(&a.id).join("sim").is_dir());

        // Move a's activityAt ahead of b and verify ordering
        let mut a2 = a.clone();
        a2.activity_at = b.activity_at + 10_000;
        write_chat_meta(&root, &a2).unwrap();

        let listed = list_chat_metas(&root);
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].id, a.id);
        assert_eq!(listed[1].id, b.id);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_path_traversal_on_renders() {
        let root = temp_root("guard");
        assert!(read_render_data_url(&root, "../etc", "a.png").is_err());
        assert!(read_render_data_url(&root, "abc", "../secret.png").is_err());
        assert!(read_render_data_url(&root, "abc", "notes.txt").is_err());
    }
}
