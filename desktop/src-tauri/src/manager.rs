use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use crate::agent::{AgentEvent, LiveSession, LiveSessionConfig};
use crate::models::{self, ModelInfo};
use crate::prompt;
use crate::sim::{SimManager, WorldStatus};
use crate::store::{
    self, BuildManifest, ChatMeta, ChatSummary, LabSettings, Message, MessageItem, ModelChoice,
    RenderFile, TodoItem, ToolId,
};

pub type EventSink = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveTurnSnapshot {
    pub chat_id: String,
    pub busy: bool,
    pub stopping: bool,
    pub status: String,
    pub activity: String,
    pub items: Vec<MessageItem>,
    pub todos: Vec<TodoItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabState {
    pub chats: Vec<ChatSummary>,
    pub installed_tools: Vec<ToolId>,
    pub settings: LabSettings,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDetail {
    pub summary: ChatSummary,
    pub workspace_path: String,
    pub sim_path: String,
    pub messages: Vec<Message>,
    pub live_turn: Option<LiveTurnSnapshot>,
    pub world: WorldStatus,
    pub manifest: Option<BuildManifest>,
    pub render_files: Vec<RenderFile>,
    pub trials: Vec<String>,
    pub schematics: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RendersSnapshot {
    pub chat_id: String,
    pub render_files: Vec<RenderFile>,
    pub manifest: Option<BuildManifest>,
    pub trials: Vec<String>,
    pub schematics: Vec<String>,
}

struct ChatRuntime {
    busy: bool,
    stopping: bool,
    starting_world: bool,
    cancelled_during_world_start: bool,
    status: String,
    activity: String,
    items: Vec<MessageItem>,
    todos: Vec<TodoItem>,
    live: Option<Arc<LiveSession>>,
    live_tool: Option<ToolId>,
    live_choice: Option<ModelChoice>,
    live_resumed: bool,
    live_completed_turn: bool,
}

impl Default for ChatRuntime {
    fn default() -> Self {
        Self {
            busy: false,
            stopping: false,
            starting_world: false,
            cancelled_during_world_start: false,
            status: String::new(),
            activity: String::new(),
            items: Vec::new(),
            todos: Vec::new(),
            live: None,
            live_tool: None,
            live_choice: None,
            live_resumed: false,
            live_completed_turn: false,
        }
    }
}

#[derive(PartialEq, Eq)]
struct OutDirFingerprint {
    chat_id: String,
    renders: Vec<RenderFile>,
    manifest_mtime: u64,
    trials: Vec<String>,
    schematics: Vec<String>,
}

pub struct AppManager {
    pub sim: Arc<SimManager>,
    emit_sink: EventSink,
    runtimes: Mutex<HashMap<String, Arc<Mutex<ChatRuntime>>>>,
    selected_chat: Mutex<Option<String>>,
    lab_root_override: Option<PathBuf>,
}

impl AppManager {
    pub fn new(emit_sink: EventSink) -> Arc<Self> {
        Self::with_lab_root(emit_sink, None)
    }

    pub fn with_lab_root(emit_sink: EventSink, lab_root_override: Option<PathBuf>) -> Arc<Self> {
        let world_sink = Arc::clone(&emit_sink);
        let sim = SimManager::new(Arc::new(move |status: &WorldStatus| {
            if let Ok(val) = serde_json::to_value(status) {
                (world_sink)("lab:world-status", val);
            }
        }));
        Arc::new(Self {
            sim,
            emit_sink,
            runtimes: Mutex::new(HashMap::new()),
            selected_chat: Mutex::new(None),
            lab_root_override,
        })
    }

    pub fn lab_root(&self) -> Result<PathBuf, String> {
        if let Some(ref custom) = self.lab_root_override {
            return Ok(custom.clone());
        }
        store::lab_root()
    }

    fn emit<T: Serialize>(&self, event: &str, payload: &T) {
        if let Ok(val) = serde_json::to_value(payload) {
            (self.emit_sink)(event, val);
        }
    }

    fn runtime_for(&self, chat_id: &str) -> Arc<Mutex<ChatRuntime>> {
        let mut map = self.runtimes.lock().unwrap();
        Arc::clone(
            map.entry(chat_id.to_string())
                .or_insert_with(|| Arc::new(Mutex::new(ChatRuntime::default()))),
        )
    }

    fn is_busy(&self, chat_id: &str) -> bool {
        let map = self.runtimes.lock().unwrap();
        map.get(chat_id)
            .map(|rt| rt.lock().unwrap().busy)
            .unwrap_or(false)
    }

    fn build_summary(&self, root: &PathBuf, meta: &ChatMeta) -> ChatSummary {
        let workspace = store::workspace_dir(root, &meta.id).unwrap_or_default();
        let message_count = store::read_messages(root, &meta.id)
            .map(|m| m.len())
            .unwrap_or(0);
        let has_build = store::has_build_output(&workspace);
        let busy = self.is_busy(&meta.id);
        let world_state = self.sim.cached_state(&meta.id);
        ChatSummary {
            id: meta.id.clone(),
            title: meta.title.clone(),
            named: meta.named,
            tool: meta.tool,
            model: meta.model.clone(),
            effort: meta.effort.clone(),
            archived: meta.archived,
            created_at: meta.created_at,
            activity_at: meta.activity_at,
            port: meta.port,
            rcon_port: meta.rcon_port,
            message_count,
            has_build,
            busy,
            world_state,
        }
    }

    fn emit_chat_updated(&self, root: &PathBuf, meta: &ChatMeta) {
        let summary = self.build_summary(root, meta);
        self.emit("lab:chat-updated", &summary);
    }

    fn live_snapshot_from(chat_id: &str, rt: &ChatRuntime) -> LiveTurnSnapshot {
        LiveTurnSnapshot {
            chat_id: chat_id.to_string(),
            busy: rt.busy,
            stopping: rt.stopping,
            status: rt.status.clone(),
            activity: rt.activity.clone(),
            items: rt.items.clone(),
            todos: if rt.busy {
                rt.todos.clone()
            } else {
                Vec::new()
            },
        }
    }

    fn emit_turn_state(&self, chat_id: &str, rt: &ChatRuntime) {
        let snap = Self::live_snapshot_from(chat_id, rt);
        self.emit("lab:turn-state", &snap);
    }

    fn emit_renders_for(&self, root: &PathBuf, chat_id: &str) {
        let Ok(workspace) = store::workspace_dir(root, chat_id) else {
            return;
        };
        let (trials, schematics) = store::list_workspace_artifacts(&workspace);
        let snap = RendersSnapshot {
            chat_id: chat_id.to_string(),
            render_files: store::list_render_files(&workspace),
            manifest: store::load_build_manifest(&workspace),
            trials,
            schematics,
        };
        self.emit("lab:renders-updated", &snap);
    }

    pub fn get_lab_state(&self) -> Result<LabState, String> {
        let root = self.lab_root()?;
        fs::create_dir_all(&root).map_err(|e| format!("Failed to create lab dir: {e}"))?;
        let installed = models::installed_tools();
        let mut settings = store::load_settings(&root);
        if !installed.is_empty() && !installed.contains(&settings.default_tool) {
            settings.default_tool = installed[0];
        }
        let metas = store::list_chat_metas(&root);
        let chats = metas.iter().map(|m| self.build_summary(&root, m)).collect();
        Ok(LabState {
            chats,
            installed_tools: installed,
            settings,
        })
    }

    pub async fn create_chat(
        &self,
        tool: Option<ToolId>,
        model: Option<String>,
        effort: Option<String>,
    ) -> Result<ChatDetail, String> {
        let root = self.lab_root()?;
        let installed = models::installed_tools();
        let settings = store::load_settings(&root);
        let chosen_tool = tool.unwrap_or_else(|| {
            if installed.contains(&settings.default_tool) {
                settings.default_tool
            } else {
                installed.first().copied().unwrap_or(ToolId::Antigravity)
            }
        });
        let saved_choice = settings.choice(chosen_tool);
        let chosen_model = model.unwrap_or(saved_choice.model);
        let chosen_effort = effort.unwrap_or(saved_choice.effort);

        let meta = store::create_conversation(&root, chosen_tool, chosen_model, chosen_effort)?;
        self.emit_chat_updated(&root, &meta);
        self.load_chat(&meta.id).await
    }

    pub async fn load_chat(&self, id: &str) -> Result<ChatDetail, String> {
        let root = self.lab_root()?;
        let meta = store::read_chat_meta(&root, id)?;
        let messages = store::read_messages(&root, id)?;
        let workspace = store::workspace_dir(&root, id)?;
        let sim_dir = store::sim_dir(&root, id)?;

        // Record selected chat for render watching & status polling.
        // Selecting a chat NEVER modifies activityAt.
        *self.selected_chat.lock().unwrap() = Some(id.to_string());

        let world = self
            .sim
            .get_status(id, &sim_dir, meta.port, meta.rcon_port)
            .await;

        let live_turn = {
            let rt_arc = self.runtime_for(id);
            let rt = rt_arc.lock().unwrap();
            if rt.busy || !rt.items.is_empty() {
                Some(Self::live_snapshot_from(id, &rt))
            } else {
                None
            }
        };

        let (trials, schematics) = store::list_workspace_artifacts(&workspace);
        let summary = self.build_summary(&root, &meta);

        Ok(ChatDetail {
            summary,
            workspace_path: store::display_path(&workspace),
            sim_path: store::display_path(&sim_dir),
            messages,
            live_turn,
            world,
            manifest: store::load_build_manifest(&workspace),
            render_files: store::list_render_files(&workspace),
            trials,
            schematics,
        })
    }

    pub fn rename_chat(&self, id: &str, title: String) -> Result<ChatSummary, String> {
        let clean = title.split_whitespace().collect::<Vec<_>>().join(" ");
        if clean.is_empty() {
            return Err("Chat title cannot be empty.".to_string());
        }
        let root = self.lab_root()?;
        let mut meta = store::read_chat_meta(&root, id)?;
        meta.title = clean;
        meta.named = true;
        store::write_chat_meta(&root, &meta)?;
        let summary = self.build_summary(&root, &meta);
        self.emit("lab:chat-updated", &summary);
        Ok(summary)
    }

    pub fn set_archived(&self, id: &str, archived: bool) -> Result<ChatSummary, String> {
        if self.is_busy(id) {
            return Err("Cannot archive a chat while a turn is running.".to_string());
        }
        let root = self.lab_root()?;
        let mut meta = store::read_chat_meta(&root, id)?;
        let was_archived = meta.archived;
        meta.archived = archived;
        // activityAt moves forward when a chat is unarchived.
        if was_archived && !archived {
            meta.activity_at = store::now_ms();
        }
        store::write_chat_meta(&root, &meta)?;
        if archived {
            self.close_live_session(id);
        }
        let summary = self.build_summary(&root, &meta);
        self.emit("lab:chat-updated", &summary);
        Ok(summary)
    }

    pub fn set_chat_config(
        &self,
        id: &str,
        tool: Option<ToolId>,
        model: Option<String>,
        effort: Option<String>,
    ) -> Result<ChatSummary, String> {
        if self.is_busy(id) {
            return Err("Cannot change tool or model while a turn is running.".to_string());
        }
        let root = self.lab_root()?;
        let mut meta = store::read_chat_meta(&root, id)?;
        let messages = store::read_messages(&root, id)?;

        let mut changed_session = false;
        if let Some(new_tool) = tool {
            if new_tool != meta.tool {
                if !messages.is_empty() {
                    return Err(
                        "Start a new chat to switch tools after sending a message.".to_string()
                    );
                }
                meta.tool = new_tool;
                meta.session_id = None;
                changed_session = true;
            }
        }
        if let Some(m) = model {
            if m != meta.model {
                meta.model = m;
                changed_session = true;
            }
        }
        if let Some(e) = effort {
            if e != meta.effort {
                meta.effort = e;
                changed_session = true;
            }
        }

        store::write_chat_meta(&root, &meta)?;

        // Persist as global lab defaults for new chats
        let mut settings = store::load_settings(&root);
        settings.default_tool = meta.tool;
        settings.choices.insert(
            meta.tool,
            ModelChoice {
                model: meta.model.clone(),
                effort: meta.effort.clone(),
            },
        );
        let _ = store::save_settings(&root, &settings);

        if changed_session {
            self.close_live_session(id);
        }

        let summary = self.build_summary(&root, &meta);
        self.emit("lab:chat-updated", &summary);
        Ok(summary)
    }

    pub fn list_models(&self, tool: ToolId) -> Result<Vec<ModelInfo>, String> {
        models::list_models(tool)
    }

    pub fn read_render_image(&self, id: &str, filename: &str) -> Result<String, String> {
        let root = self.lab_root()?;
        store::read_render_data_url(&root, id, filename)
    }

    pub async fn get_world_status(&self, id: &str) -> Result<WorldStatus, String> {
        let root = self.lab_root()?;
        let meta = store::read_chat_meta(&root, id)?;
        let sim_dir = store::sim_dir(&root, id)?;
        let status = self
            .sim
            .get_status(id, &sim_dir, meta.port, meta.rcon_port)
            .await;
        self.emit("lab:world-status", &status);
        Ok(status)
    }

    pub async fn start_world(&self, id: &str) -> Result<WorldStatus, String> {
        let root = self.lab_root()?;
        let meta = store::read_chat_meta(&root, id)?;
        let sim_dir = store::sim_dir(&root, id)?;
        let status = self
            .sim
            .start_world(id, &sim_dir, meta.port, meta.rcon_port)
            .await?;
        self.emit_chat_updated(&root, &meta);
        Ok(status)
    }

    pub async fn stop_world(&self, id: &str) -> Result<WorldStatus, String> {
        let root = self.lab_root()?;
        let meta = store::read_chat_meta(&root, id)?;
        let sim_dir = store::sim_dir(&root, id)?;
        let status = self
            .sim
            .stop_world(id, &sim_dir, meta.port, meta.rcon_port)
            .await?;
        self.emit_chat_updated(&root, &meta);
        Ok(status)
    }

    pub fn send_message(self: &Arc<Self>, id: &str, text: String) -> Result<(), String> {
        let trimmed = text.trim().to_string();
        if trimmed.is_empty() {
            return Err("Message cannot be empty.".to_string());
        }
        let root = self.lab_root()?;
        let mut meta = store::read_chat_meta(&root, id)?;
        if meta.archived {
            return Err("Unarchive this chat before sending a message.".to_string());
        }

        let mut messages = store::read_messages(&root, id)?;
        let rt_arc = self.runtime_for(id);

        // Check if we can steer an already-running turn
        let steering_live = {
            let mut rt = rt_arc.lock().unwrap();
            if rt.busy {
                if rt.stopping || rt.starting_world {
                    return Err("Wait for the current action to finish.".to_string());
                }
                if let Some(live) = rt.live.as_ref().filter(|s| s.alive()).cloned() {
                    // Flush completed items before adding the new user steer message
                    let mut flushed = Vec::new();
                    let mut remaining = Vec::new();
                    for item in rt.items.drain(..) {
                        if item.is_tool() && item.state.as_deref() == Some("running") {
                            remaining.push(item);
                        } else {
                            flushed.push(item);
                        }
                    }
                    rt.items = remaining;
                    let flushed_text = join_text_items(&flushed);
                    if !flushed_text.is_empty() || has_tools(&flushed) {
                        messages.push(Message {
                            author: meta.tool.label().to_string(),
                            text: flushed_text,
                            items: if has_tools(&flushed) {
                                Some(flushed)
                            } else {
                                None
                            },
                        });
                    }
                    rt.status = format!("Steering {}…", meta.tool.label());
                    Some(live)
                } else {
                    None
                }
            } else {
                None
            }
        };

        messages.push(Message {
            author: "You".to_string(),
            text: trimmed.clone(),
            items: None,
        });
        store::write_messages(&root, id, &messages)?;

        if !meta.named && messages.len() == 1 && meta.title == "New Chat" {
            meta.title = store::derive_title_from_text(&trimmed);
        }
        // activityAt moves forward when the person sends a message.
        meta.activity_at = store::now_ms();
        store::write_chat_meta(&root, &meta)?;

        // Also persist tool choice as default
        let mut settings = store::load_settings(&root);
        settings.default_tool = meta.tool;
        settings.choices.insert(
            meta.tool,
            ModelChoice {
                model: meta.model.clone(),
                effort: meta.effort.clone(),
            },
        );
        let _ = store::save_settings(&root, &settings);

        self.emit(
            "lab:messages-updated",
            &json!({ "chatId": id, "messages": messages }),
        );
        self.emit_chat_updated(&root, &meta);

        if let Some(live) = steering_live {
            let rt = rt_arc.lock().unwrap();
            self.emit_turn_state(id, &rt);
            drop(rt);
            live.send(trimmed);
            return Ok(());
        }

        // Start a fresh turn
        {
            let mut rt = rt_arc.lock().unwrap();
            rt.busy = true;
            rt.stopping = false;
            rt.cancelled_during_world_start = false;
            rt.items.clear();
            rt.todos.clear();
            rt.activity.clear();
            rt.status = format!("{} is working…", meta.tool.label());
            self.emit_turn_state(id, &rt);
        }
        self.sim.mark_turn_busy(id, true);
        self.emit_chat_updated(&root, &meta);

        let manager = Arc::clone(self);
        let chat_id = id.to_string();
        let prompt_text = trimmed;
        let is_first_user_msg = messages.len() == 1;
        tokio::spawn(async move {
            manager
                .run_turn(chat_id, prompt_text, is_first_user_msg)
                .await;
        });

        Ok(())
    }

    async fn run_turn(
        self: Arc<Self>,
        chat_id: String,
        prompt_text: String,
        is_first_user_msg: bool,
    ) {
        let Ok(root) = self.lab_root() else {
            return;
        };
        let Ok(meta) = store::read_chat_meta(&root, &chat_id) else {
            return;
        };
        let Ok(workspace) = store::workspace_dir(&root, &chat_id) else {
            return;
        };
        let Ok(sim_dir) = store::sim_dir(&root, &chat_id) else {
            return;
        };

        let rt_arc = self.runtime_for(&chat_id);

        // Ensure the conversation's test world is started on first turn (or after idle stop).
        let needs_start = {
            let status = self
                .sim
                .get_status(&chat_id, &sim_dir, meta.port, meta.rcon_port)
                .await;
            status.state != "running"
        };

        if needs_start {
            {
                let mut rt = rt_arc.lock().unwrap();
                rt.starting_world = true;
                rt.status = "Starting test world…".to_string();
                rt.activity = "Starting test world…".to_string();
                self.emit_turn_state(&chat_id, &rt);
            }

            let start_res = self
                .sim
                .start_world(&chat_id, &sim_dir, meta.port, meta.rcon_port)
                .await;

            let cancelled = {
                let mut rt = rt_arc.lock().unwrap();
                rt.starting_world = false;
                rt.cancelled_during_world_start
            };

            if cancelled {
                self.finish_turn_cancelled_before_agent(&chat_id);
                return;
            }

            if let Err(err) = start_res {
                self.finish_turn_with_error(
                    &chat_id,
                    format!("Failed to start test world: {err}"),
                    false,
                );
                return;
            }

            if let Ok(fresh_meta) = store::read_chat_meta(&root, &chat_id) {
                self.emit_chat_updated(&root, &fresh_meta);
            }
        }

        // Prepare live agent session (reuse if alive and matching tool/model/effort).
        let choice = ModelChoice {
            model: meta.model.clone(),
            effort: meta.effort.clone(),
        };

        let live = {
            let mut rt = rt_arc.lock().unwrap();
            let reuse = rt.live.as_ref().is_some_and(|s| {
                s.alive()
                    && rt.live_tool == Some(meta.tool)
                    && rt.live_choice.as_ref() == Some(&choice)
            });

            if reuse {
                rt.status = format!("{} is working…", meta.tool.label());
                rt.activity.clear();
                self.emit_turn_state(&chat_id, &rt);
                Arc::clone(rt.live.as_ref().unwrap())
            } else {
                if let Some(old) = rt.live.take() {
                    old.close();
                }

                let resume_id = meta
                    .session_id
                    .clone()
                    .filter(|s| !s.trim().is_empty());
                let is_resume = resume_id.is_some();
                let sys_prompt = prompt::build_system_prompt(&workspace, &sim_dir);
                let title_hint = if !meta.named && !is_resume && is_first_user_msg {
                    Some(prompt_text.clone())
                } else {
                    None
                };

                let config = LiveSessionConfig {
                    workspace: workspace.clone(),
                    sim_dir: sim_dir.clone(),
                    model: meta.model.clone(),
                    effort: meta.effort.clone(),
                    system_prompt: sys_prompt,
                    resume_session_id: resume_id,
                    title_hint,
                };

                let me = Arc::clone(&self);
                let cid = chat_id.clone();
                let tool = meta.tool;
                let callback = Arc::new(move |ev: AgentEvent| {
                    me.handle_agent_event(&cid, tool, ev);
                });

                let session = Arc::new(LiveSession::spawn(meta.tool, config, callback));
                rt.live = Some(Arc::clone(&session));
                rt.live_tool = Some(meta.tool);
                rt.live_choice = Some(choice);
                rt.live_resumed = is_resume;
                rt.live_completed_turn = false;
                rt.status = format!("{} is working…", meta.tool.label());
                rt.activity.clear();
                self.emit_turn_state(&chat_id, &rt);
                session
            }
        };

        live.send(prompt_text);
    }

    pub fn stop_turn(&self, id: &str) -> Result<(), String> {
        let rt_arc = self.runtime_for(id);
        let (force_stop, interrupt_target, cancelled_world_start) = {
            let mut rt = rt_arc.lock().unwrap();
            if !rt.busy {
                return Ok(());
            }
            if rt.starting_world {
                rt.stopping = true;
                rt.cancelled_during_world_start = true;
                rt.status = "Stopping…".to_string();
                rt.activity = "Stopping…".to_string();
                self.emit_turn_state(id, &rt);
                (false, None, true)
            } else if rt.stopping {
                (true, rt.live.take(), false)
            } else {
                rt.stopping = true;
                rt.status = "Stopping…".to_string();
                rt.activity = "Stopping…".to_string();
                self.emit_turn_state(id, &rt);
                (false, rt.live.as_ref().map(Arc::clone), false)
            }
        };

        if cancelled_world_start {
            return Ok(());
        }

        if force_stop {
            if let Some(live) = interrupt_target {
                live.close();
            }
            self.finish_turn_force_stopped(id);
        } else if let Some(live) = interrupt_target {
            live.interrupt();
        }
        Ok(())
    }

    fn finish_turn_cancelled_before_agent(&self, chat_id: &str) {
        let rt_arc = self.runtime_for(chat_id);
        {
            let mut rt = rt_arc.lock().unwrap();
            rt.busy = false;
            rt.stopping = false;
            rt.starting_world = false;
            rt.cancelled_during_world_start = false;
            rt.status = "Stopped".to_string();
            rt.activity.clear();
            rt.items.clear();
            rt.todos.clear();
            self.emit_turn_state(chat_id, &rt);
        }
        self.sim.mark_turn_busy(chat_id, false);
        if let Ok(root) = self.lab_root() {
            if let Ok(mut meta) = store::read_chat_meta(&root, chat_id) {
                meta.activity_at = store::now_ms();
                let _ = store::write_chat_meta(&root, &meta);
                self.emit_chat_updated(&root, &meta);
            }
        }
    }

    fn finish_turn_force_stopped(&self, chat_id: &str) {
        let Ok(root) = self.lab_root() else {
            return;
        };
        let Ok(mut meta) = store::read_chat_meta(&root, chat_id) else {
            return;
        };
        let rt_arc = self.runtime_for(chat_id);
        let saved_items = {
            let mut rt = rt_arc.lock().unwrap();
            rt.busy = false;
            rt.stopping = false;
            rt.live = None;
            rt.live_tool = None;
            rt.live_choice = None;
            rt.status = "Stopped".to_string();
            rt.activity.clear();
            rt.todos.clear();
            let items = finalize_items(std::mem::take(&mut rt.items), "failed");
            self.emit_turn_state(chat_id, &rt);
            items
        };

        self.sim.mark_turn_busy(chat_id, false);
        let text = join_text_items(&saved_items);
        if !text.is_empty() || has_tools(&saved_items) {
            if let Ok(mut messages) = store::read_messages(&root, chat_id) {
                messages.push(Message {
                    author: meta.tool.label().to_string(),
                    text,
                    items: if has_tools(&saved_items) {
                        Some(saved_items)
                    } else {
                        None
                    },
                });
                let _ = store::write_messages(&root, chat_id, &messages);
                self.emit(
                    "lab:messages-updated",
                    &json!({ "chatId": chat_id, "messages": messages }),
                );
            }
        }
        meta.activity_at = store::now_ms();
        let _ = store::write_chat_meta(&root, &meta);
        self.emit_chat_updated(&root, &meta);
        self.emit_renders_for(&root, chat_id);
    }

    fn finish_turn_with_error(&self, chat_id: &str, error_msg: String, drop_resume: bool) {
        let Ok(root) = self.lab_root() else {
            return;
        };
        let Ok(mut meta) = store::read_chat_meta(&root, chat_id) else {
            return;
        };
        let rt_arc = self.runtime_for(chat_id);
        let err_items = {
            let mut rt = rt_arc.lock().unwrap();
            rt.busy = false;
            rt.stopping = false;
            rt.starting_world = false;
            rt.activity.clear();
            rt.todos.clear();
            rt.status = "Request failed".to_string();
            if drop_resume || rt.live.as_ref().is_some_and(|s| !s.alive()) {
                if let Some(old) = rt.live.take() {
                    old.close();
                }
                rt.live_tool = None;
                rt.live_choice = None;
            }
            let items = finalize_items(std::mem::take(&mut rt.items), "failed");
            self.emit_turn_state(chat_id, &rt);
            items
        };

        self.sim.mark_turn_busy(chat_id, false);
        if drop_resume {
            meta.session_id = None;
        }
        if let Ok(mut messages) = store::read_messages(&root, chat_id) {
            messages.push(Message {
                author: "Error".to_string(),
                text: error_msg,
                items: if has_tools(&err_items) {
                    Some(err_items)
                } else {
                    None
                },
            });
            let _ = store::write_messages(&root, chat_id, &messages);
            self.emit(
                "lab:messages-updated",
                &json!({ "chatId": chat_id, "messages": messages }),
            );
        }
        meta.activity_at = store::now_ms();
        let _ = store::write_chat_meta(&root, &meta);
        self.emit_chat_updated(&root, &meta);
        self.emit_renders_for(&root, chat_id);
    }

    fn handle_agent_event(&self, chat_id: &str, tool: ToolId, event: AgentEvent) {
        let Ok(root) = self.lab_root() else {
            return;
        };
        let rt_arc = self.runtime_for(chat_id);

        match event {
            AgentEvent::SessionId(sid) => {
                if let Ok(mut meta) = store::read_chat_meta(&root, chat_id) {
                    if meta.session_id.as_deref() != Some(sid.as_str()) {
                        meta.session_id = Some(sid);
                        let _ = store::write_chat_meta(&root, &meta);
                    }
                }
            }
            AgentEvent::TextDelta(delta) => {
                if delta.is_empty() {
                    return;
                }
                let mut rt = rt_arc.lock().unwrap();
                if let Some(last) = rt.items.last_mut() {
                    if last.item_type == "text" {
                        if let Some(ref mut t) = last.text {
                            t.push_str(&delta);
                        } else {
                            last.text = Some(delta);
                        }
                    } else {
                        rt.items.push(MessageItem::text(delta));
                    }
                } else {
                    rt.items.push(MessageItem::text(delta));
                }
                rt.activity.clear();
                if rt.busy && !rt.stopping {
                    rt.status = format!("{} is replying…", tool.label());
                }
                self.emit_turn_state(chat_id, &rt);
            }
            AgentEvent::Activity(line) => {
                let mut rt = rt_arc.lock().unwrap();
                rt.activity = line;
                self.emit_turn_state(chat_id, &rt);
            }
            AgentEvent::ToolStarted {
                id,
                kind,
                label,
                detail,
            } => {
                let mut rt = rt_arc.lock().unwrap();
                if !id.is_empty() {
                    if let Some(existing) = rt
                        .items
                        .iter_mut()
                        .rev()
                        .find(|i| i.is_tool() && i.id.as_deref() == Some(id.as_str()))
                    {
                        existing.kind = Some(kind);
                        existing.label = Some(label);
                        existing.detail = Some(detail);
                        existing.state = Some("running".to_string());
                        self.emit_turn_state(chat_id, &rt);
                        return;
                    }
                }
                rt.items.push(MessageItem::tool(
                    id,
                    kind,
                    label,
                    detail,
                    "running".to_string(),
                    None,
                    None,
                ));
                self.emit_turn_state(chat_id, &rt);
            }
            AgentEvent::ToolFinished {
                id,
                ok,
                exit_code,
                output,
            } => {
                {
                    let mut rt = rt_arc.lock().unwrap();
                    let state_str = if ok { "done" } else { "failed" }.to_string();
                    if let Some(item) = rt
                        .items
                        .iter_mut()
                        .rev()
                        .find(|i| i.is_tool() && i.id.as_deref() == Some(id.as_str()))
                    {
                        item.state = Some(state_str);
                        item.exit_code = exit_code;
                        item.output = if output.is_empty() { None } else { Some(output) };
                    }
                    self.emit_turn_state(chat_id, &rt);
                }
                self.emit_renders_for(&root, chat_id);
            }
            AgentEvent::Todos(todos) => {
                let mut rt = rt_arc.lock().unwrap();
                rt.todos = todos;
                self.emit_turn_state(chat_id, &rt);
            }
            AgentEvent::Title(title) => {
                let clean = store::derive_title_from_text(&title);
                if let Ok(mut meta) = store::read_chat_meta(&root, chat_id) {
                    if !meta.named && !clean.is_empty() && clean != meta.title {
                        meta.title = clean;
                        let _ = store::write_chat_meta(&root, &meta);
                        self.emit_chat_updated(&root, &meta);
                    }
                }
            }
            AgentEvent::TurnDone(final_text) => {
                let (was_stopping, still_busy, mut items, live_sid) = {
                    let mut rt = rt_arc.lock().unwrap();
                    let still_busy = rt.live.as_ref().is_some_and(|s| s.busy());
                    let was_stopping = rt.stopping;
                    let live_sid = rt.live.as_ref().and_then(|s| s.session_id());
                    let fallback_state = if was_stopping { "failed" } else { "done" };
                    let items = finalize_items(std::mem::take(&mut rt.items), fallback_state);
                    if !still_busy {
                        rt.busy = false;
                        rt.stopping = false;
                        rt.activity.clear();
                        rt.todos.clear();
                        rt.status = if was_stopping {
                            "Stopped".to_string()
                        } else {
                            "Ready".to_string()
                        };
                        if !was_stopping {
                            rt.live_completed_turn = true;
                        }
                    }
                    self.emit_turn_state(chat_id, &rt);
                    (was_stopping, still_busy, items, live_sid)
                };

                let mut text = join_text_items(&items);
                let final_trimmed = final_text.trim();
                if text.is_empty() && !final_trimmed.is_empty() {
                    text = final_trimmed.to_string();
                    items.push(MessageItem::text(text.clone()));
                }

                if let Ok(mut meta) = store::read_chat_meta(&root, chat_id) {
                    if let Some(sid) = live_sid {
                        meta.session_id = Some(sid);
                    }
                    if !text.is_empty() || has_tools(&items) {
                        if let Ok(mut messages) = store::read_messages(&root, chat_id) {
                            messages.push(Message {
                                author: meta.tool.label().to_string(),
                                text,
                                items: if has_tools(&items) { Some(items) } else { None },
                            });
                            let _ = store::write_messages(&root, chat_id, &messages);
                            self.emit(
                                "lab:messages-updated",
                                &json!({ "chatId": chat_id, "messages": messages }),
                            );
                        }
                    }
                    if !still_busy {
                        self.sim.mark_turn_busy(chat_id, false);
                        meta.activity_at = store::now_ms();
                    }
                    let _ = store::write_chat_meta(&root, &meta);
                    self.emit_chat_updated(&root, &meta);
                }

                let _ = was_stopping;
                self.emit_renders_for(&root, chat_id);
            }
            AgentEvent::Error(error_msg) => {
                let drop_resume = {
                    let rt = rt_arc.lock().unwrap();
                    rt.live_resumed && !rt.live_completed_turn
                };
                self.finish_turn_with_error(chat_id, error_msg, drop_resume);
            }
        }
    }

    fn close_live_session(&self, chat_id: &str) {
        let rt_arc = self.runtime_for(chat_id);
        let live = {
            let mut rt = rt_arc.lock().unwrap();
            rt.live_tool = None;
            rt.live_choice = None;
            rt.live.take()
        };
        if let Some(s) = live {
            s.close();
        }
    }

    pub fn shutdown_all(&self) {
        let sessions: Vec<Arc<LiveSession>> = {
            let map = self.runtimes.lock().unwrap();
            map.values()
                .filter_map(|rt| rt.lock().unwrap().live.take())
                .collect()
        };
        for s in sessions {
            s.close();
        }
        if let Ok(root) = self.lab_root() {
            self.sim.stop_all_sync(&root);
        }
    }

    pub fn start_background_tasks(self: &Arc<Self>) {
        // 1. Idle world reaper (checks every 30s; stops worlds idle >= 10 minutes)
        let reaper_sim = Arc::clone(&self.sim);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(30));
            loop {
                interval.tick().await;
                reaper_sim.reap_idle_worlds().await;
            }
        });

        // 2. Render & manifest watcher for the selected conversation (polls every 750ms)
        let watcher = Arc::clone(self);
        tokio::spawn(async move {
            let mut last: Option<OutDirFingerprint> = None;
            let mut interval = tokio::time::interval(Duration::from_millis(750));
            loop {
                interval.tick().await;
                let selected = watcher.selected_chat.lock().unwrap().clone();
                let Some(chat_id) = selected else {
                    last = None;
                    continue;
                };
                let Ok(root) = watcher.lab_root() else {
                    continue;
                };
                let Ok(workspace) = store::workspace_dir(&root, &chat_id) else {
                    continue;
                };
                let renders = store::list_render_files(&workspace);
                let manifest_mtime = fs::metadata(workspace.join("out").join("manifest.json"))
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                let (trials, schematics) = store::list_workspace_artifacts(&workspace);
                let fp = OutDirFingerprint {
                    chat_id: chat_id.clone(),
                    renders: renders.clone(),
                    manifest_mtime,
                    trials: trials.clone(),
                    schematics: schematics.clone(),
                };
                if last.as_ref() != Some(&fp) {
                    let same_chat = last
                        .as_ref()
                        .is_some_and(|prev| prev.chat_id == fp.chat_id);
                    last = Some(fp);
                    if same_chat {
                        let snap = RendersSnapshot {
                            chat_id: chat_id.clone(),
                            render_files: renders,
                            manifest: store::load_build_manifest(&workspace),
                            trials,
                            schematics,
                        };
                        watcher.emit("lab:renders-updated", &snap);
                    }
                }
            }
        });

        // 3. Periodic tick rate refresh for selected chat's running server (every 5s)
        let poller = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(5));
            loop {
                interval.tick().await;
                let selected = poller.selected_chat.lock().unwrap().clone();
                let Some(chat_id) = selected else {
                    continue;
                };
                let Ok(root) = poller.lab_root() else {
                    continue;
                };
                let Ok(meta) = store::read_chat_meta(&root, &chat_id) else {
                    continue;
                };
                let Ok(sim_dir) = store::sim_dir(&root, &chat_id) else {
                    continue;
                };
                if sim_dir.join("state.json").is_file() {
                    let status = poller
                        .sim
                        .get_status(&chat_id, &sim_dir, meta.port, meta.rcon_port)
                        .await;
                    poller.emit("lab:world-status", &status);
                }
            }
        });
    }
}

