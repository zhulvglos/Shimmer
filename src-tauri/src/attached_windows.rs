#[tauri::command]
pub fn position_with_edge(
    window: tauri::WebviewWindow,
    edge: Option<String>,
    position: Option<(i32, i32)>,
    left: bool,
    drag_offset: Option<(i32, i32)>,
    hide_edge: bool,
    show_edge: bool,
) -> Result<(), String> {
    use tauri::Manager;
    if window.label() != "main" {
        return Err("Only the main window can position its edge strip".into());
    }
    let edge_window = edge
        .filter(|label| label.starts_with("shimmer-edge-"))
        .and_then(|label| window.app_handle().get_webview_window(&label));

    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut cursor = POINT { x: 0, y: 0 };
        let position = if let Some((x, y)) = drag_offset {
            if unsafe { GetCursorPos(&mut cursor) } == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
            Some((cursor.x - x, cursor.y - y))
        } else {
            position
        };
        position_windows(&window, edge_window.as_ref(), position, left, hide_edge, show_edge)
    }

    #[cfg(not(windows))]
    {
        let _ = drag_offset;
        if let Some((x, y)) = position {
            window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|error| error.to_string())?;
        }
        if let Some(edge) = edge_window {
            let origin = window.inner_position().map_err(|error| error.to_string())?;
            let size = if left { edge.inner_size() } else { window.inner_size() }.map_err(|error| error.to_string())?;
            let scale = window.scale_factor().map_err(|error| error.to_string())?;
            let x = if left { origin.x - size.width as i32 } else { origin.x + size.width as i32 };
            edge.set_position(tauri::PhysicalPosition::new(x, origin.y + (112.0 * scale).round() as i32))
                .map_err(|error| error.to_string())?;
            if hide_edge { edge.hide().map_err(|error| error.to_string())?; }
            if show_edge { edge.show().map_err(|error| error.to_string())?; }
        }
        Ok(())
    }
}

#[cfg(windows)]
fn position_windows(
    main: &tauri::WebviewWindow,
    edge: Option<&tauri::WebviewWindow>,
    position: Option<(i32, i32)>,
    left: bool,
    hide_edge: bool,
    show_edge: bool,
) -> Result<(), String> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BeginDeferWindowPos, DeferWindowPos, EndDeferWindowPos, GetClientRect, GetWindowRect,
        SWP_HIDEWINDOW, SWP_SHOWWINDOW, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SWP_NOOWNERZORDER,
    };
    let last_error = || std::io::Error::last_os_error().to_string();
    let main_handle = main.hwnd().map_err(|error| error.to_string())?.0;
    let edge_handle = edge
        .map(|window| window.hwnd().map(|handle| handle.0))
        .transpose()
        .map_err(|error| error.to_string())?;
    let offset = (112.0 * main.scale_factor().map_err(|error| error.to_string())?).round() as i32;
    if position.is_none() && edge_handle.is_none() {
        return Ok(());
    }
    unsafe {
        let mut main_outer: RECT = std::mem::zeroed();
        let mut main_client: RECT = std::mem::zeroed();
        let mut main_origin = POINT { x: 0, y: 0 };
        if GetWindowRect(main_handle, &mut main_outer) == 0
            || GetClientRect(main_handle, &mut main_client) == 0
            || ClientToScreen(main_handle, &mut main_origin) == 0
        {
            return Err(last_error());
        }
        let (x, y) = position.unwrap_or((main_outer.left, main_outer.top));
        let strip = if let Some(handle) = edge_handle {
            let mut outer: RECT = std::mem::zeroed();
            let mut client: RECT = std::mem::zeroed();
            let mut origin = POINT { x: 0, y: 0 };
            if GetWindowRect(handle, &mut outer) == 0
                || GetClientRect(handle, &mut client) == 0
                || ClientToScreen(handle, &mut origin) == 0
            {
                return Err(last_error());
            }
            let seam = x + main_origin.x - main_outer.left;
            let strip_x = if left { seam - client.right } else { seam + main_client.right };
            Some((handle, strip_x + outer.left - origin.x, y + main_origin.y - main_outer.top + offset + outer.top - origin.y))
        } else {
            None
        };
        let mut batch = BeginDeferWindowPos(2);
        let flags = SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER;
        if !batch.is_null() && position.is_some() {
            batch = DeferWindowPos(batch, main_handle, null_mut(), x, y, 0, 0, flags);
        }
        if let Some((handle, x, y)) = strip {
            if !batch.is_null() {
                let visibility = if hide_edge { SWP_HIDEWINDOW } else if show_edge { SWP_SHOWWINDOW } else { 0 };
                batch = DeferWindowPos(batch, handle, null_mut(), x, y, 0, 0, flags | visibility);
            }
        }
        if batch.is_null() || EndDeferWindowPos(batch) == 0 {
            return Err(last_error());
        }
    }
    Ok(())
}

