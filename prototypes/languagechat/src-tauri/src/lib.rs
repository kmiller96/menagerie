mod chat;

use tauri::{Manager, path::BaseDirectory};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let bundled_env = app.path().resolve(".env", BaseDirectory::Resource)?;
            app.manage(chat::ChatState(chat::ChatConfig::load(bundled_env)));
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(
                    "sqlite:languagechat.db",
                    vec![tauri_plugin_sql::Migration {
                        version: 1,
                        description: "create_vocabulary",
                        sql: include_str!("../migrations/0001_create_vocabulary.sql"),
                        kind: tauri_plugin_sql::MigrationKind::Up,
                    }],
                )
                .build(),
        )
        .invoke_handler(tauri::generate_handler![chat::chat, chat::translate])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
