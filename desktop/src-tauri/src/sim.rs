use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::broadcast;

use crate::cli;
use crate::store;

pub const IDLE_TIMEOUT: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldStatus {
    pub chat_id: String,
    pub state: String, // "stopped" | "starting" | "running"
    pub port: u16,
    pub rcon_port: u16,
    pub pid: Option<u32>,
    pub tick_info: Option<String>,
    pub players: Option<String>,
    pub error: Option<String>,
}

impl WorldStatus {
    pub fn stopped(chat_id: &str, port: u16, rcon_port: u16) -> Self {
        Self {
            chat_id: chat_id.to_string(),
            state: "stopped".to_string(),
            port,
            rcon_port,
            pid: None,
            tick_info: None,
            players: None,
            error: None,
        }
    }
}

struct TrackedWorld {
    sim_dir: PathBuf,
    port: u16,
    rcon_port: u16,
    state: String,
    pid: Option<u32>,
    tick_info: Option<String>,
    players: Option<String>,
    error: Option<String>,
    turn_busy: bool,
    idle_since: Option<Instant>,
    start_tx: Option<broadcast::Sender<Result<WorldStatus, String>>>,
}

pub type WorldEmitter = Arc<dyn Fn(&WorldStatus) + Send + Sync>;

pub struct SimManager {
    worlds: Mutex<HashMap<String, TrackedWorld>>,
    emitter: WorldEmitter,
}

impl SimManager {
    pub fn new(emitter: WorldEmitter) -> Arc<Self> {
        Arc::new(Self {
            worlds: Mutex::new(HashMap::new()),
            emitter,
        })
    }

    pub fn cached_state(&self, chat_id: &str) -> String {
        let guard = self.worlds.lock().unwrap();
        guard
            .get(chat_id)
            .map(|w| w.state.clone())
            .unwrap_or_else(|| "stopped".to_string())
    }

    pub fn mark_turn_busy(&self, chat_id: &str, busy: bool) {
        let mut guard = self.worlds.lock().unwrap();
        if let Some(w) = guard.get_mut(chat_id) {
            w.turn_busy = busy;
            if busy {
                w.idle_since = None;
            } else if w.state == "running" {
                w.idle_since = Some(Instant::now());
            }
        }
    }

    fn emit(&self, status: &WorldStatus) {
        (self.emitter)(status);
    }

    pub async fn get_status(
        &self,
        chat_id: &str,
        sim_dir: &Path,
        port: u16,
        rcon_port: u16,
    ) -> WorldStatus {
        {
            let guard = self.worlds.lock().unwrap();
            if let Some(w) = guard.get(chat_id) {
                if w.state == "starting" {
                    return WorldStatus {
                        chat_id: chat_id.to_string(),
                        state: "starting".to_string(),
                        port,
                        rcon_port,
                        pid: w.pid,
                        tick_info: None,
                        players: None,
                        error: None,
                    };
                }
            }
        }

        // Fast path: if there's no state.json, avoid spawning a subprocess.
        if !sim_dir.join("state.json").is_file() {
            let status = WorldStatus::stopped(chat_id, port, rcon_port);
            self.update_entry(chat_id, sim_dir, port, rcon_port, &status);
            return status;
        }

        match run_mcai_sim_status(sim_dir).await {
            Ok(parsed) => {
                let status = WorldStatus {
                    chat_id: chat_id.to_string(),
                    state: if parsed.running {
                        "running".to_string()
                    } else {
                        "stopped".to_string()
                    },
                    port: parsed.port.unwrap_or(port),
                    rcon_port: parsed.rcon_port.unwrap_or(rcon_port),
                    pid: parsed.pid,
                    tick_info: parsed.tick_info,
                    players: parsed.players,
                    error: None,
                };
                self.update_entry(chat_id, sim_dir, port, rcon_port, &status);
                status
            }
            Err(err) => {
                let mut status = WorldStatus::stopped(chat_id, port, rcon_port);
                status.error = Some(err);
                status
            }
        }
    }

