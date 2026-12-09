#[cfg(windows)]
use tauri::Manager;

#[derive(serde::Deserialize)]
pub struct Reminder {
    id: String,
    title: String,
    at: i64,
}

#[tauri::command]
pub async fn sync_windows_reminders(
    window: tauri::WebviewWindow,
    scope: String,
    reminders: Vec<Reminder>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口安排提醒".into());
    }
    #[cfg(windows)]
    {
        let app_id = window.app_handle().config().identifier.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let count = reminders.len();
            let result = register_app(&app_id)
                .map_err(|error| format!("登记应用标识: {error}"))
                .and_then(|()| sync(&app_id, &scope, reminders));
            if let Some(path) = std::env::var_os("SHIMMER_REMINDER_TEST_LOG") {
                use std::{fs::OpenOptions, io::Write};
                if let Ok(mut log) = OpenOptions::new().create(true).append(true).open(path) {
                    let _ = writeln!(log, "{count} reminders: {result:?}");
                }
            }
            result
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (scope, reminders);
        Ok(())
    }
}

#[cfg(windows)]
fn register_app(app_id: &str) -> std::io::Result<()> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let current_user = RegKey::predef(HKEY_CURRENT_USER);
    let (app, _) = current_user.create_subkey(format!(r"Software\Classes\AppUserModelId\{app_id}"))?;
    app.set_value("DisplayName", &"闪念")?;
    Ok(())
}

#[cfg(windows)]
fn sync(app_id: &str, scope: &str, reminders: Vec<Reminder>) -> Result<(), String> {
    use std::{collections::HashMap, time::{SystemTime, UNIX_EPOCH}};
    use windows::{
        core::HSTRING, Data::Xml::Dom::XmlDocument, Foundation::DateTime,
        UI::Notifications::{ScheduledToastNotification, ToastNotificationManager},
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };
    fn identifier_part(value: &str) -> String {
        const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuv";
        let hash = value.bytes().fold(2_166_136_261u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(16_777_619)
        });
        (0..7).rev().map(|index| char::from(ALPHABET[((hash >> (5 * index)) & 31) as usize])).collect()
    }
    fn text(value: &str) -> String {
        value.chars().filter(|character| !character.is_control()).take(160).collect::<String>()
            .replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) { unsafe { RoUninitialize() }; }
    }
    unsafe { RoInitialize(RO_INIT_MULTITHREADED).map_err(|e| format!("初始化 Windows 通知接口: {e}"))?; }
    let _apartment = Apartment;

    // Windows owns the scheduled toast after registration, even when Shimmer exits.
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id)).map_err(|e| format!("打开 Windows 通知: {e}"))?;
    let prefix = identifier_part(scope);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64;
    let mut desired: HashMap<_, _> = reminders.into_iter()
        .filter(|item| item.at > now && item.at < 253_402_300_799_000)
        .map(|item| (format!("{prefix}{}", identifier_part(&format!("{}:{}:{}", item.id, item.at, item.title))), item))
        .collect();
    for scheduled in notifier.GetScheduledToastNotifications().map_err(|e| format!("读取 Windows 提醒计划: {e}"))? {
        let id = scheduled.Id().map_err(|e| format!("读取提醒标识: {e}"))?.to_string();
        if id.starts_with(&prefix) && desired.remove(&id).is_none() {
            notifier.RemoveFromSchedule(&scheduled).map_err(|e| format!("取消旧提醒: {e}"))?;
        }
    }
    for (id, item) in desired {
        let xml = XmlDocument::new().map_err(|e| format!("创建通知内容: {e}"))?;
        xml.LoadXml(&HSTRING::from(format!(
            "<toast><visual><binding template=\"ToastGeneric\"><text>闪念提醒</text><text>{}</text></binding></visual></toast>",
            text(&item.title)
        ))).map_err(|e| format!("生成通知内容: {e}"))?;
        let delivery = DateTime { UniversalTime: (item.at + 11_644_473_600_000) * 10_000 };
        let toast = ScheduledToastNotification::CreateScheduledToastNotification(&xml, delivery).map_err(|e| format!("创建到点通知: {e}"))?;
        toast.SetId(&HSTRING::from(id)).map_err(|e| format!("设置提醒标识: {e}"))?;
        notifier.AddToSchedule(&toast).map_err(|e| format!("登记到 Windows 通知队列: {e}"))?;
    }
    Ok(())
}