#[cfg(windows)]
fn apply_topmost(handle: windows_sys::Win32::Foundation::HWND, enabled: bool) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, WS_EX_TOPMOST,
    };
    let order = if enabled { HWND_TOPMOST } else { HWND_NOTOPMOST };
    let flags = SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOOWNERZORDER;
    unsafe {
        if SetWindowPos(handle, order, 0, 0, 0, 0, flags) == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let is_topmost = (GetWindowLongPtrW(handle, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST) != 0;
        if is_topmost != enabled { return Err("Windows 未应用窗口置顶状态".into()); }
    }
    Ok(())
}

#[tauri::command]
pub async fn set_workspace_topmost(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    #[cfg(windows)]
    {
        let handle = window.hwnd().map_err(|error| error.to_string())?.0 as usize;
        let (finished, result) = tokio::sync::oneshot::channel();
        window.run_on_main_thread(move || {
            let hwnd = handle as windows_sys::Win32::Foundation::HWND;
            let applied = apply_topmost(hwnd, enabled).and_then(|()| show_desktop::set(handle, enabled));
            if applied.is_err() && enabled {
                let _ = apply_topmost(hwnd, false);
            }
            let _ = finished.send(applied);
        }).map_err(|error| error.to_string())?;
        result.await.map_err(|_| "无法应用 Windows 置顶状态".to_owned())?
    }
    #[cfg(not(windows))]
    window.set_always_on_top(enabled).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn raise_floating_cards(window: tauri::WebviewWindow, labels: Vec<String>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the main window can raise floating cards".into()); }
    #[cfg(windows)]
    {
        use tauri::Manager;
        use windows_sys::Win32::UI::WindowsAndMessaging::IsWindowVisible;
        for label in labels.iter().filter(|label| label.starts_with("shimmer-float-")) {
            if let Some(card) = window.app_handle().get_webview_window(label) {
                let handle = card.hwnd().map_err(|error| error.to_string())?.0;
                if unsafe { IsWindowVisible(handle) != 0 } { apply_topmost(handle, true)?; }
            }
        }
    }
    #[cfg(not(windows))]
    let _ = labels;
    Ok(())
}

#[tauri::command]
pub fn set_workspace_visibility(
    window: tauri::WebviewWindow,
    edge: Option<String>,
    visible: bool,
    edge_visible: bool,
) -> Result<(), String> {
    use tauri::Manager;
    if window.label() != "main" { return Err("Only the main window can change workspace visibility".into()); }
    let strip = edge.filter(|label| label.starts_with("shimmer-edge-"))
        .and_then(|label| window.app_handle().get_webview_window(&label));
    #[cfg(windows)]
    {
        use std::ptr::null_mut;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            BeginDeferWindowPos, DeferWindowPos, EndDeferWindowPos, SWP_HIDEWINDOW, SWP_NOACTIVATE,
            SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
        };
        let main = window.hwnd().map_err(|error| error.to_string())?.0;
        let strip = strip.map(|child| child.hwnd().map(|handle| handle.0)).transpose().map_err(|error| error.to_string())?;
        let flags = SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOOWNERZORDER | SWP_NOZORDER;
        let visibility = |show| if show { SWP_SHOWWINDOW } else { SWP_HIDEWINDOW };
        unsafe {
            let mut batch = BeginDeferWindowPos(2);
            if !batch.is_null() {
                batch = DeferWindowPos(batch, main, null_mut(), 0, 0, 0, 0, flags | visibility(visible));
            }
            if let Some(handle) = strip {
                if !batch.is_null() {
                    batch = DeferWindowPos(batch, handle, null_mut(), 0, 0, 0, 0, flags | visibility(edge_visible));
                }
            }
            if batch.is_null() || EndDeferWindowPos(batch) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
    }
    #[cfg(not(windows))]
    {
        (if visible { window.show() } else { window.hide() }).map_err(|error| error.to_string())?;
        if let Some(strip) = strip {
            (if edge_visible { strip.show() } else { strip.hide() }).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_workspace_shape(window: tauri::WebviewWindow, rects: Vec<[i32; 4]>, radius: Option<i32>) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{POINT, RECT};
        use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_OR};
        use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let handle = window.hwnd().map_err(|err| err.to_string())?.0;
        if rects.is_empty() || rects.len() > 512 { return Err("窗口区域无效".into()); }
        unsafe {
            let mut bounds: RECT = std::mem::zeroed();
            let mut client = POINT { x: 0, y: 0 };
            if GetWindowRect(handle, &mut bounds) == 0 || ClientToScreen(handle, &mut client) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
            let (x, y) = (client.x - bounds.left, client.y - bounds.top);
            let region = CreateRectRgn(0, 0, 0, 0);
            if region.is_null() { return Err("无法创建窗口区域".into()); }
            for (index, [left, top, right, bottom]) in rects.into_iter().enumerate() {
                let corner = radius.unwrap_or_default().clamp(0, 64) * 2;
                let part = if index == 0 && corner > 0 {
                    CreateRoundRectRgn(x + left, y + top, x + right, y + bottom, corner, corner)
                } else {
                    CreateRectRgn(x + left, y + top, x + right, y + bottom)
                };
                if part.is_null() { continue; }
                CombineRgn(region, region, part, RGN_OR);
                DeleteObject(part);
            }
            if SetWindowRgn(handle, region, 1) == 0 {
                DeleteObject(region);
                return Err("无法应用窗口区域".into());
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (rects, radius);
    Ok(())
}

#[cfg(windows)]
mod show_desktop {
    use std::sync::{atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed}, OnceLock};
    use std::time::Instant;
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT},
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{
                CallNextHookEx, IsIconic, IsWindowVisible, SetWindowsHookExW, UnhookWindowsHookEx, GWL_STYLE,
                HCBT_MINMAX, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, SC_MINIMIZE, STYLESTRUCT, SW_FORCEMINIMIZE,
                SW_MINIMIZE, SW_SHOWMINIMIZED, SW_SHOWMINNOACTIVE, SWP_HIDEWINDOW, WH_CBT, WH_KEYBOARD_LL,
                WINDOWPOS, WM_KEYDOWN, WM_NCDESTROY, WM_STYLECHANGING, WM_SYSCOMMAND, WM_SYSKEYDOWN,
                WM_WINDOWPOSCHANGING, WS_MINIMIZE, WS_VISIBLE,
            },
        },
    };

    const SUBCLASS_ID: usize = 1;
    static WORKSPACE: AtomicUsize = AtomicUsize::new(0);
    static KEYBOARD: AtomicUsize = AtomicUsize::new(0);
    static TRANSITIONS: AtomicUsize = AtomicUsize::new(0);
    static PROTECT_UNTIL: AtomicU64 = AtomicU64::new(0);

    fn now_ms() -> u64 {
        static START: OnceLock<Instant> = OnceLock::new();
        START.get_or_init(Instant::now).elapsed().as_millis() as u64
    }

    fn protects(window: usize) -> bool {
        window != 0 && window == WORKSPACE.load(Relaxed) && now_ms() < PROTECT_UNTIL.load(Relaxed)
    }

    unsafe extern "system" fn on_keyboard(code: i32, event: WPARAM, data: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 && data != 0 && matches!(event as u32, WM_KEYDOWN | WM_SYSKEYDOWN) {
            let key = (*(data as *const KBDLLHOOKSTRUCT)).vkCode;
            let window = WORKSPACE.load(Relaxed) as HWND;
            let down = |key: u16| GetAsyncKeyState(i32::from(key)) < 0;
            if key == u32::from(b'D') && (down(VK_LWIN) || down(VK_RWIN))
                && !down(VK_CONTROL) && !down(VK_MENU) && !down(VK_SHIFT)
                && !window.is_null() && IsIconic(window) == 0 && IsWindowVisible(window) != 0
            {
                // Explorer still receives Win+D and handles every other application's windows.
                PROTECT_UNTIL.store(now_ms() + 650, Relaxed);
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, event, data)
    }

    unsafe extern "system" fn on_transition(code: i32, window: WPARAM, command: LPARAM) -> LRESULT {
        if code == HCBT_MINMAX as i32 && protects(window)
            && matches!((command & 0xffff) as i32, SW_MINIMIZE | SW_SHOWMINIMIZED | SW_SHOWMINNOACTIVE | SW_FORCEMINIMIZE)
        {
            return 1;
        }
        CallNextHookEx(std::ptr::null_mut(), code, window, command)
    }

    unsafe extern "system" fn on_window(
        hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _: usize, _: usize,
    ) -> LRESULT {
        if message == WM_NCDESTROY {
            let _ = set(hwnd as usize, false);
        } else if protects(hwnd as usize) {
            match message {
                WM_SYSCOMMAND if (wparam & 0xfff0) as u32 == SC_MINIMIZE => return 0,
                WM_STYLECHANGING if wparam as i32 == GWL_STYLE && lparam != 0 => {
                    let style = &mut *(lparam as *mut STYLESTRUCT);
                    let state = WS_MINIMIZE | WS_VISIBLE;
                    style.styleNew = (style.styleNew & !state) | (style.styleOld & state);
                }
                WM_WINDOWPOSCHANGING if lparam != 0 => {
                    let change = &mut *(lparam as *mut WINDOWPOS);
                    change.flags &= !SWP_HIDEWINDOW;
                }
                _ => {}
            }
        }
        DefSubclassProc(hwnd, message, wparam, lparam)
    }

    pub fn set(handle: usize, enabled: bool) -> Result<(), String> {
        let hwnd = handle as HWND;
        PROTECT_UNTIL.store(0, Relaxed);
        WORKSPACE.store(0, Relaxed);
        unsafe {
            for slot in [&KEYBOARD, &TRANSITIONS] {
                let hook = slot.swap(0, Relaxed) as HHOOK;
                if !hook.is_null() { UnhookWindowsHookEx(hook); }
            }
            RemoveWindowSubclass(hwnd, Some(on_window), SUBCLASS_ID);
            if !enabled { return Ok(()); }
            if SetWindowSubclass(hwnd, Some(on_window), SUBCLASS_ID, 0) == 0 {
                return Err("无法启用置顶窗口的显示桌面保护".into());
            }
            let transitions = SetWindowsHookExW(WH_CBT, Some(on_transition), std::ptr::null_mut(), GetCurrentThreadId());
            let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_keyboard), GetModuleHandleW(std::ptr::null()), 0);
            TRANSITIONS.store(transitions as usize, Relaxed);
            KEYBOARD.store(keyboard as usize, Relaxed);
            if transitions.is_null() || keyboard.is_null() {
                let _ = set(handle, false);
                return Err("无法监听 Windows 显示桌面操作".into());
            }
        }
        WORKSPACE.store(handle, Relaxed);
        Ok(())
    }
}
