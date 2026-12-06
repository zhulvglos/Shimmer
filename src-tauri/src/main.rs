// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        // SQLite：tauri-plugin-sql v2，数据库文件 qingjian-v1.sqlite3。
        // 首次启动由插件在应用数据目录创建；建表（便签 / 笔记 / 录音 /
        // 标签 / 设置 / 已推记录）随 P0-2 / P1 落地，这里只注册插件、不建表。
        .plugin(tauri_plugin_sql::Builder::default().build())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
