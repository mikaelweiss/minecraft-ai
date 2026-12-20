use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::OnceLock;

use crate::cli;
use crate::store::ToolId;

const LEVELS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
    pub efforts: Vec<String>,
}

pub fn installed_tools() -> Vec<ToolId> {
    ToolId::ALL
        .into_iter()
        .filter(|tool| cli::find_tool(tool.command()).is_some())
        .collect()
}

pub fn list_models(tool: ToolId) -> Result<Vec<ModelInfo>, String> {
    match tool {
        ToolId::Claude => Ok(claude_models()),
        ToolId::Codex => codex_models(),
        ToolId::Antigravity => antigravity_models(),
    }
}

fn claude_models() -> Vec<ModelInfo> {
    let efforts: Vec<String> = LEVELS.iter().map(|s| (*s).to_string()).collect();
    vec![
        ModelInfo {
            id: "opus".to_string(),
            label: "Opus".to_string(),
            efforts: efforts.clone(),
        },
        ModelInfo {
            id: "sonnet".to_string(),
            label: "Sonnet".to_string(),
            efforts: efforts.clone(),
        },
        ModelInfo {
            id: "haiku".to_string(),
            label: "Haiku".to_string(),
            efforts: efforts.clone(),
        },
        ModelInfo {
            id: "fable".to_string(),
            label: "Fable".to_string(),
            efforts,
        },
    ]
}

fn codex_models() -> Result<Vec<ModelInfo>, String> {
    let codex_home = std::env::var_os("CODEX_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            cli::home_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join(".codex")
        });
    let path = codex_home.join("models_cache.json");
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Cannot read Codex models cache ({}): {e}", path.display()))?;
    let json: Value =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid Codex models cache: {e}"))?;
    let arr = json
        .get("models")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Codex models cache missing models array.".to_string())?;

    let mut out = Vec::new();
    for item in arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        if obj.get("visibility").and_then(|v| v.as_str()) != Some("list") {
            continue;
        }
        let Some(slug) = obj.get("slug").and_then(|v| v.as_str()) else {
            continue;
        };
        let label = obj
            .get("display_name")
            .and_then(|v| v.as_str())
            .unwrap_or(slug)
            .to_string();
        let efforts = obj
            .get("supported_reasoning_levels")
            .and_then(|v| v.as_array())
            .map(|levels| {
                levels
                    .iter()
                    .filter_map(|lvl| lvl.get("effort").and_then(|v| v.as_str()).map(String::from))
                    .collect()
            })
            .unwrap_or_default();
        out.push(ModelInfo {
            id: slug.to_string(),
            label,
            efforts,
        });
    }
    Ok(out)
}

fn variant_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"-(low|medium|high|xhigh|max)$").unwrap())
}

fn paren_suffix_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r" \([^)]*\)$").unwrap())
}

fn antigravity_models() -> Result<Vec<ModelInfo>, String> {
    let exe = cli::find_tool("agy").ok_or_else(|| "Cannot find agy in PATH.".to_string())?;
    let mut cmd = Command::new(exe);
    cmd.args(["--output-format", "json", "models"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    cli::apply_std_env(&mut cmd, None);
    cmd.env("AGY_CLI_DISABLE_AUTO_UPDATE", "true");

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run agy models: {e}"))?;
    if !output.status.success() {
        return Err("Cannot list Antigravity models.".to_string());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    // Find the JSON object in stdout (in case any prefix lines slip through)
    let json_slice = stdout
        .find('{')
        .map(|i| &stdout[i..])
        .unwrap_or(stdout.as_ref());
    let val: Value = serde_json::from_str(json_slice)
        .map_err(|e| format!("Invalid agy models JSON: {e}"))?;
    let response = val
        .get("response")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "agy models response missing text.".to_string())?;

    let mut order: Vec<String> = Vec::new();
    let mut map: HashMap<String, ModelInfo> = HashMap::new();
    let var_re = variant_regex();
    let paren_re = paren_suffix_regex();

    for line in response.lines() {
        let Some((raw_id, raw_label)) = line.split_once('\t') else {
            continue;
        };
        if let Some(m) = var_re.captures(raw_id) {
            let effort = m.get(1).unwrap().as_str().to_string();
            let base_id = raw_id[..m.get(0).unwrap().start()].to_string();
            let label = paren_re.replace(raw_label, "").into_owned();
            let entry = map.entry(base_id.clone()).or_insert_with(|| {
                order.push(base_id.clone());
                ModelInfo {
                    id: base_id,
                    label,
                    efforts: Vec::new(),
                }
            });
            if !entry.efforts.contains(&effort) {
                entry.efforts.push(effort);
            }
        } else {
            let id = raw_id.to_string();
            if !map.contains_key(&id) {
                order.push(id.clone());
            }
            map.insert(
                id.clone(),
                ModelInfo {
                    id,
                    label: raw_label.to_string(),
                    efforts: Vec::new(),
                },
            );
        }
    }

    let result = order
        .into_iter()
        .filter_map(|id| map.remove(&id))
        .map(|mut info| {
            let ordered: Vec<String> = LEVELS
                .iter()
                .filter(|lvl| info.efforts.iter().any(|e| e == **lvl))
                .map(|s| (*s).to_string())
                .collect();
            info.efforts = ordered;
            info
        })
        .collect();

    Ok(result)
}
