use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

const MAX_PREVIEW_IMAGE_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub author: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub key: String,
    pub id: String,
    pub profile: String,
    pub title: String,
    pub provider: Option<String>,
    pub archived: bool,
    pub message_count: usize,
    pub preview: String,
    pub updated_at_ms: u64,
    pub has_build: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatListResult {
    pub root_dir: String,
    pub profiles: Vec<String>,
    pub chats: Vec<ChatSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchematicPlacement {
    pub id: String,
    pub name: String,
    pub origin: Option<[i64; 3]>,
    pub rotation: Option<i64>,
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceContext {
    pub dimension: Option<String>,
    pub mode: Option<String>,
    pub player: Option<[i64; 3]>,
    pub facing: Option<String>,
    pub can_build: Option<bool>,
    pub singleplayer: Option<bool>,
    pub mark_count: usize,
    pub schematics: Vec<SchematicPlacement>,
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDetail {
    pub summary: ChatSummary,
    pub workspace_path: String,
    pub messages: Vec<Message>,
    pub context: Option<WorkspaceContext>,
    pub manifest: Option<BuildManifest>,
    pub render_files: Vec<String>,
    pub trials: Vec<String>,
    pub schematics: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
struct ThreadMetaRaw {
    id: String,
    tool: Option<String>,
    title: Option<String>,
    #[serde(default)]
    archived: bool,
}

#[derive(Debug, Clone)]
struct ThreadMeta {
    title: Option<String>,
    provider: Option<String>,
    archived: bool,
}

pub fn profiles_root() -> Result<PathBuf, String> {
    if let Ok(override_dir) = std::env::var("MCAI_PROFILES_DIR") {
        if !override_dir.is_empty() {
            return Ok(PathBuf::from(override_dir));
        }
    }

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME")
            .ok_or_else(|| "Could not resolve HOME directory.".to_string())?;
        Ok(PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join("ModrinthApp")
            .join("profiles"))
    }

    #[cfg(target_os = "windows")]
    {
        let appdata = std::env::var_os("APPDATA")
            .ok_or_else(|| "Could not resolve APPDATA directory.".to_string())?;
        Ok(PathBuf::from(appdata).join("ModrinthApp").join("profiles"))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let home = std::env::var_os("HOME")
            .ok_or_else(|| "Could not resolve HOME directory.".to_string())?;
        Ok(PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("ModrinthApp")
            .join("profiles"))
    }
}

fn validate_segment(value: &str, label: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err(format!("Empty {label}."));
    }
    let mut components = Path::new(value).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => Ok(()),
        _ => Err(format!("Invalid {label}: {value}")),
    }
}

fn display_path(path: &Path) -> String {
    if let Some(home) = std::env::var_os("HOME") {
        let home_path = PathBuf::from(home);
        if let Ok(rel) = path.strip_prefix(&home_path) {
            return format!("~/{}", rel.display());
        }
    }
    path.display().to_string()
}

fn normalize_provider(raw: &str) -> Option<String> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "CLAUDE" | "CLAUDE CODE" => Some("Claude Code".to_string()),
        "CODEX" => Some("Codex".to_string()),
        "AGY" | "ANTIGRAVITY" => Some("Antigravity".to_string()),
        _ => None,
    }
}