    fn update_entry(
        &self,
        chat_id: &str,
        sim_dir: &Path,
        port: u16,
        rcon_port: u16,
        status: &WorldStatus,
    ) {
        let mut guard = self.worlds.lock().unwrap();
        let entry = guard
            .entry(chat_id.to_string())
            .or_insert_with(|| TrackedWorld {
                sim_dir: sim_dir.to_path_buf(),
                port,
                rcon_port,
                state: status.state.clone(),
                pid: status.pid,
                tick_info: status.tick_info.clone(),
                players: status.players.clone(),
                error: status.error.clone(),
                turn_busy: false,
                idle_since: if status.state == "running" {
                    Some(Instant::now())
                } else {
                    None
                },
                start_tx: None,
            });
        if entry.state != "starting" {
            let became_running = entry.state != "running" && status.state == "running";
            entry.state = status.state.clone();
            entry.pid = status.pid;
            entry.tick_info = status.tick_info.clone();
            entry.players = status.players.clone();
            entry.error = status.error.clone();
            if became_running && !entry.turn_busy {
                entry.idle_since = Some(Instant::now());
            } else if status.state != "running" {
                entry.idle_since = None;
            }
        }
    }

    pub async fn start_world(
        &self,
        chat_id: &str,
        sim_dir: &Path,
        port: u16,
        rcon_port: u16,
    ) -> Result<WorldStatus, String> {
        let mut existing_rx = None;
        let tx_opt = {
            let mut guard = self.worlds.lock().unwrap();
            let entry = guard
                .entry(chat_id.to_string())
                .or_insert_with(|| TrackedWorld {
                    sim_dir: sim_dir.to_path_buf(),
                    port,
                    rcon_port,
                    state: "stopped".to_string(),
                    pid: None,
                    tick_info: None,
                    players: None,
                    error: None,
                    turn_busy: false,
                    idle_since: None,
                    start_tx: None,
                });

            if let Some(ref tx) = entry.start_tx {
                existing_rx = Some(tx.subscribe());
                None
            } else {
                let (tx, _rx) = broadcast::channel(4);
                entry.state = "starting".to_string();
                entry.error = None;
                entry.start_tx = Some(tx.clone());
                Some(tx)
            }
        };

        if let Some(mut rx) = existing_rx {
            return match rx.recv().await {
                Ok(res) => res,
                Err(_) => Ok(self.get_status(chat_id, sim_dir, port, rcon_port).await),
            };
        }

        let tx = tx_opt.unwrap();

        // Check if already running on disk before emitting starting.
        if sim_dir.join("state.json").is_file() {
            if let Ok(parsed) = run_mcai_sim_status(sim_dir).await {
                if parsed.running {
                    let status = WorldStatus {
                        chat_id: chat_id.to_string(),
                        state: "running".to_string(),
                        port: parsed.port.unwrap_or(port),
                        rcon_port: parsed.rcon_port.unwrap_or(rcon_port),
                        pid: parsed.pid,
                        tick_info: parsed.tick_info,
                        players: parsed.players,
                        error: None,
                    };
                    self.finish_start(chat_id, Ok(&status));
                    let _ = tx.send(Ok(status.clone()));
                    self.emit(&status);
                    return Ok(status);
                }
            }
        }

        let starting_status = WorldStatus {
            chat_id: chat_id.to_string(),
            state: "starting".to_string(),
            port,
            rcon_port,
            pid: None,
            tick_info: None,
            players: None,
            error: None,
        };
        self.emit(&starting_status);

        let result = run_mcai_sim_start(sim_dir, port, rcon_port).await;
        match result {
            Ok(()) => {
                let parsed = run_mcai_sim_status(sim_dir).await.ok();
                let status = WorldStatus {
                    chat_id: chat_id.to_string(),
                    state: "running".to_string(),
                    port: parsed.as_ref().and_then(|p| p.port).unwrap_or(port),
                    rcon_port: parsed
                        .as_ref()
                        .and_then(|p| p.rcon_port)
                        .unwrap_or(rcon_port),
                    pid: parsed.as_ref().and_then(|p| p.pid),
                    tick_info: parsed.as_ref().and_then(|p| p.tick_info.clone()),
                    players: parsed.as_ref().and_then(|p| p.players.clone()),
                    error: None,
                };
                self.finish_start(chat_id, Ok(&status));
                let _ = tx.send(Ok(status.clone()));
                self.emit(&status);
                Ok(status)
            }
            Err(err) => {
                let mut stopped = WorldStatus::stopped(chat_id, port, rcon_port);
                stopped.error = Some(err.clone());
                self.finish_start(chat_id, Err(&err));
                let _ = tx.send(Err(err.clone()));
                self.emit(&stopped);
                Err(err)
            }
        }
    }

