mod agent;
mod cli;
mod manager;
mod models;
mod prompt;
mod sim;
mod store;

use std::sync::Arc;
use tauri::{Emitter, Manager, RunEvent, State};

use manager::{AppManager, ChatDetail, LabState};
use models::ModelInfo;
use sim::WorldStatus;
use store::{ChatSummary, ToolId};

struct ManagedApp(Arc<AppManager>);

#[tauri::command]
fn get_lab_state(state: State<'_, ManagedApp>) -> Result<LabState, String> {
    state.0.get_lab_state()
}

#[tauri::command]
async fn create_chat(
    state: State<'_, ManagedApp>,
    tool: Option<ToolId>,
    model: Option<String>,
    effort: Option<String>,
) -> Result<ChatDetail, String> {
    state.0.create_chat(tool, model, effort).await
}

#[tauri::command]
async fn load_chat(state: State<'_, ManagedApp>, id: String) -> Result<ChatDetail, String> {
    state.0.load_chat(&id).await
}

#[tauri::command]
fn rename_chat(
    state: State<'_, ManagedApp>,
    id: String,
    title: String,
) -> Result<ChatSummary, String> {
    state.0.rename_chat(&id, title)
}

#[tauri::command]
fn set_archived(
    state: State<'_, ManagedApp>,
    id: String,
    archived: bool,
) -> Result<ChatSummary, String> {
    state.0.set_archived(&id, archived)
}

#[tauri::command]
fn set_chat_config(
    state: State<'_, ManagedApp>,
    id: String,
    tool: Option<ToolId>,
    model: Option<String>,
    effort: Option<String>,
) -> Result<ChatSummary, String> {
    state.0.set_chat_config(&id, tool, model, effort)
}

#[tauri::command]
async fn list_models(
    state: State<'_, ManagedApp>,
    tool: ToolId,
) -> Result<Vec<ModelInfo>, String> {
    let mgr = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || mgr.list_models(tool))
        .await
        .map_err(|e| format!("Model listing task failed: {e}"))?
}

#[tauri::command]
fn send_message(state: State<'_, ManagedApp>, id: String, text: String) -> Result<(), String> {
    state.0.send_message(&id, text)
}

#[tauri::command]
fn stop_turn(state: State<'_, ManagedApp>, id: String) -> Result<(), String> {
    state.0.stop_turn(&id)
}

#[tauri::command]
async fn get_world_status(state: State<'_, ManagedApp>, id: String) -> Result<WorldStatus, String> {
    state.0.get_world_status(&id).await
}

#[tauri::command]
async fn start_world(state: State<'_, ManagedApp>, id: String) -> Result<WorldStatus, String> {
    state.0.start_world(&id).await
}

#[tauri::command]
async fn stop_world(state: State<'_, ManagedApp>, id: String) -> Result<WorldStatus, String> {
    state.0.stop_world(&id).await
}

#[tauri::command]
fn read_render_image(
    state: State<'_, ManagedApp>,
    id: String,
    filename: String,
) -> Result<String, String> {
    state.0.read_render_image(&id, &filename)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let sink = Arc::new(move |event: &str, payload: serde_json::Value| {
                let _ = handle.emit(event, payload);
            });
            let manager = AppManager::new(sink);
            let bg_mgr = Arc::clone(&manager);
            tauri::async_runtime::spawn(async move {
                bg_mgr.start_background_tasks();
            });
            app.manage(ManagedApp(manager));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_lab_state,
            create_chat,
            load_chat,
            rename_chat,
            set_archived,
            set_chat_config,
            list_models,
            send_message,
            stop_turn,
            get_world_status,
            start_world,
            stop_world,
            read_render_image
        ])
        .build(tauri::generate_context!())
        .expect("error while building Minecraft AI desktop");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(managed) = app_handle.try_state::<ManagedApp>() {
                managed.0.shutdown_all();
            }
        }
    });
}
