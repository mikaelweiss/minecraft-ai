use std::collections::HashSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub fn home_dir() -> Result<PathBuf, String> {
    std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "Could not resolve HOME directory.".to_string())
}

fn is_executable_file(path: &Path) -> bool {
    fs::metadata(path)
        .map(|m| m.is_file() && (m.permissions().mode() & 0o111 != 0))
        .unwrap_or(false)
}

fn raw_path_entries(home: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut seen = HashSet::new();

    let mut push = |p: PathBuf| {
        if !p.as_os_str().is_empty() && seen.insert(p.clone()) {
            dirs.push(p);
        }
    };

    if let Some(current) = std::env::var_os("PATH") {
        for p in std::env::split_paths(&current) {
            push(p);
        }
    }

    push(home.join(".local/bin"));
    push(home.join(".mcai/bin"));
    push(home.join(".npm-global/bin"));
    push(home.join(".bun/bin"));
    push(home.join(".cargo/bin"));
    push(PathBuf::from("/opt/homebrew/bin"));
    push(PathBuf::from("/usr/local/bin"));
    push(PathBuf::from("/run/current-system/sw/bin"));
    push(home.join(".nix-profile/bin"));
    push(PathBuf::from("/usr/bin"));
    push(PathBuf::from("/bin"));

    dirs
}

/// Resolves the installed `mcai` CLI binary from `~/.mcai/installation.json` ("command"),
/// falling back to standard install locations and PATH.
pub fn resolve_mcai_command() -> Result<PathBuf, String> {
    let home = home_dir()?;
    let install_json = home.join(".mcai").join("installation.json");
    if let Ok(raw) = fs::read_to_string(&install_json) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(cmd) = val.get("command").and_then(|v| v.as_str()) {
                let path = PathBuf::from(cmd.trim());
                if is_executable_file(&path) {
                    return Ok(path);
                }
            }
        }
    }

    for candidate in [
        home.join(".mcai/bin/mcai"),
        home.join(".local/bin/mcai"),
        home.join(".bun/bin/mcai"),
    ] {
        if is_executable_file(&candidate) {
            return Ok(candidate);
        }
    }

    for dir in raw_path_entries(&home) {
        let candidate = dir.join("mcai");
        if is_executable_file(&candidate) {
            return Ok(candidate);
        }
    }

    Err("Cannot find mcai CLI. Check ~/.mcai/installation.json or PATH.".to_string())
}

/// Builds an augmented PATH string containing the user's PATH, common tool directories,
/// and the parent directory of the installed `mcai` CLI.
pub fn augmented_path() -> String {
    let mut dirs = Vec::new();
    let mut seen = HashSet::new();
    let mut push = |p: PathBuf| {
        if !p.as_os_str().is_empty() && seen.insert(p.clone()) {
            dirs.push(p);
        }
    };

    if let Ok(mcai) = resolve_mcai_command() {
        if let Some(parent) = mcai.parent() {
            push(parent.to_path_buf());
        }
    }

    if let Ok(home) = home_dir() {
        for p in raw_path_entries(&home) {
            push(p);
        }
    } else if let Some(current) = std::env::var_os("PATH") {
        for p in std::env::split_paths(&current) {
            push(p);
        }
    }

    std::env::join_paths(dirs)
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
}

pub fn find_tool(name: &str) -> Option<PathBuf> {
    let path_str = augmented_path();
    for dir in std::env::split_paths(&path_str) {
        let candidate = dir.join(name);
        if candidate.is_absolute() && is_executable_file(&candidate) {
            return Some(candidate);
        }
    }
    None
}

pub fn apply_std_env(cmd: &mut Command, sim_dir: Option<&Path>) {
    cmd.env("PATH", augmented_path());
    cmd.env_remove("CLAUDECODE");
    if let Ok(home) = home_dir() {
        cmd.env("HOME", home);
    }
    if let Some(sim) = sim_dir {
        cmd.env("MCAI_SIM_DIR", sim);
    }
}

pub fn apply_tokio_env(cmd: &mut tokio::process::Command, sim_dir: Option<&Path>) {
    cmd.env("PATH", augmented_path());
    cmd.env_remove("CLAUDECODE");
    if let Ok(home) = home_dir() {
        cmd.env("HOME", home);
    }
    if let Some(sim) = sim_dir {
        cmd.env("MCAI_SIM_DIR", sim);
    }
}