    fn finish_start(&self, chat_id: &str, outcome: Result<&WorldStatus, &str>) {
        let mut guard = self.worlds.lock().unwrap();
        if let Some(w) = guard.get_mut(chat_id) {
            w.start_tx = None;
            match outcome {
                Ok(st) => {
                    w.state = "running".to_string();
                    w.pid = st.pid;
                    w.tick_info = st.tick_info.clone();
                    w.players = st.players.clone();
                    w.error = None;
                    if !w.turn_busy {
                        w.idle_since = Some(Instant::now());
                    }
                }
                Err(err) => {
                    w.state = "stopped".to_string();
                    w.pid = None;
                    w.tick_info = None;
                    w.players = None;
                    w.error = Some(err.to_string());
                    w.idle_since = None;
                }
            }
        }
    }

    pub async fn stop_world(
        &self,
        chat_id: &str,
        sim_dir: &Path,
        port: u16,
        rcon_port: u16,
    ) -> Result<WorldStatus, String> {
        run_mcai_sim_stop(sim_dir).await?;
        let status = WorldStatus::stopped(chat_id, port, rcon_port);
        {
            let mut guard = self.worlds.lock().unwrap();
            if let Some(w) = guard.get_mut(chat_id) {
                w.state = "stopped".to_string();
                w.pid = None;
                w.tick_info = None;
                w.players = None;
                w.error = None;
                w.idle_since = None;
                w.start_tx = None;
            }
        }
        self.emit(&status);
        Ok(status)
    }

    /// Checks all tracked running worlds and stops any that have been idle >= IDLE_TIMEOUT.
    pub async fn reap_idle_worlds(&self) {
        let due: Vec<(String, PathBuf, u16, u16)> = {
            let guard = self.worlds.lock().unwrap();
            let now = Instant::now();
            guard
                .iter()
                .filter_map(|(id, w)| {
                    if w.state == "running" && !w.turn_busy {
                        if let Some(since) = w.idle_since {
                            if now.duration_since(since) >= IDLE_TIMEOUT {
                                return Some((id.clone(), w.sim_dir.clone(), w.port, w.rcon_port));
                            }
                        }
                    }
                    None
                })
                .collect()
        };

        for (id, sim_dir, port, rcon_port) in due {
            let _ = self.stop_world(&id, &sim_dir, port, rcon_port).await;
        }
    }

    /// Synchronously stops all running lab servers (called on app quit).
    pub fn stop_all_sync(&self, lab_root: &Path) {
        let mut dirs: Vec<PathBuf> = {
            let mut guard = self.worlds.lock().unwrap();
            let list = guard
                .values()
                .filter(|w| w.state == "running" || w.state == "starting")
                .map(|w| w.sim_dir.clone())
                .collect();
            for w in guard.values_mut() {
                w.state = "stopped".to_string();
                w.idle_since = None;
                w.start_tx = None;
            }
            list
        };

        // Also scan lab_root for any conversation with a live sim/state.json
        for meta in store::list_chat_metas(lab_root) {
            if let Ok(sim_dir) = store::sim_dir(lab_root, &meta.id) {
                if sim_dir.join("state.json").is_file() && !dirs.contains(&sim_dir) {
                    dirs.push(sim_dir);
                }
            }
        }

        let Ok(mcai) = cli::resolve_mcai_command() else {
            return;
        };

        for sim_dir in dirs {
            let mut cmd = std::process::Command::new(&mcai);
            cmd.args(["sim", "stop"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            cli::apply_std_env(&mut cmd, Some(&sim_dir));
            let _ = cmd.status();
        }
    }
}

#[derive(Debug, Clone)]
pub struct ParsedSimStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub port: Option<u16>,
    pub rcon_port: Option<u16>,
    pub players: Option<String>,
    pub tick_info: Option<String>,
    #[allow(dead_code)]
    pub raw_output: String,
}

fn header_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"Server:\s*RUNNING\s*\(pid\s+(\d+),\s*localhost:(\d+),\s*RCON\s+(\d+)\)")
            .unwrap()
    })
}