fn infer_provider(messages: &[Message]) -> Option<String> {
    for msg in messages.iter().rev() {
        if let Some(provider) = normalize_provider(&msg.author) {
            return Some(provider);
        }
    }
    None
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn truncate_chars(text: &str, max: usize) -> String {
    let mut chars = text.chars();
    let collected: String = chars.by_ref().take(max).collect();
    if chars.next().is_some() {
        let trimmed: String = collected.chars().take(max.saturating_sub(1)).collect();
        format!("{trimmed}…")
    } else {
        collected
    }
}

fn derive_title(messages: &[Message]) -> String {
    let Some(first) = messages.first() else {
        return "New Chat".to_string();
    };
    let clean = collapse_whitespace(&first.text);
    if clean.is_empty() {
        "New Chat".to_string()
    } else {
        truncate_chars(&clean, 72)
    }
}

fn derive_preview(messages: &[Message]) -> String {
    for msg in messages.iter().rev() {
        let clean = collapse_whitespace(&msg.text);
        if !clean.is_empty() {
            return truncate_chars(&clean, 120);
        }
    }
    String::new()
}

fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn load_thread_metadata(mcai_dir: &Path) -> HashMap<String, ThreadMeta> {
    let mut meta_map = HashMap::new();
    let Ok(entries) = fs::read_dir(mcai_dir) else {
        return meta_map;
    };

    let mut files: Vec<(bool, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.ends_with(".chats.json") {
            files.push((false, path));
        } else if name.ends_with(".threads.json") {
            files.push((true, path));
        }
    }
    // Load legacy .chats.json first so newer .threads.json takes precedence.
    files.sort_by_key(|(is_threads, path)| (*is_threads, path.clone()));

    for (_, path) in files {
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(list) = serde_json::from_str::<Vec<ThreadMetaRaw>>(&raw) else {
            continue;
        };
        for item in list {
            let provider = item.tool.as_deref().and_then(normalize_provider);
            let title = item
                .title
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty());
            meta_map.insert(
                item.id,
                ThreadMeta {
                    title,
                    provider,
                    archived: item.archived,
                },
            );
        }
    }

    meta_map
}

fn read_messages(conversation_path: &Path) -> Result<Vec<Message>, String> {
    let raw = fs::read_to_string(conversation_path)
        .map_err(|e| format!("Failed to read conversation.json: {e}"))?;
    serde_json::from_str::<Vec<Message>>(&raw)
        .map_err(|e| format!("Invalid conversation.json format: {e}"))
}

fn build_summary(
    profile: &str,
    id: &str,
    chat_dir: &Path,
    conversation_path: &Path,
    messages: &[Message],
    meta: Option<&ThreadMeta>,
) -> ChatSummary {
    let meta_title = meta
        .and_then(|m| m.title.as_deref())
        .filter(|t| !t.eq_ignore_ascii_case("New Chat") || messages.is_empty());
    let title = meta_title
        .map(|s| s.to_string())
        .unwrap_or_else(|| derive_title(messages));
    let provider = meta
        .and_then(|m| m.provider.clone())
        .or_else(|| infer_provider(messages));
    let archived = meta.map(|m| m.archived).unwrap_or(false);
    let out_dir = chat_dir.join("out");
    let has_build =
        out_dir.join("build.litematic").is_file() || out_dir.join("manifest.json").is_file();

    ChatSummary {
        key: format!("{profile}/{id}"),
        id: id.to_string(),
        profile: profile.to_string(),
        title,
        provider,
        archived,
        message_count: messages.len(),
        preview: derive_preview(messages),
        updated_at_ms: modified_ms(conversation_path),
        has_build,
    }
}

fn parse_i64_triple(val: Option<&Value>) -> Option<[i64; 3]> {
    let arr = val?.as_array()?;
    if arr.len() < 3 {
        return None;
    }
    Some([arr[0].as_i64()?, arr[1].as_i64()?, arr[2].as_i64()?])
}

