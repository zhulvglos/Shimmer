use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};

// Only the next deadline crosses the IPC boundary. Titles stay in the
// current workspace. A native clock keeps ticking when WebView timers slow.
#[derive(Default)]
pub struct AlarmClock(Mutex<Option<i64>>);

#[tauri::command]
pub fn arm_reminder(
    window: tauri::WebviewWindow,
    clock: tauri::State<'_, AlarmClock>,
    at: Option<i64>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口安排提醒".into());
    }
    *clock.inner().0.lock().map_err(|_| "提醒时钟不可用")? = at;
    Ok(())
}

pub fn start(app: &tauri::AppHandle) -> std::io::Result<()> {
    let handle = app.clone();
    std::thread::Builder::new().name("shimmer-reminders".into()).spawn(move || {
        #[cfg(windows)]
        if let Err(error) = remove_legacy_toasts(&handle.config().identifier) {
            eprintln!("清理旧版计划提醒失败: {error}");
        }
        let mut ringing = None;
        let mut last_sound = std::time::Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let clock = handle.state::<AlarmClock>();
            let Ok(deadline) = clock.inner().0.lock() else { break };
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64;
            let Some(at) = (*deadline).filter(|at| *at <= now) else {
                ringing = None;
                continue;
            };
            drop(deadline);
            // Retry delivery in case the webview was asleep or not ready.
            if ringing != Some(at) || last_sound.elapsed() >= Duration::from_secs(5) {
                ringing = Some(at);
                last_sound = std::time::Instant::now();
                #[cfg(windows)]
                ring();
            }
            let _ = handle.emit_to("main", "shimmer-alarm-tick", now);
        }
    })?;
    Ok(())
}

#[cfg(windows)]
fn ring() {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBeep(kind: u32) -> i32;
    }
    // Windows plays the short system chime asynchronously, respecting mute.
    unsafe { MessageBeep(0x40); }
}

// Previously, Shimmer handed alarms to Windows, which could show them
// after process exit. Remove only the old 14-character Shimmer schedule IDs.
#[cfg(windows)]
fn remove_legacy_toasts(app_id: &str) -> windows::core::Result<()> {
    use windows::{
        core::HSTRING,
        UI::Notifications::ToastNotificationManager,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) { unsafe { RoUninitialize() }; }
    }
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)?; }
    let _apartment = Apartment;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?;
    for toast in notifier.GetScheduledToastNotifications()? {
        let id = toast.Id()?.to_string();
        if id.len() == 14 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'v').contains(&b)) {
            notifier.RemoveFromSchedule(&toast)?;
        }
    }
    Ok(())
}