pub fn parse_sim_status_output(raw: &str) -> ParsedSimStatus {
    let trimmed = raw.trim();
    if trimmed.contains("Server: STOPPED") || !trimmed.contains("Server: RUNNING") {
        return ParsedSimStatus {
            running: false,
            pid: None,
            port: None,
            rcon_port: None,
            players: None,
            tick_info: None,
            raw_output: trimmed.to_string(),
        };
    }

    let mut pid = None;
    let mut port = None;
    let mut rcon_port = None;
    if let Some(caps) = header_regex().captures(trimmed) {
        pid = caps.get(1).and_then(|m| m.as_str().parse().ok());
        port = caps.get(2).and_then(|m| m.as_str().parse().ok());
        rcon_port = caps.get(3).and_then(|m| m.as_str().parse().ok());
    }

    let mut players = None;
    let mut tick_lines = Vec::new();
    for line in trimmed.lines().skip(1) {
        let l = line.trim();
        if l.is_empty() {
            continue;
        }
        if l.contains("players online") && players.is_none() {
            players = Some(l.to_string());
        } else {
            tick_lines.push(l.to_string());
        }
    }

    let tick_info = if tick_lines.is_empty() {
        None
    } else {
        let joined = tick_lines
            .join(" · ")
            .replace("normallyTarget tick rate:", "normally · Target tick rate:")
            .replace(")Percentiles:", ") · Percentiles:");
        Some(joined)
    };

    ParsedSimStatus {
        running: true,
        pid,
        port,
        rcon_port,
        players,
        tick_info,
        raw_output: trimmed.to_string(),
    }
}

pub async fn run_mcai_sim_start(sim_dir: &Path, port: u16, rcon_port: u16) -> Result<(), String> {
    fs::create_dir_all(sim_dir)
        .map_err(|e| format!("Failed to create sim dir {}: {e}", sim_dir.display()))?;
    let mcai = cli::resolve_mcai_command()?;
    let mut cmd = tokio::process::Command::new(mcai);
    cmd.args([
        "sim",
        "start",
        "--carpet",
        "--port",
        &port.to_string(),
        "--rcon-port",
        &rcon_port.to_string(),
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    cli::apply_tokio_env(&mut cmd, Some(sim_dir));

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn mcai sim start: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if detail.is_empty() {
            format!("mcai sim start exited with {}", output.status)
        } else {
            detail
        });
    }
    Ok(())
}

pub async fn run_mcai_sim_status(sim_dir: &Path) -> Result<ParsedSimStatus, String> {
    let mcai = cli::resolve_mcai_command()?;
    let mut cmd = tokio::process::Command::new(mcai);
    cmd.args(["sim", "status"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cli::apply_tokio_env(&mut cmd, Some(sim_dir));

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run mcai sim status: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("mcai sim status failed ({})", output.status)
        } else {
            stderr
        });
    }
    Ok(parse_sim_status_output(&stdout))
}

pub async fn run_mcai_sim_stop(sim_dir: &Path) -> Result<(), String> {
    let mcai = cli::resolve_mcai_command()?;
    let mut cmd = tokio::process::Command::new(mcai);
    cmd.args(["sim", "stop"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cli::apply_tokio_env(&mut cmd, Some(sim_dir));

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run mcai sim stop: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("mcai sim stop failed ({})", output.status)
        } else {
            stderr
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_running_and_stopped_sim_status() {
        let running = "Server: RUNNING (pid 42310, localhost:25601, RCON 25602)\n  There are 0 of a max of 20 players online:\n  The game is running normally\n  Target tick rate: 20.0 per second.";
        let p = parse_sim_status_output(running);
        assert!(p.running);
        assert_eq!(p.pid, Some(42310));
        assert_eq!(p.port, Some(25601));
        assert_eq!(p.rcon_port, Some(25602));
        assert_eq!(
            p.players.as_deref(),
            Some("There are 0 of a max of 20 players online:")
        );
        assert_eq!(
            p.tick_info.as_deref(),
            Some("The game is running normally · Target tick rate: 20.0 per second.")
        );

        let stopped = parse_sim_status_output("Server: STOPPED\n");
        assert!(!stopped.running);
        assert_eq!(stopped.pid, None);
    }
}
