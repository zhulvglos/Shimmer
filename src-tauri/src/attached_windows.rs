#[tauri::command]
pub fn position_with_edge(
    window: tauri::WebviewWindow,
    edge: Option<String>,
    position: Option<(i32, i32)>,
    left: bool,
    drag_offset: Option<(i32, i32)>,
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
        position_windows(&window, edge_window.as_ref(), position, left)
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
) -> Result<(), String> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BeginDeferWindowPos, DeferWindowPos, EndDeferWindowPos, GetClientRect, GetWindowRect,
        SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SWP_NOOWNERZORDER,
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
                batch = DeferWindowPos(batch, handle, null_mut(), x, y, 0, 0, flags);
            }
        }
        if batch.is_null() || EndDeferWindowPos(batch) == 0 {
            return Err(last_error());
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn wait_for_dock_hover(
    window: tauri::WebviewWindow,
    bounds: (i32, i32, i32, i32),
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the main window can track its dock handle".into());
    }
    #[cfg(windows)]
    {
        use std::time::{Duration, Instant};
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

        // A nearly off-screen WebView can stop receiving pointer events.
        // Sample the physical cursor only while the dock handle is exposed.
        tauri::async_runtime::spawn_blocking(move || {
            let (left, top, right, bottom) = bounds;
            let deadline = Instant::now() + Duration::from_secs(8);
            let mut entered = None;
            while Instant::now() < deadline {
                let mut cursor = POINT { x: 0, y: 0 };
                if unsafe { GetCursorPos(&mut cursor) } == 0 {
                    return Err(std::io::Error::last_os_error().to_string());
                }
                if cursor.x >= left && cursor.x < right && cursor.y >= top && cursor.y < bottom {
                    if entered.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(60) {
                        return Ok(true);
                    }
                } else {
                    entered = None;
                }
                std::thread::sleep(Duration::from_millis(24));
            }
            Ok(false)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = bounds;
        Ok(false)
    }
}