fn load_workspace_context(chat_dir: &Path) -> Option<WorkspaceContext> {
    let raw = fs::read_to_string(chat_dir.join("context.json")).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let obj = val.as_object()?;

    let mark_count = obj
        .get("guide")
        .and_then(|g| g.get("marks"))
        .and_then(|m| m.as_object())
        .map(|m| m.len())
        .unwrap_or(0);

    let schematics = obj
        .get("schematics")
        .and_then(|s| s.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let map = item.as_object()?;
                    Some(SchematicPlacement {
                        id: map.get("id")?.as_str()?.to_string(),
                        name: map
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Unnamed")
                            .to_string(),
                        origin: parse_i64_triple(map.get("origin")),
                        rotation: map.get("rotation").and_then(|v| v.as_i64()),
                        enabled: map.get("enabled").and_then(|v| v.as_bool()),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Some(WorkspaceContext {
        dimension: obj
            .get("dimension")
            .and_then(|v| v.as_str())
            .map(String::from),
        mode: obj.get("mode").and_then(|v| v.as_str()).map(String::from),
        player: parse_i64_triple(obj.get("player")),
        facing: obj.get("facing").and_then(|v| v.as_str()).map(String::from),
        can_build: obj.get("canBuild").and_then(|v| v.as_bool()),
        singleplayer: obj.get("singleplayer").and_then(|v| v.as_bool()),
        mark_count,
        schematics,
    })
}

fn load_build_manifest(chat_dir: &Path) -> Option<BuildManifest> {
    let raw = fs::read_to_string(chat_dir.join("out").join("manifest.json")).ok()?;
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

fn list_render_files(chat_dir: &Path) -> Vec<String> {
    let out_dir = chat_dir.join("out");
    let Ok(entries) = fs::read_dir(out_dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return None;
            }
            let name = path.file_name()?.to_str()?.to_string();
            name.ends_with(".png").then_some(name)
        })
        .collect();

    let priority = |name: &str| -> usize {
        match name {
            "iso_nw.png" => 0,
            "iso_se.png" => 1,
            "annotated.png" => 2,
            "front.png" => 3,
            "right.png" => 4,
            "top.png" => 5,
            _ => 10,
        }
    };
    names.sort_by(|a, b| priority(a).cmp(&priority(b)).then_with(|| a.cmp(b)));
    names
}

fn list_workspace_artifacts(chat_dir: &Path) -> (Vec<String>, Vec<String>) {
    let mut trials = Vec::new();
    let mut schematics = Vec::new();

    if let Ok(entries) = fs::read_dir(chat_dir) {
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

    if let Ok(entries) = fs::read_dir(chat_dir.join("out")) {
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

pub fn scan_chats(root: &Path) -> ChatListResult {
    let mut profiles = BTreeSet::new();
    let mut chats = Vec::new();

    if let Ok(profile_entries) = fs::read_dir(root) {
        for profile_entry in profile_entries.flatten() {
            let profile_path = profile_entry.path();
            if !profile_path.is_dir() {
                continue;
            }
            let Some(profile_name) = profile_path
                .file_name()
                .and_then(|n| n.to_str())
                .map(String::from)
            else {
                continue;
            };
            let mcai_dir = profile_path.join("minecraft-ai");
            if !mcai_dir.is_dir() {
                continue;
            }

            let meta_map = load_thread_metadata(&mcai_dir);
            let Ok(chat_entries) = fs::read_dir(&mcai_dir) else {
                continue;
            };

            let mut found_in_profile = false;
            for chat_entry in chat_entries.flatten() {
                let chat_dir = chat_entry.path();
                if !chat_dir.is_dir() {
                    continue;
                }
                let conversation_path = chat_dir.join("conversation.json");
                if !conversation_path.is_file() {
                    continue;
                }
                let Some(chat_id) = chat_dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(String::from)
                else {
                    continue;
                };
                let Ok(messages) = read_messages(&conversation_path) else {
                    continue;
                };

                found_in_profile = true;
                chats.push(build_summary(
                    &profile_name,
                    &chat_id,
                    &chat_dir,
                    &conversation_path,
                    &messages,
                    meta_map.get(&chat_id),
                ));
            }
            if found_in_profile {
                profiles.insert(profile_name);
            }
        }
    }

    chats.sort_by(|a, b| {
        b.updated_at_ms
            .cmp(&a.updated_at_ms)
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });

    ChatListResult {
        root_dir: display_path(root),
        profiles: profiles.into_iter().collect(),
        chats,
    }
}

pub fn load_chat_detail(root: &Path, profile: &str, id: &str) -> Result<ChatDetail, String> {
    validate_segment(profile, "profile")?;
    validate_segment(id, "chat id")?;

    let mcai_dir = root.join(profile).join("minecraft-ai");
    let chat_dir = mcai_dir.join(id);
    let conversation_path = chat_dir.join("conversation.json");
    if !conversation_path.is_file() {
        return Err(format!("Conversation not found for {profile}/{id}."));
    }

    let messages = read_messages(&conversation_path)?;
    let meta_map = load_thread_metadata(&mcai_dir);
    let summary = build_summary(
        profile,
        id,
        &chat_dir,
        &conversation_path,
        &messages,
        meta_map.get(id),
    );

    let (trials, schematics) = list_workspace_artifacts(&chat_dir);

    Ok(ChatDetail {
        summary,
        workspace_path: display_path(&chat_dir),
        messages,
        context: load_workspace_context(&chat_dir),
        manifest: load_build_manifest(&chat_dir),
        render_files: list_render_files(&chat_dir),
        trials,
        schematics,
    })
}

pub fn read_render_data_url(
    root: &Path,
    profile: &str,
    id: &str,
    filename: &str,
) -> Result<String, String> {
    validate_segment(profile, "profile")?;
    validate_segment(id, "chat id")?;
    validate_segment(filename, "filename")?;
    if !filename.ends_with(".png") {
        return Err("Only PNG render previews can be loaded.".to_string());
    }

    let image_path = root
        .join(profile)
        .join("minecraft-ai")
        .join(id)
        .join("out")
        .join(filename);
    let meta = fs::metadata(&image_path).map_err(|e| format!("Preview image not found: {e}"))?;
    if !meta.is_file() {
        return Err("Preview path is not a file.".to_string());
    }
    if meta.len() > MAX_PREVIEW_IMAGE_BYTES {
        return Err("Preview image exceeds size limit.".to_string());
    }

    let bytes =
        fs::read(&image_path).map_err(|e| format!("Failed to read preview image: {e}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/png;base64,{encoded}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("mcai-desktop-test-{name}-{nanos}"))
    }

    #[test]
    fn scans_multiple_profiles_and_merges_thread_metadata() {
        let root = temp_root("scan");
        let main_chat = root.join("Main/minecraft-ai/11111111-1111-1111-1111-111111111111");
        let alt_chat = root.join("Test/minecraft-ai/11111111-1111-1111-1111-111111111111");
        fs::create_dir_all(main_chat.join("out")).unwrap();
        fs::create_dir_all(&alt_chat).unwrap();

        fs::write(
            root.join("Main/minecraft-ai/world.threads.json"),
            r#"[{"id":"11111111-1111-1111-1111-111111111111","tool":"CLAUDE","title":"Iron Farm Build","archived":false}]"#,
        )
        .unwrap();
        fs::write(
            main_chat.join("conversation.json"),
            r#"[{"author":"You","text":"Build an iron farm"},{"author":"Claude Code","text":"Done."}]"#,
        )
        .unwrap();
        fs::write(
            main_chat.join("out/manifest.json"),
            r#"{"label":"iron_farm","blockCount":512,"bounds":{"minX":0,"minY":0,"minZ":0,"maxX":7,"maxY":9,"maxZ":7},"lint":{"ok":true,"errorCount":0,"warningCount":1}}"#,
        )
        .unwrap();
        fs::write(
            alt_chat.join("conversation.json"),
            r#"[{"author":"You","text":"How do hoppers work?"},{"author":"Antigravity","text":"They transfer items."}]"#,
        )
        .unwrap();

        let listed = scan_chats(&root);
        assert_eq!(listed.profiles, vec!["Main", "Test"]);
        assert_eq!(listed.chats.len(), 2);

        let main = listed.chats.iter().find(|c| c.profile == "Main").unwrap();
        assert_eq!(main.title, "Iron Farm Build");
        assert_eq!(main.provider.as_deref(), Some("Claude Code"));
        assert!(main.has_build);

        let alt = listed.chats.iter().find(|c| c.profile == "Test").unwrap();
        assert_eq!(alt.title, "How do hoppers work?");
        assert_eq!(alt.provider.as_deref(), Some("Antigravity"));

        let detail =
            load_chat_detail(&root, "Main", "11111111-1111-1111-1111-111111111111").unwrap();
        assert_eq!(detail.messages.len(), 2);
        let manifest = detail.manifest.unwrap();
        assert_eq!(manifest.block_count, Some(512));
        assert_eq!(manifest.bounds.unwrap().width, 8);
        assert_eq!(manifest.lint_warnings, 1);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_path_traversal_segments() {
        let root = temp_root("guard");
        assert!(load_chat_detail(&root, "../etc", "abc").is_err());
        assert!(load_chat_detail(&root, "Main", "a/b").is_err());
        assert!(read_render_data_url(&root, "Main", "abc", "../secret.png").is_err());
        assert!(read_render_data_url(&root, "Main", "abc", "notes.txt").is_err());
    }
}
