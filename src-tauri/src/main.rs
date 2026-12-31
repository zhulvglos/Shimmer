// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod news;
mod attached_windows;
mod folder_data;
mod reminders;
mod recordings;
mod model_service;
mod recording_storage;
mod tencent_asr;
mod model_download;
mod note_clipboard;
mod nutstore;
mod cloudbase;
mod image_viewer;

#[cfg(windows)]
fn credential_service() -> &'static str {
    match option_env!("VITE_SHIMMER_WINDOWS_SYNC_TEST") {
        Some("1") => "com.shimmer.sync-test",
        _ => "com.shimmer.app",
    }
}

#[tauri::command]
fn exit_shimmer(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    folder_data::check_main(&window)?;
    app.exit(0);
    Ok(())
}

fn main() {
    if std::env::args_os().any(|arg| arg == "--open-model-download") {
        let _ = model_download::open_download_page();
    }
    tauri::Builder::default()
        .manage(reminders::AlarmClock::default())
        .setup(|app| {
            reminders::start(app.handle())?;
            Ok(())
        })
        .manage(image_viewer::Pictures::default())
        .invoke_handler(tauri::generate_handler![
            news::read_news_source,
            model_service::process_news_text,
            attached_windows::position_with_edge,
            attached_windows::set_workspace_shape,
            attached_windows::set_workspace_maximized,
            image_viewer::open_note_image,
            image_viewer::read_note_image,
            image_viewer::show_note_image,
            attached_windows::set_workspace_topmost,
            attached_windows::raise_floating_cards,
            attached_windows::set_workspace_visibility,
            nutstore::connect_nutstore,
            nutstore::disconnect_nutstore,
            nutstore::has_nutstore_connection,
            nutstore::read_nutstore,
            nutstore::write_nutstore,
            folder_data::read_folder_data,
            folder_data::write_folder_data,
            folder_data::write_backup_file,
            folder_data::read_backup_file,
            folder_data::write_content_export,
            reminders::arm_reminder,
            exit_shimmer,
            note_clipboard::copy_note_image,
            recordings::read_recording_sync_state,
            recordings::apply_recording_sync,
            cloudbase::cloudbase_native_request,
            nutstore::upload_nutstore_audio,
            nutstore::download_nutstore_audio,
            nutstore::remove_nutstore_audio,
            recordings::save_recording,
            recordings::list_recordings,
            recordings::read_recording_audio,
            recordings::rename_recording,
            recordings::export_recording_wav,
            recordings::move_recording_to_trash,
            recordings::delete_recordings,
            model_download::open_model_download,
            model_download::open_external_url,
            model_download::check_local_model_file,
            recording_storage::read_recording_storage,
            recording_storage::save_recording_storage,
            recording_storage::set_recording_storage_enabled,
            model_service::set_model_key,
            model_service::has_model_key,
            model_service::test_model_connection,
            model_service::prepare_live_caption,
            model_service::transcribe_recording,
            model_service::summarize_recording,
            model_service::suggest_tags,
        ])
        // SQLite：tauri-plugin-sql v2，数据库文件 qingjian-v1.sqlite3。
        // 首次启动由插件在应用数据目录创建；建表（便签 / 笔记 / 录音 /
        // 标签 / 设置 / 已推记录）随 P0-2 / P1 落地，这里只注册插件、不建表。
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // 开机自启：tauri-plugin-autostart v2。init 参数按官方文档：
        // MacosLauncher::LaunchAgent（仅 macOS 有效，Windows 走注册表/Linux 走
        // XDG 自启），第二个参数是开机启动时传给应用的命令行参数，本项目不需要，传 None。
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        // 托盘没有独立插件：Tauri v2 里托盘是 tauri 自身的 core 功能，上面
        // Cargo.toml 里 features = ["tray-icon"] 即完成接线；JS 侧用已装的
        // @tauri-apps/api 的 TrayIcon.new() 创建（权限见 capabilities/default.json
        // 里的 core:tray:default）。不要加 tauri-plugin-tray-icon——npm/crates.io
        // 上不存在这个包。
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
