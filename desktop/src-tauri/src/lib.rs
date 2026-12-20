mod chats;

use chats::{ChatDetail, ChatListResult};

#[tauri::command]
fn list_chats() -> Result<ChatListResult, String> {
    let root = chats::profiles_root()?;
    Ok(chats::scan_chats(&root))
}

#[tauri::command]
fn load_chat(profile: String, id: String) -> Result<ChatDetail, String> {
    let root = chats::profiles_root()?;
    chats::load_chat_detail(&root, &profile, &id)
}

#[tauri::command]
fn read_preview_image(profile: String, id: String, filename: String) -> Result<String, String> {
    let root = chats::profiles_root()?;
    chats::read_render_data_url(&root, &profile, &id, &filename)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            list_chats,
            load_chat,
            read_preview_image
        ])
        .run(tauri::generate_context!())
        .expect("error while running Minecraft AI desktop");
}