fn finalize_items(items: Vec<MessageItem>, running_fallback: &str) -> Vec<MessageItem> {
    let mut out = Vec::new();
    for mut item in items {
        if item.is_tool() {
            if item.state.as_deref() == Some("running") {
                item.state = Some(running_fallback.to_string());
            }
            out.push(item);
        } else if let Some(ref t) = item.text {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                out.push(MessageItem::text(trimmed.to_string()));
            }
        }
    }
    out
}

fn join_text_items(items: &[MessageItem]) -> String {
    items
        .iter()
        .filter(|i| !i.is_tool())
        .filter_map(|i| i.text.as_deref().map(str::trim))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn has_tools(items: &[MessageItem]) -> bool {
    items.iter().any(|i| i.is_tool())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use std::time::Duration;
    use uuid::Uuid;

    fn noop_sink() -> EventSink {
        Arc::new(|_, _| {})
    }

    #[tokio::test]
    async fn selecting_chat_never_reorders_and_unarchive_bumps_activity() {
        let root = std::env::temp_dir().join(format!("mcai-lab-mgr-{}", Uuid::new_v4()));
        let mgr = AppManager::with_lab_root(noop_sink(), Some(root.clone()));

        let first = mgr
            .create_chat(Some(ToolId::Antigravity), Some(String::new()), Some(String::new()))
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(15)).await;
        let second = mgr
            .create_chat(Some(ToolId::Claude), Some(String::new()), Some(String::new()))
            .await
            .unwrap();

        let state = mgr.get_lab_state().unwrap();
        assert_eq!(state.chats[0].id, second.summary.id);
        assert_eq!(state.chats[1].id, first.summary.id);
        let first_activity = first.summary.activity_at;

        // Selecting first chat must NOT change its activityAt or order
        let loaded = mgr.load_chat(&first.summary.id).await.unwrap();
        assert_eq!(loaded.summary.activity_at, first_activity);
        let after_select = mgr.get_lab_state().unwrap();
        assert_eq!(after_select.chats[0].id, second.summary.id);
        assert_eq!(after_select.chats[1].id, first.summary.id);

        // Archiving does not bump activityAt; unarchiving DOES bump activityAt
        let archived = mgr.set_archived(&first.summary.id, true).unwrap();
        assert!(archived.archived);
        assert_eq!(archived.activity_at, first_activity);

        tokio::time::sleep(Duration::from_millis(15)).await;
        let unarchived = mgr.set_archived(&first.summary.id, false).unwrap();
        assert!(!unarchived.archived);
        assert!(unarchived.activity_at > second.summary.activity_at);

        let after_unarchive = mgr.get_lab_state().unwrap();
        assert_eq!(after_unarchive.chats[0].id, first.summary.id);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn renders_list_newest_first_and_prompt_omits_game_commands() {
        let root = std::env::temp_dir().join(format!("mcai-lab-renders-{}", Uuid::new_v4()));
        let meta = store::create_conversation(&root, ToolId::Antigravity, String::new(), String::new())
            .unwrap();
        let workspace = store::workspace_dir(&root, &meta.id).unwrap();
        let sim_dir = store::sim_dir(&root, &meta.id).unwrap();
        let out_dir = workspace.join("out");
        fs::create_dir_all(&out_dir).unwrap();

        fs::write(out_dir.join("older.png"), b"old").unwrap();
        std::thread::sleep(Duration::from_millis(30));
        fs::write(out_dir.join("newer.png"), b"new").unwrap();

        let files = store::list_render_files(&workspace);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].name, "newer.png");
        assert_eq!(files[1].name, "older.png");

        let sys = prompt::build_system_prompt(&workspace, &sim_dir);
        assert!(sys.contains("MCAI_SIM_DIR"));
        assert!(sys.contains("mcai sim"));
        assert!(sys.contains("skills/minecraft-ai/SKILL.md"));
        assert!(!sys.contains("mcai game "));

        let _ = fs::remove_dir_all(&root);
    }

    struct EnvRestore {
        key: &'static str,
        prev: Option<std::ffi::OsString>,
    }

    impl EnvRestore {
        fn set(key: &'static str, val: impl AsRef<std::ffi::OsStr>) -> Self {
            let prev = std::env::var_os(key);
            std::env::set_var(key, val);
            Self { key, prev }
        }
    }

    impl Drop for EnvRestore {
        fn drop(&mut self) {
            if let Some(ref val) = self.prev {
                std::env::set_var(self.key, val);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }

    #[tokio::test]
    #[ignore = "Starts a live Fabric+Carpet Minecraft server; run with --ignored --nocapture"]
    async fn sim_world_lifecycle() {
        let real_home = std::env::var_os("HOME").expect("HOME must be set");
        let real_home_path = PathBuf::from(&real_home);
        let temp_home = std::env::temp_dir().join(format!("mcai-lab-temp-home-{}", Uuid::new_v4()));
        fs::create_dir_all(temp_home.join(".mcai")).unwrap();

        // Copy installation.json into temp HOME so CLI resolution uses temp HOME's config
        let real_install = real_home_path.join(".mcai/installation.json");
        if real_install.is_file() {
            fs::copy(&real_install, temp_home.join(".mcai/installation.json")).unwrap();
        }

        // Keep heavy Mojang/Fabric caches in real HOME so we don't re-download per temp dir
        let _server_jar = EnvRestore::set(
            "MINECRAFT_SERVER_JAR",
            real_home_path.join(".mcai/server-26.4.jar"),
        );
        let _fabric_dir = EnvRestore::set(
            "MCAI_FABRIC_DIR",
            real_home_path.join(".mcai/fabric-26.4"),
        );
        let _assets_dir = EnvRestore::set(
            "MINECRAFT_ASSETS_DIR",
            real_home_path.join(".mcai/assets-26.4"),
        );
        let _home_guard = EnvRestore::set("HOME", &temp_home);

        let lab_root = store::lab_root().unwrap();
        assert!(lab_root.starts_with(&temp_home));

        let meta =
            store::create_conversation(&lab_root, ToolId::Antigravity, String::new(), String::new())
                .unwrap();
        let sim_dir = store::sim_dir(&lab_root, &meta.id).unwrap();
        println!("Temp HOME: {}", temp_home.display());
        println!(
            "Created conversation {} with ports minecraft={} rcon={}",
            meta.id, meta.port, meta.rcon_port
        );
        println!("MCAI_SIM_DIR={}", sim_dir.display());

        let sim = SimManager::new(Arc::new(|st| {
            println!("World event: state={} port={} rcon={}", st.state, st.port, st.rcon_port);
        }));

        let started = sim
            .start_world(&meta.id, &sim_dir, meta.port, meta.rcon_port)
            .await
            .expect("start_world failed");
        assert_eq!(started.state, "running");

        let status = crate::sim::run_mcai_sim_status(&sim_dir)
            .await
            .expect("mcai sim status failed");
        println!("--- mcai sim status (running) ---\n{}", status.raw_output);
        assert!(status.running);
        assert_eq!(status.port, Some(meta.port));
        assert_eq!(status.rcon_port, Some(meta.rcon_port));

        let stopped = sim
            .stop_world(&meta.id, &sim_dir, meta.port, meta.rcon_port)
            .await
            .expect("stop_world failed");
        assert_eq!(stopped.state, "stopped");

        let status_after = crate::sim::run_mcai_sim_status(&sim_dir)
            .await
            .expect("mcai sim status after stop failed");
        println!("--- mcai sim status (after stop) ---\n{}", status_after.raw_output);
        assert!(!status_after.running);

        let _ = fs::remove_dir_all(&temp_home);
    }

    #[tokio::test]
    #[ignore = "Runs a live agy turn with a real test world; run with --ignored --nocapture"]
    async fn agy_end_to_end_redstone_flow() {
        let temp_lab = std::env::temp_dir().join(format!("mcai-lab-e2e-{}", Uuid::new_v4()));
        let events: Arc<Mutex<Vec<(String, Value)>>> = Arc::new(Mutex::new(Vec::new()));
        let ev_clone = Arc::clone(&events);
        let sink: EventSink = Arc::new(move |name, payload| {
            if name == "lab:world-status" || name == "lab:renders-updated" || name == "lab:chat-updated" {
                println!("[event] {name}: {payload}");
            }
            ev_clone.lock().unwrap().push((name.to_string(), payload));
        });

        let mgr = AppManager::with_lab_root(sink, Some(temp_lab.clone()));
        let chat = mgr
            .create_chat(Some(ToolId::Antigravity), Some(String::new()), Some(String::new()))
            .await
            .expect("create_chat failed");
        let chat_id = chat.summary.id.clone();
        println!(
            "Created agy conversation {} (port={}, rcon={})",
            chat_id, chat.summary.port, chat.summary.rcon_port
        );

        let prompt = "build a 3-block line of redstone dust and place it in the test world, then report the sim status";
        mgr.send_message(&chat_id, prompt.to_string())
            .expect("send_message failed");

        // Wait up to 4 minutes for world boot + agy turn completion
        let deadline = std::time::Instant::now() + Duration::from_secs(240);
        loop {
            tokio::time::sleep(Duration::from_millis(500)).await;
            if !mgr.is_busy(&chat_id) {
                break;
            }
            if std::time::Instant::now() > deadline {
                mgr.stop_turn(&chat_id).ok();
                panic!("Timed out waiting for agy turn to complete");
            }
        }

        let detail = mgr.load_chat(&chat_id).await.expect("load_chat failed");
        println!("World state: {} (tick={:?})", detail.world.state, detail.world.tick_info);
        println!(
            "Renders ({}): {:?}",
            detail.render_files.len(),
            detail.render_files.iter().map(|r| &r.name).collect::<Vec<_>>()
        );
        println!("Messages ({}):", detail.messages.len());
        for (i, m) in detail.messages.iter().enumerate() {
            let tool_count = m
                .items
                .as_ref()
                .map(|items| items.iter().filter(|it| it.is_tool()).count())
                .unwrap_or(0);
            println!("  [{i}] {} (tools={tool_count}): {}", m.author, m.text);
        }

        let saw_streamed_text = events.lock().unwrap().iter().any(|(name, payload)| {
            name == "lab:turn-state"
                && payload
                    .get("items")
                    .and_then(|v| v.as_array())
                    .is_some_and(|arr| {
                        arr.iter()
                            .any(|it| it.get("type").and_then(|t| t.as_str()) == Some("text"))
                    })
        });
        let saw_tool_rows = detail.messages.iter().any(|m| {
            m.items
                .as_ref()
                .is_some_and(|items| items.iter().any(|it| it.is_tool()))
        });
        let workspace = Path::new(&temp_lab).join(&chat_id).join("workspace");
        let renders = store::list_render_files(&workspace);

        println!(
            "Checks: streamed_text={saw_streamed_text}, tool_rows={saw_tool_rows}, world_running={}, renders={}",
            detail.world.state == "running",
            renders.len()
        );

        // Always shut down the server cleanly before asserting
        mgr.shutdown_all();
        let _ = fs::remove_dir_all(&temp_lab);

        assert!(saw_streamed_text, "Expected streamed text events");
        assert!(saw_tool_rows, "Expected inline tool rows");
        assert_eq!(detail.world.state, "running", "Expected test world to be running");
        assert!(!renders.is_empty(), "Expected renders in workspace/out/*.png");
    }
}
