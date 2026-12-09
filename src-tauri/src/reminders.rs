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
            register_app(&app_id).map_err(|error| error.to_string())?;
            sync(&app_id, &scope, reminders).map_err(|error| error.to_string())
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
fn sync(app_id: &str, scope: &str, reminders: Vec<Reminder>) -> windows::core::Result<()> {
    use std::{collections::HashMap, time::{SystemTime, UNIX_EPOCH}};
    use windows::{
        core::HSTRING, Data::Xml::Dom::XmlDocument, Foundation::DateTime,
        UI::Notifications::{ScheduledToastNotification, ToastNotificationManager},
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };
    fn hash(value: &str) -> u32 {
        value.bytes().fold(2_166_136_261u32, |hash, byte| (hash ^ u32::from(byte)).wrapping_mul(16_777_619))
    }
    fn text(value: &str) -> String {
        value.chars().filter(|character| !character.is_control()).take(160).collect::<String>()
            .replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) { unsafe { RoUninitialize() }; }
    }
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)?; }
    let _apartment = Apartment;

    // Windows owns the scheduled toast after registration, even when Shimmer exits.
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?;
    let prefix = format!("{:08x}", hash(scope));
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64;
    let mut desired: HashMap<_, _> = reminders.into_iter()
        .filter(|item| item.at > now && item.at < 253_402_300_799_000)
        .map(|item| (format!("{prefix}{:08x}", hash(&format!("{}:{}:{}", item.id, item.at, item.title))), item))
        .collect();
    for scheduled in notifier.GetScheduledToastNotifications()? {
        let id = scheduled.Id()?.to_string();
        if id.starts_with(&prefix) && desired.remove(&id).is_none() {
            notifier.RemoveFromSchedule(&scheduled)?;
        }
    }
    for (id, item) in desired {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(format!(
            "<toast><visual><binding template=\"ToastGeneric\"><text>闪念提醒</text><text>{}</text></binding></visual></toast>",
            text(&item.title)
        )))?;
        let delivery = DateTime { UniversalTime: (item.at + 11_644_473_600_000) * 10_000 };
        let toast = ScheduledToastNotification::CreateScheduledToastNotification(&xml, delivery)?;
        toast.SetId(&HSTRING::from(id))?;
        notifier.AddToSchedule(&toast)?;
    }
    Ok(())
}
