$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing

Add-Type @'
using System.Runtime.InteropServices;
public static class ShimmerMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr window);
  [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterHotKey(System.IntPtr hwnd, int id, uint mods, uint key);
  [DllImport("user32.dll")] private static extern bool UnregisterHotKey(System.IntPtr hwnd, int id);
  public static int ProbeShortcut(uint key) {
    const int probeId = 17401;
    if (!RegisterHotKey(System.IntPtr.Zero, probeId, 3, key)) return Marshal.GetLastWin32Error();
    UnregisterHotKey(System.IntPtr.Zero, probeId);
    return 0;
  }
  [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsZoomed(System.IntPtr window);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extraInfo);
  [DllImport("gdi32.dll")] static extern System.IntPtr CreateRectRgn(int left, int top, int right, int bottom);
  [DllImport("gdi32.dll")] static extern bool PtInRegion(System.IntPtr region, int x, int y);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(System.IntPtr region);
  [DllImport("user32.dll")] static extern int GetWindowRgn(System.IntPtr window, System.IntPtr region);
  public static bool WindowRegionContains(System.IntPtr window, int x, int y) {
    var region = CreateRectRgn(0, 0, 0, 0);
    try {
      Rect outer;
      if (!GetWindowRect(window, out outer) || GetWindowRgn(window, region) == 0)
        throw new System.InvalidOperationException("Unable to read the workspace region");
      return PtInRegion(region, x - outer.Left, y - outer.Top);
    } finally { DeleteObject(region); }
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern System.IntPtr FindWindow(string windowClass, string title);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(System.IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr hwnd, System.IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern System.IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern System.IntPtr GetAncestor(System.IntPtr hwnd, uint flags);
  public static bool WorkspaceInFront(System.IntPtr window, int x, int y) {
    var handle = WindowFromPoint(new Point { X = x, Y = y });
    return handle == window || GetAncestor(handle, 2) == window;
  }
  private delegate bool EnumWindowsCallback(System.IntPtr hwnd, System.IntPtr param);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsCallback callback, System.IntPtr param);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(System.IntPtr window, System.Text.StringBuilder text, int size);
  public static System.IntPtr FindProductWindow(int pid, string title) {
    System.IntPtr match = System.IntPtr.Zero;
    EnumWindows((window, _) => {
      uint owner;
      GetWindowThreadProcessId(window, out owner);
      if (owner != (uint)pid || !IsWindowVisible(window)) return true;
      var caption = new System.Text.StringBuilder(256);
      GetWindowText(window, caption, caption.Capacity);
      if (caption.ToString() != title) return true;
      match = window;
      return false;
    }, System.IntPtr.Zero);
    return match;
  }
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, System.UIntPtr extraInfo);
  [StructLayout(LayoutKind.Sequential)] private struct Animation { public uint Size; public int MinAnimate; }
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")]
  private static extern bool SetAnimation(uint action, uint size, ref Animation animation, uint flags);
  public static bool EnableWindowAnimations() {
    var size = (uint)Marshal.SizeOf(typeof(Animation));
    var animation = new Animation { Size = size, MinAnimate = 1 };
    return SetAnimation(0x0049, size, ref animation, 3);
  }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
  [DllImport("user32.dll")] private static extern bool GetClientRect(System.IntPtr window, out Rect rect);
  [DllImport("user32.dll")] private static extern bool ClientToScreen(System.IntPtr window, ref Point point);
  public static Rect ClientBounds(System.IntPtr window) {
    Rect rect;
    var point = new Point();
    if (!GetClientRect(window, out rect) || !ClientToScreen(window, ref point))
      throw new System.InvalidOperationException("Unable to read client rectangle");
    rect.Left += point.X; rect.Right += point.X;
    rect.Top += point.Y; rect.Bottom += point.Y;
    return rect;
  }
}
'@
$null = [ShimmerMouse]::SetProcessDPIAware()

function Wait-For($Label, $Probe, $TimeoutSeconds = 15) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    try {
      $value = & $Probe
      if ($value) { return $value }
    } catch { $lastError = $_.Exception.Message }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for $Label. Last error: $lastError"
}

function Element($Window, $Name) {
  return Wait-For $Name {
    if (!$Name.EndsWith('*')) {
      $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty, $Name)
      return $Window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
    }
    $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
    $Window.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
      Where-Object { $_.Current.Name -like $Name } | Select-Object -First 1
  }
}

function Click-Node($Node) {
  if ($Node.Current.IsOffscreen) {
    try {
      $scroll = $Node.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern)
      $scroll.ScrollIntoView()
      Start-Sleep -Milliseconds 150
    } catch {}
  }
  $rect = $Node.Current.BoundingRectangle
  if ($rect.Width -le 0 -or $rect.Height -le 0) { throw "Control has no visible bounds: $($Node.Current.Name)" }
  $x = [int]($rect.Left + $rect.Width / 2)
  $y = [int]($rect.Top + $rect.Height / 2)
  if (![ShimmerMouse]::SetCursorPos($x, $y)) { throw "Could not reach control at $x, $y" }
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
  [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 200
}

function Click($Window, $Name) {
  Write-Host "Click: $Name"
  Click-Node (Element $Window $Name)
}

function Type-Text($Window, $Name, $Text) {
  Write-Host "Type: $Name"
  Click-Node (Element $Window $Name)
  [System.Windows.Forms.SendKeys]::SendWait($Text)
  Start-Sleep -Milliseconds 200
}

function Window-Of($Process, $Title, $TimeoutSeconds = 15) {
  return Wait-For $Title {
    $handle = [ShimmerMouse]::FindProductWindow($Process.Id, $Title)
    if ($handle -ne [IntPtr]::Zero) { [Windows.Automation.AutomationElement]::FromHandle($handle) }
  } $TimeoutSeconds
}

function Save-Screenshot($Window, $Name) {
  $size = $Window.Current.BoundingRectangle
  $bmp = New-Object System.Drawing.Bitmap ([int]$size.Width, [int]$size.Height)
  try {
    $graphics = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $graphics.CopyFromScreen([int]$size.X, [int]$size.Y, 0, 0, $bmp.Size)
      $bmp.Save((Join-Path $env:RUNNER_TEMP "$Name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $graphics.Dispose() }
  } finally { $bmp.Dispose() }
}

function Save-TransitionFrames($Name) {
  $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  for ($i = 0; $i -lt 12; $i++) {
    $bitmap = [System.Drawing.Bitmap]::new($area.Width, $area.Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      $graphics.CopyFromScreen($area.Left, $area.Top, 0, 0, $area.Size)
      $bitmap.Save((Join-Path $env:RUNNER_TEMP ("windows-{0}-{1:00}.png" -f $Name, $i)), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $graphics.Dispose()
      $bitmap.Dispose()
    }
    Start-Sleep -Milliseconds 20
  }
}

function Click-ForTransition($Control, $Name) {
  $rect = $Control.Current.BoundingRectangle
  if ($rect.Width -le 0 -or $rect.Height -le 0) { throw "Transition control has no bounds." }
  $null = [ShimmerMouse]::SetCursorPos([int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))
  Start-Sleep -Milliseconds 60
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Save-TransitionFrames $Name
}

function Client-Bounds($Window) {
  $handle = [IntPtr]$Window.Current.NativeWindowHandle
  $bounds = [ShimmerMouse]::ClientBounds($handle)
  if ($Window.Current.Name -eq '闪念 Shimmer' -and ![ShimmerMouse]::IsZoomed($handle)) {
    $gutter = [int][Math]::Round(110 * [ShimmerMouse]::GetDpiForWindow($handle) / 96)
    $bounds.Left += $gutter
    $bounds.Right -= $gutter
  }
  $bounds
}

function Find-Strip($Window) {
  $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
  $Window.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
    Where-Object { $_.Current.Name -like '打开贴边卡片 *' -and !$_.Current.IsOffscreen } | Select-Object -First 1
}

function Start-TitleDrag($Window) {
  $rect = Client-Bounds $Window
  $grab = @{ X = $rect.Left + [int](($rect.Right - $rect.Left) * 0.40); Y = $rect.Top + 22 }
  $null = [ShimmerMouse]::SetCursorPos($grab.X, $grab.Y)
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 180
  return $grab
}

function Save-DragFrame($Window, $Rail, $Area, $Number) {
  $mainFrame = Client-Bounds $Window
  $railFrame = $Rail.Current.BoundingRectangle
  $bitmap = New-Object System.Drawing.Bitmap $Area.Width,$Area.Height
  $draw = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $draw.Clear([System.Drawing.Color]::FromArgb(28, 23, 38))
    $mainX = [Math]::Max($Area.Left, $mainFrame.Left)
    $mainY = [Math]::Max($Area.Top, $mainFrame.Top + 12)
    $width = [Math]::Min($Area.Right, $mainFrame.Right) - $mainX
    $height = [Math]::Min($Area.Bottom, $mainFrame.Bottom - 12) - $mainY
    $draw.CopyFromScreen($mainX, $mainY, ($mainX - $Area.Left), ($mainY - $Area.Top),
      [System.Drawing.Size]::new($width, $height))
    $stripRight = $railFrame.Left -ge $mainFrame.Right
    $stripX = if ($stripRight) { $railFrame.Left } else { $railFrame.Right - 43 }
    $draw.CopyFromScreen($stripX, ($railFrame.Top + 5), ($stripX - $Area.Left), ($railFrame.Top - $Area.Top + 5),
      [System.Drawing.Size]::new(43, 25))
    $bitmap.Save((Join-Path $env:RUNNER_TEMP ("windows-drag-{0:00}.png" -f $Number)), [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $draw.Dispose()
    $bitmap.Dispose()
  }
}

function Verify-DesktopDrag($Window, $Rail) {
  $area = [System.Windows.Forms.Screen]::FromHandle([IntPtr]$Window.Current.NativeWindowHandle).WorkingArea
  $original = Client-Bounds $Window
  $direction = if ($area.Right - $original.Right -gt 170) { 1 } else { -1 }
  $grab = Start-TitleDrag $Window
  try {
    $samples = 0
    for ($i = 1; $i -le 10; $i++) {
      $null = [ShimmerMouse]::SetCursorPos(($grab.X + $direction * $i * 11), ($grab.Y + $i))
      Start-Sleep -Milliseconds 48
      $box = Client-Bounds $Window
      $strip = $Rail.Current.BoundingRectangle
      $gap = [Math]::Min([Math]::Abs($box.Left - $strip.Right), [Math]::Abs($box.Right - $strip.Left))
      if ($gap -gt 4) { throw "Edge strip detached by $gap pixels during a held drag" }
      if ([Math]::Abs($box.Left - $original.Left) -ge $i * 8) { $samples++ }
      Save-DragFrame $Window $Rail $area $i
    }
    if ($samples -lt 8) { throw "Main window did not follow at enough drag samples: $samples / 10" }
  } finally { [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
  Write-Host "The title strip shared the edge at every sampled drag position before releasing the mouse."
}

function Move-ToInterior($Window, $Area) {
  $frame = Client-Bounds $Window
  $centerX = $Area.Left + [int](($Area.Width - ($frame.Right - $frame.Left)) / 2)
  $centerY = $Area.Top + [Math]::Max(24, [Math]::Min(50, $Area.Height - ($frame.Bottom - $frame.Top) - 12))
  $grab = Start-TitleDrag $Window
  try {
    for ($i = 1; $i -le 10; $i++) {
      $null = [ShimmerMouse]::SetCursorPos([int]($grab.X + ($centerX - $frame.Left) * $i / 10),
        [int]($grab.Y + ($centerY - $frame.Top) * $i / 10))
      Start-Sleep -Milliseconds 45
    }
  } finally { [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 760
  $frame = Client-Bounds $Window
  if ([Math]::Abs($frame.Left - $centerX) -gt 15 -or [Math]::Abs($frame.Top - $centerY) -gt 15) {
    throw "Could not move the window away from the screen borders"
  }
}

function Verify-ScreenDock($Window, $Side) {
  $area = [System.Windows.Forms.Screen]::FromHandle([IntPtr]$Window.Current.NativeWindowHandle).WorkingArea
  Move-ToInterior $Window $area
  $start = Client-Bounds $Window
  $grab = Start-TitleDrag $Window
  $targetX = $grab.X
  $targetY = $grab.Y
  switch ($Side) {
    'left' { $targetX += $area.Left - $start.Left }
    'right' { $targetX += $area.Right - $start.Right }
    'top' { $targetY += $area.Top - $start.Top }
  }
  try {
    for ($i = 1; $i -le 12; $i++) {
      $null = [ShimmerMouse]::SetCursorPos([int]($grab.X + ($targetX - $grab.X) * $i / 12),
        [int]($grab.Y + ($targetY - $grab.Y) * $i / 12))
      Start-Sleep -Milliseconds 45
    }
  } finally { [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 150
  $arrived = Client-Bounds $Window
  $onScreen = switch ($Side) {
    'left' { $arrived.Right - $area.Left }
    'right' { $area.Right - $arrived.Left }
    'top' { $arrived.Bottom - $area.Top }
  }
  if ($onScreen -lt 100) { throw "$Side hid immediately, before the dwell timer" }
  try {
  $null = Wait-For "$Side dock" {
    $bounds = Client-Bounds $Window
    $remaining = switch ($Side) {
      'left' { $bounds.Right - $area.Left }
      'right' { $area.Right - $bounds.Left }
      'top' { $bounds.Bottom - $area.Top }
    }
    $remaining -ge 7 -and $remaining -le 20 -and !(Find-Strip $Window)
  }
  } catch {
    $end = Client-Bounds $Window
    Write-Host ("Dock {0}: arrived {1},{2}; observed {3},{4}" -f $Side,$arrived.Left,$arrived.Top,$end.Left,$end.Top)
    throw
  }
  $peek = Client-Bounds $Window
  $peekX = [int](($peek.Left + $peek.Right) / 2)
  $peekY = [int](($peek.Top + $peek.Bottom) / 2)
  if ($Side -eq 'left') { $peekX = $area.Left + 5 }
  if ($Side -eq 'right') { $peekX = $area.Right - 5 }
  if ($Side -eq 'top') { $peekY = $area.Top + 5 }
  Write-Host ("Testing {0} hover at ({1}, {2}), client bounds ({3}, {4})–({5}, {6})" -f $Side, $peekX, $peekY, $peek.Left, $peek.Top, $peek.Right, $peek.Bottom)
  if (![ShimmerMouse]::SetCursorPos($peekX, $peekY)) { throw "Could not position the mouse on the $Side dock handle" }
  Start-Sleep -Milliseconds 80
  $null = [ShimmerMouse]::SetCursorPos(($peekX + [int]($Side -eq 'top')), ($peekY + [int]($Side -ne 'top')))
  $width = $arrived.Right - $arrived.Left
  $height = $arrived.Bottom - $arrived.Top
  $expectedX = [Math]::Max($area.Left, [Math]::Min($arrived.Left, $area.Right - $width))
  $expectedY = [Math]::Max($area.Top, [Math]::Min($arrived.Top, $area.Bottom - $height))
  switch ($Side) {
    'left' { $expectedX = $area.Left }
    'right' { $expectedX = $area.Right - $width }
    'top' { $expectedY = $area.Top }
  }
  try {
    $null = Wait-For "$Side hover recovery" {
      $bounds = Client-Bounds $Window
      [Math]::Abs($bounds.Left - $expectedX) -le 16 -and [Math]::Abs($bounds.Top - $expectedY) -le 16
    }
  } catch {
    $bounds = Client-Bounds $Window
    Write-Host ("Expected restored position ({0}, {1}), observed ({2}, {3})" -f $expectedX, $expectedY, $bounds.Left, $bounds.Top)
    throw
  }
  $outsideX = [int]($area.Left + $area.Width / 2)
  $outsideY = [int]($area.Top + $area.Height / 2)
  if ($Side -eq 'left') { $outsideX = $area.Right - 32 }
  if ($Side -eq 'right') { $outsideX = $area.Left + 32 }
  if ($Side -eq 'top') { $outsideX = if ($expectedX -gt $area.Left + 32) { $area.Left + 16 } else { $area.Right - 16 } }
  $null = [ShimmerMouse]::SetCursorPos($outsideX, $outsideY)
  $null = Wait-For "$Side automatic second hide" {
    $bounds = Client-Bounds $Window
    $remaining = switch ($Side) {
      'left' { $bounds.Right - $area.Left }
      'right' { $area.Right - $bounds.Left }
      'top' { $bounds.Bottom - $area.Top }
    }
    $remaining -ge 7 -and $remaining -le 20 -and !(Find-Strip $Window)
  }
  $null = [ShimmerMouse]::SetCursorPos($peekX, $peekY)
  Start-Sleep -Milliseconds 80
  $null = [ShimmerMouse]::SetCursorPos(($peekX + [int]($Side -eq 'top')), ($peekY + [int]($Side -ne 'top')))
  $null = Wait-For "$Side second hover recovery" {
    $bounds = Client-Bounds $Window
    $strip = (Find-Strip $Window).Current.BoundingRectangle
    $gap = [Math]::Min([Math]::Abs($bounds.Left - $strip.Right), [Math]::Abs($bounds.Right - $strip.Left))
    [Math]::Abs($bounds.Left - $expectedX) -le 16 -and [Math]::Abs($bounds.Top - $expectedY) -le 16 -and
      $gap -le 4 -and $strip.Width -gt 0
  }
  Write-Host "The $Side edge hid again after pointer exit and reopened on the second hover."
}

function Right-Click-Node($Node) {
  $rect = $Node.Current.BoundingRectangle
  if ($rect.Width -le 0 -or $rect.Height -le 0) { throw "Right-click target has no bounds." }
  $null = [ShimmerMouse]::SetCursorPos([int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))
  [ShimmerMouse]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero)
  [ShimmerMouse]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero)
}

function Find-VisibleNamed($Root, $Name) {
  $condition = if ($Name.EndsWith('*')) {
    [Windows.Automation.Condition]::TrueCondition
  } else {
    New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty, $Name)
  }
  $Root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
    Where-Object { $_.Current.Name -like $Name -and $_.Current.BoundingRectangle.Width -gt 0 -and !$_.Current.IsOffscreen } |
    Select-Object -First 1
}

function Hide-MainToTray($main) {
  $handle = [IntPtr]$main.Current.NativeWindowHandle
  if (![ShimmerMouse]::IsWindowVisible($handle)) { return }
  $button = Element $main "最小化到托盘"
  $action = $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
  $action.Invoke()
  $null = Wait-For "main window hidden to the tray" { ![ShimmerMouse]::IsWindowVisible($handle) } 6
}

function Verify-TrayExit($main, $process) {
  $tray = [Windows.Automation.AutomationElement]::FromHandle([ShimmerMouse]::FindWindow("Shell_TrayWnd", $null))
  $desktop = [Windows.Automation.AutomationElement]::RootElement
  $trayIcon = Find-VisibleNamed $tray "闪念*"
  $tray.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $_.Current.Name } | ForEach-Object { Write-Host ("Taskbar element: " + $_.Current.Name) }
  if (!$trayIcon) {
    $overflow = Wait-For "notification area overflow button" {
      @("Show hidden icons*", "Notification Chevron*", "Hidden icons*", "显示隐藏的图标*", "已隐藏的图标*") | ForEach-Object { Find-VisibleNamed $tray $_ } | Select-Object -First 1
    } 6
    Click-Node $overflow
    $trayIcon = Wait-For "Shimmer notification area icon" { Find-VisibleNamed $desktop "闪念*" } 6
  }
  Write-Host ("Selected notification icon: " + $trayIcon.Current.Name)
  Right-Click-Node $trayIcon
  Start-Sleep -Milliseconds 350
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bitmap = [System.Drawing.Bitmap]::new($screen.Width, $screen.Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
    $bitmap.Save((Join-Path $env:RUNNER_TEMP 'windows-tray-exit.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
  $entry = Find-VisibleNamed $desktop "退出"
  if ($entry) {
    Click-Node $entry
  } else {
    $menu = Wait-For "Windows tray context menu" {
      $hwnd = [ShimmerMouse]::FindWindow("#32768", $null)
      if ($hwnd -ne [IntPtr]::Zero -and [ShimmerMouse]::IsWindowVisible($hwnd)) { $hwnd }
    } 5
    $bounds = [ShimmerMouse+Rect]::new()
    if (![ShimmerMouse]::GetWindowRect($menu, [ref]$bounds)) { throw "Unable to read context menu bounds." }
    $x = [int](($bounds.Left + $bounds.Right) / 2)
    $y = [int]($bounds.Top + 0.72 * ($bounds.Bottom - $bounds.Top))
    $null = [ShimmerMouse]::SetCursorPos($x, $y)
    Start-Sleep -Milliseconds 100
    [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  }
  if (!$process.WaitForExit(8000)) { throw "Shimmer process remained after tray Exit." }
  Write-Host "The system tray Exit menu ended the Shimmer process."
}

function Invoke-PinControl($main, $currentLabel, $nextLabel) {
  $control = Element $main $currentLabel
  $invoke = $null
  if ($control.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
    $invoke.Invoke()
  } else {
    Click-Node $control
  }
  try {
    $null = Find-PinControlSoon $main $nextLabel
  } catch {
    $enabled = if ($nextLabel -eq '取消置顶') { 'true' } else { 'false' }
    $diagnostic = node scripts/provision-recording-test.cjs pin-diagnostics $enabled
    Write-Host "Pin action feedback: $diagnostic"
    if ($LASTEXITCODE -ne 0) { throw }
    $null = Element $main $nextLabel
  }
}

function Find-PinControlSoon($main, $label) {
  Wait-For $label {
    $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty, $label)
    $main.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
  } 2
}

function Verify-AgainstNormalWindow($target, $shouldStayInFront, $screenshot = '') {
  $handle = [IntPtr]$target.Current.NativeWindowHandle
  $bounds = Client-Bounds $target
  $x = [int](($bounds.Left + $bounds.Right) / 2)
  $y = [int](($bounds.Top + $bounds.Bottom) / 2)
  $other = [System.Windows.Forms.Form]::new()
  try {
    $other.Text = 'Other application'
    $other.StartPosition = 'Manual'
    $other.Location = [Drawing.Point]::new(($x - 65), ($y - 65))
    $other.ClientSize = [Drawing.Size]::new(130, 130)
    $other.BackColor = [Drawing.Color]::SteelBlue
    $other.Show()
    $null = [ShimmerMouse]::SetWindowPos($other.Handle, [IntPtr]::Zero, 0, 0, 0, 0, 3)
    $other.Activate()
    [System.Windows.Forms.Application]::DoEvents()
    if ($shouldStayInFront) {
      if (![ShimmerMouse]::WorkspaceInFront($handle, $x, $y)) {
        throw "A normal application covered the pinned $($target.Current.Name) window."
      }
      if ($screenshot) { Save-Screenshot $target $screenshot }
    } elseif (![ShimmerMouse]::WorkspaceInFront($other.Handle, $x, $y)) {
      throw "The normal application could not cover the unpinned workspace."
    }
  } finally {
    $other.Close()
    $other.Dispose()
    [System.Windows.Forms.Application]::DoEvents()
  }
}

function Verify-AgainstExplorer($target, $shouldStayInFront) {
  $targetHandle = [IntPtr]$target.Current.NativeWindowHandle
  $bounds = Client-Bounds $target
  $x = [int](($bounds.Left + $bounds.Right) / 2)
  $y = [int](($bounds.Top + $bounds.Bottom) / 2)
  $directory = Join-Path $env:RUNNER_TEMP ('ShimmerPinProbe-' + [Guid]::NewGuid().ToString('N'))
  $null = New-Item -Path $directory -ItemType Directory
  $shell = New-Object -ComObject Shell.Application
  $explorer = $null
  try {
    $shell.Explore($directory)
    $explorer = Wait-For "separate File Explorer window" {
      foreach ($opened in $shell.Windows()) {
        try {
          if ($opened.Document.Folder.Self.Path -eq $directory) { return $opened }
        } catch {}
      }
    }
    $handle = [IntPtr][long]$explorer.HWND
    $area = [System.Windows.Forms.Screen]::FromHandle($targetHandle).WorkingArea
    $left = [Math]::Max($area.Left, $x - 230)
    $top = [Math]::Max($area.Top, $y - 170)
    if (![ShimmerMouse]::SetWindowPos($handle, [IntPtr]::Zero, $left, $top, 490, 350, 0)) {
      throw "Unable to position File Explorer."
    }
    $null = Wait-For "expected z-order between Shimmer and File Explorer" {
      $front = if ($shouldStayInFront) { $targetHandle } else { $handle }
      [ShimmerMouse]::WorkspaceInFront($front, $x, $y)
    } 6
    Write-Host "File Explorer overlap check for $($target.Current.Name), pinned=$shouldStayInFront passed."
  } finally {
    if ($explorer) { try { $explorer.Quit() } catch {} }
  }
}

function Verify-ReleaseFixes($main, $process) {
  Click $main "录音"
  $recordingButton = Element $main "展开 录音 *"
  $title = $recordingButton.Current.Name.Substring(3)
  Click-Node $recordingButton
  Click $main "播放原录音"
  $null = Element $main "暂停播放"
  Start-Sleep -Milliseconds 1600
  Save-Screenshot $main 'windows-legacy-recording-playback'
  $heading = Element $main $title
  $bounds = $heading.Current.BoundingRectangle
  $null = [ShimmerMouse]::SetCursorPos([int]($bounds.Left + $bounds.Width / 2), [int]($bounds.Top + $bounds.Height / 2))
  for ($count = 0; $count -lt 2; $count++) {
    [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
  }
  $null = Element $main "录音标题"
  [System.Windows.Forms.SendKeys]::SendWait("Windows recording renamed{ENTER}")
  $null = Wait-For "saved recording title in the original recording metadata" {
    $indexPath = Join-Path $manifest.Directory.FullName 'recordings-index/bdb2f061-4b39-413c-a981-20200abbccdd.json'
    (Get-Content -LiteralPath $indexPath -Raw -Encoding UTF8 | ConvertFrom-Json).title -eq "Windows recording renamed"
  }
  Save-Screenshot $main 'windows-recording-renamed'
  Click $main "笔记"
  Click $main "新建笔记"
  Type-Text $main "笔记标题" "Clipboard check"
  $pictureFile = Join-Path $env:RUNNER_TEMP 'windows-legacy-recording-playback.png'
  $picture = [System.Drawing.Bitmap]::FromFile($pictureFile)
  $png = [System.IO.MemoryStream]::new([System.IO.File]::ReadAllBytes($pictureFile))
  try {
    $formats = [System.Windows.Forms.DataObject]::new()
    $formats.SetImage($picture)
    $formats.SetData('PNG', $false, $png)
    [System.Windows.Forms.Clipboard]::SetDataObject($formats, $true, 5, 100)
    Click $main "笔记正文"
    [System.Windows.Forms.SendKeys]::SendWait("Clipboard sample {ENTER}^v")
    $image = Wait-For "pasted image in the note editor" {
      $main.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -match '^图片-.+\.png$' } | Select-Object -First 1
    }
    [System.Windows.Forms.SendKeys]::SendWait("^s")
    [System.Windows.Forms.Clipboard]::Clear()
    Right-Click-Node $image
    $null = Element $main "复制图片"
    Save-Screenshot $main 'windows-note-image-copy'
    Click $main "复制图片"
    $null = Wait-For "image pixels copied to Windows clipboard" {
      $copied = [System.Windows.Forms.Clipboard]::GetImage()
      if ($copied) {
        try { $copied.Width -eq $picture.Width -and $copied.Height -eq $picture.Height }
        finally { $copied.Dispose() }
      }
    }
    Write-Host "The note thumbnail copied image pixels to the Windows clipboard."
  } finally { $picture.Dispose(); $png.Dispose() }
  Click $main "收起卡片"
  Click $main "展开 Floating resize check"
  Click $main "置顶浮贴"
  $float = Window-Of $process '闪念浮贴'
  $null = Element $float "收回浮贴"
  Verify-AgainstNormalWindow $float $true 'windows-float-pinned'
  Verify-AgainstExplorer $float $true
  Write-Host "The floating card stayed in front of a separate normal window."
  $floatHandle = [IntPtr]$float.Current.NativeWindowHandle
  $floatArea = [System.Windows.Forms.Screen]::FromHandle($floatHandle).WorkingArea
  # Give the smoke test room to drag in both directions on small CI monitors.
  if (![ShimmerMouse]::SetWindowPos($floatHandle, [IntPtr](-1), ($floatArea.Left + 110), ($floatArea.Top + 90), 0, 0, 17)) {
    throw "Could not position the floating card for the resize test."
  }
  Start-Sleep -Milliseconds 250
  $before = Client-Bounds $float
  $x = $before.Right - 6
  $y = $before.Bottom - 6
  $null = [ShimmerMouse]::SetCursorPos($x, $y)
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 180
  for ($i = 1; $i -le 6; $i++) {
    $null = [ShimmerMouse]::SetCursorPos(($x + 9 * $i), ($y + 7 * $i))
    Start-Sleep -Milliseconds 50
  }
  [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  $null = Wait-For "floating card grew via corner drag" {
    $bounds = Client-Bounds $float
    $bounds.Right -gt $before.Right + 25 -and $bounds.Bottom -gt $before.Bottom + 20
  } 8
  $before = Client-Bounds $float
  $x = $before.Left + 3
  $y = [int](($before.Top + $before.Bottom) / 2)
  $null = [ShimmerMouse]::SetCursorPos($x, $y)
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 180
  for ($i = 1; $i -le 6; $i++) {
    $null = [ShimmerMouse]::SetCursorPos(($x - 9 * $i), $y)
    Start-Sleep -Milliseconds 50
  }
  [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  $null = Wait-For "floating card grew from the left edge" {
    $bounds = Client-Bounds $float
    $bounds.Left -lt $before.Left - 25
  } 8
  Save-Screenshot $float 'windows-float-resized'
  Write-Host "The floating card grew via both bottom-right and left-edge drags."
  Click $float "收回浮贴"
  Hide-MainToTray $main
  Verify-TrayExit $main $process
}

function Verify-ImageAndRail($main, $process, $manifest) {
  $handle = [IntPtr]$main.Current.NativeWindowHandle
  $railLabel = "打开贴边卡片 Viewer fixture"
  $null = Wait-For "fixture is pinned before maximizing" { Find-VisibleNamed $main $railLabel }
  $before = Client-Bounds $main
  for ($i = 0; $i -lt 3; $i++) {
    $button = Element $main "最大化"
    Click-Node $button
    $null = Wait-For "workspace maximized with its rail hidden" {
      [ShimmerMouse]::IsZoomed($handle) -and !(Find-VisibleNamed $main $railLabel)
    } 8
    for ($sample = 0; $sample -lt 5; $sample++) {
      if (Find-VisibleNamed $main $railLabel) { throw "The rail reappeared over a maximized workspace." }
      Start-Sleep -Milliseconds 25
    }
    Click $main "还原"
    $null = Wait-For "workspace restored with the same pinned card" {
      ![ShimmerMouse]::IsZoomed($handle) -and (Find-VisibleNamed $main $railLabel)
    } 8
  }
  Write-Host "Three maximize and restore cycles kept the edge rail hidden while maximized and restored the same pin."
  Click $main "笔记"
  Click $main "展开 Viewer fixture"
  Click $main "笔记正文"
  [System.Windows.Forms.SendKeys]::SendWait("VIEWER_DRAFT ")
  $null = Wait-For "note draft is dirty" { Find-VisibleNamed $main "未保存*" }
  $thumbnail = Element $main "Viewer fixture image.png"
  $rect = $thumbnail.Current.BoundingRectangle
  $null = [ShimmerMouse]::SetCursorPos([int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))
  for ($click = 0; $click -lt 2; $click++) {
    [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
  }
  $viewer = Window-Of $process "闪念图片预览"
  $null = Element $viewer "关闭图片预览"
  $viewerHandle = [IntPtr]$viewer.Current.NativeWindowHandle
  $screen = [System.Windows.Forms.Screen]::FromHandle($viewerHandle).Bounds
  $viewerBounds = $viewer.Current.BoundingRectangle
  if ($viewerBounds.Width -lt $screen.Width - 4 -or $viewerBounds.Height -lt $screen.Height - 4) {
    throw "The note viewer did not cover its monitor ($viewerBounds, $screen)."
  }
  Save-Screenshot $viewer 'windows-note-fullscreen-preview'
  [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
  $null = Wait-For "Escape closes only the fullscreen viewer" {
    [ShimmerMouse]::FindProductWindow($process.Id, "闪念图片预览") -eq [IntPtr]::Zero
  }
  $null = Wait-For "draft remains unsaved after Esc" { Find-VisibleNamed $main "未保存*" }
  $after = Client-Bounds $main
  if ($after.Left -ne $before.Left -or $after.Right -ne $before.Right -or $after.Bottom -ne $before.Bottom) {
    throw "The main workspace geometry changed after viewing an image."
  }
  [System.Windows.Forms.SendKeys]::SendWait("^s")
  $null = Wait-For "draft saves after fullscreen preview closes" {
    (Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8) -match "VIEWER.DRAFT"
  }
  Write-Host "Double-click opened the image fullscreen; Escape preserved the note draft and workspace geometry."
}

function Press-ShowDesktop {
  [ShimmerMouse]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
  [ShimmerMouse]::keybd_event(0x44, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 85
  [ShimmerMouse]::keybd_event(0x44, 0, 2, [UIntPtr]::Zero)
  [ShimmerMouse]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
}

function Verify-PinnedShowDesktop($main) {
  $handle = [IntPtr]$main.Current.NativeWindowHandle
  if ([ShimmerMouse]::IsZoomed($handle)) {
    Click $main "还原"
    $null = Wait-For "main workspace restored" { ![ShimmerMouse]::IsZoomed($handle) }
  }
  $work = [System.Windows.Forms.Screen]::FromHandle($handle).WorkingArea
  $outer = [ShimmerMouse+Rect]::new()
  $null = [ShimmerMouse]::GetWindowRect($handle, [ref]$outer)
  $width = [Math]::Min($outer.Right - $outer.Left, $work.Width - 80)
  $height = [Math]::Min($outer.Bottom - $outer.Top, $work.Height - 80)
  $left = $work.Left + [int](($work.Width - $width) / 2)
  $top = $work.Top + 40
  if (![ShimmerMouse]::SetWindowPos($handle, [IntPtr]::Zero, $left, $top, $width, $height, 20)) {
    throw "Could not position the workspace for the pinned desktop check."
  }
  Start-Sleep -Milliseconds 450
  [void][ShimmerMouse]::EnableWindowAnimations()
  $area = Client-Bounds $main
  $x = [int](($area.Left + $area.Right) / 2)
  $y = [int](($area.Top + $area.Bottom) / 2)
  Verify-AgainstNormalWindow $main $false
  Invoke-PinControl $main "置顶窗口" "取消置顶"
  Verify-AgainstNormalWindow $main $true
  $pinnedBounds = [ShimmerMouse+Rect]::new()
  if (![ShimmerMouse]::GetWindowRect($handle, [ref]$pinnedBounds)) { throw "Could not measure the pinned workspace." }
  for ($press = 1; $press -le 4; $press++) {
    [ShimmerMouse]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
    [ShimmerMouse]::keybd_event(0x44, 0, 0, [UIntPtr]::Zero)
    $released = $false
    try {
      $watch = [Diagnostics.Stopwatch]::StartNew()
      while ($watch.ElapsedMilliseconds -lt 750) {
        if (!$released -and $watch.ElapsedMilliseconds -ge 85) {
          [ShimmerMouse]::keybd_event(0x44, 0, 2, [UIntPtr]::Zero)
          [ShimmerMouse]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
          $released = $true
        }
        $minimized = [ShimmerMouse]::IsIconic($handle)
        $visible = [ShimmerMouse]::IsWindowVisible($handle)
        $inFront = [ShimmerMouse]::WorkspaceInFront($handle, $x, $y)
        $currentBounds = [ShimmerMouse+Rect]::new()
        $sameBounds = [ShimmerMouse]::GetWindowRect($handle, [ref]$currentBounds) -and
          $pinnedBounds.Left -eq $currentBounds.Left -and $pinnedBounds.Top -eq $currentBounds.Top -and
          $pinnedBounds.Right -eq $currentBounds.Right -and $pinnedBounds.Bottom -eq $currentBounds.Bottom
        if ($minimized -or !$visible -or !$inFront -or !$sameBounds) {
          throw "Pinned Win+D press ${press}: minimized=$minimized visible=$visible foreground-at-center=$inFront unchanged-bounds=$sameBounds after $($watch.ElapsedMilliseconds) ms."
        }
        Start-Sleep -Milliseconds 10
      }
    } finally {
      if (!$released) {
        [ShimmerMouse]::keybd_event(0x44, 0, 2, [UIntPtr]::Zero)
        [ShimmerMouse]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
      }
    }
  }
  Write-Host "Four consecutive Win+D presses preserved the pinned window's visibility, foreground position and bounds."
  Save-Screenshot $main 'windows-pinned-show-desktop'
  Click $main "取消置顶"
  $null = Wait-For "pin can be switched off after consecutive Win+D presses" { Find-VisibleNamed $main "置顶窗口" } 5
  Press-ShowDesktop
  $null = Wait-For "Win+D hides the unpinned workspace" {
    [ShimmerMouse]::IsIconic($handle) -or ![ShimmerMouse]::IsWindowVisible($handle)
  } 5
  Press-ShowDesktop
  $null = Wait-For "Win+D restores the unpinned workspace" {
    ![ShimmerMouse]::IsIconic($handle) -and [ShimmerMouse]::IsWindowVisible($handle)
  } 5
  Write-Host "Pinned workspace stayed in front on four consecutive Win+D presses, and unpinned workspace hid and restored."
}

function Verify-WorkspaceGeometry($main) {
  $handle = [IntPtr]$main.Current.NativeWindowHandle
  $area = [System.Windows.Forms.Screen]::FromHandle($handle).WorkingArea
  $outer = [ShimmerMouse+Rect]::new()
  $null = [ShimmerMouse]::GetWindowRect($handle, [ref]$outer)
  $width = $outer.Right - $outer.Left
  $height = [Math]::Min(($outer.Bottom - $outer.Top), ($area.Height - 100))
  $x = $area.Left + [int](($area.Width - $width) / 2)
  $y = $area.Top + 50
  if (![ShimmerMouse]::SetWindowPos($handle, [IntPtr]::Zero, $x, $y, $width, $height, 16)) {
    throw "Could not position workspace for the resize test."
  }
  Start-Sleep -Milliseconds 550
  $b = Client-Bounds $main
  if ([ShimmerMouse]::WindowRegionContains($handle, ($b.Left + 1), ($b.Top + 1)) -or
      [ShimmerMouse]::WindowRegionContains($handle, ($b.Right - 2), ($b.Top + 1)) -or
      [ShimmerMouse]::WindowRegionContains($handle, ($b.Left + 1), ($b.Bottom - 2)) -or
      [ShimmerMouse]::WindowRegionContains($handle, ($b.Right - 2), ($b.Bottom - 2))) {
    throw "The restored main window has a square corner in its native region."
  }
  Save-Screenshot $main 'windows-rounded-workspace'
  foreach ($edge in @('Right', 'Left', 'Bottom')) {
    $b = Client-Bounds $main
    $x = [int](($b.Left + $b.Right) / 2)
    $y = [int](($b.Top + $b.Bottom) / 2)
    $dx = 0; $dy = 0
    if ($edge -eq 'Right') { $x = $b.Right - 4; $dx = 6 }
    if ($edge -eq 'Left') { $x = $b.Left + 4; $dx = -6 }
    if ($edge -eq 'Bottom') { $y = $b.Bottom - 4; $dy = -6 }
    $null = [ShimmerMouse]::SetCursorPos($x, $y)
    [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 175
    try {
      for ($i = 1; $i -le 7; $i++) {
        $null = [ShimmerMouse]::SetCursorPos(($x + $i * $dx), ($y + $i * $dy))
        Start-Sleep -Milliseconds 45
      }
    } finally { [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
    $null = Wait-For "resized main window $edge edge" {
      $after = Client-Bounds $main
      [Math]::Abs($after.$edge - $b.$edge) -gt 22
    } 5
  }
  Write-Host "The restored workspace preserved all four round corners and resized from the left, right and bottom."
  Click $main "最大化"
  $null = Wait-For "workspace covers monitor work area with no side gutter" {
    [ShimmerMouse]::IsZoomed($handle) -and
      [ShimmerMouse]::WindowRegionContains($handle, ($area.Left + 3), ($area.Top + 35)) -and
      [ShimmerMouse]::WindowRegionContains($handle, ($area.Right - 4), ($area.Top + 35))
  } 8
  Save-Screenshot $main 'windows-maximized-workspace'
  Click $main "还原"
  $null = Wait-For "main workspace restored" { ![ShimmerMouse]::IsZoomed($handle) }
  Press-ShowDesktop
  $null = Wait-For "Win+D hides the unpinned workspace" {
    [ShimmerMouse]::IsIconic($handle) -or ![ShimmerMouse]::IsWindowVisible($handle)
  } 5
  Press-ShowDesktop
  $null = Wait-For "Win+D restores the workspace" {
    ![ShimmerMouse]::IsIconic($handle) -and [ShimmerMouse]::IsWindowVisible($handle)
  } 5
  Verify-AgainstNormalWindow $main $false
  Verify-AgainstExplorer $main $false
  Invoke-PinControl $main "置顶窗口" "取消置顶"
  Verify-AgainstNormalWindow $main $true 'windows-workspace-pinned'
  Verify-AgainstExplorer $main $true
  Invoke-PinControl $main "取消置顶" "置顶窗口"
  Verify-AgainstNormalWindow $main $false
  Invoke-PinControl $main "置顶窗口" "取消置顶"
  Write-Host "A normal window covered the unpinned workspace, and stayed behind the workspace while it was pinned."
}

function Verify-WorkspaceTransitions($main, $process, $Title) {
  $mainHandle = [IntPtr]$main.Current.NativeWindowHandle
  if ([ShimmerMouse]::FindProductWindow($process.Id, "闪念贴边条") -ne [IntPtr]::Zero) {
    throw "The strip is a separate top-level window."
  }
  Move-ToInterior $main ([System.Windows.Forms.Screen]::FromHandle($mainHandle).WorkingArea)
  Write-Host ("Enable system window animations: " + [ShimmerMouse]::EnableWindowAnimations())
  Click-ForTransition (Element $main "最大化") "maximize"
  $null = Wait-For "main maximized" { [ShimmerMouse]::IsZoomed($mainHandle) }
  $null = Element $main "打开贴边卡片 $Title"
  Save-Screenshot $main 'windows-maximized-strip'
  Click-ForTransition (Element $main "还原") "restore-maximized"
  $null = Wait-For "main restored" { ![ShimmerMouse]::IsZoomed($mainHandle) }
  $null = Element $main "打开贴边卡片 $Title"
  $taskbarHandle = [ShimmerMouse]::FindWindow("Shell_TrayWnd", $null)
  $taskbar = [Windows.Automation.AutomationElement]::FromHandle($taskbarHandle)
  $taskButton = Wait-For "Shimmer taskbar button" {
    $taskbar.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
      Where-Object { $_.Current.Name -match '闪念' -and $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and !$_.Current.IsOffscreen } |
      Select-Object -First 1
  }
  $panelBefore = Client-Bounds $main
  $stripBefore = (Element $main "打开贴边卡片 $Title").Current.BoundingRectangle
  $leftBefore = $stripBefore.Right -le ($panelBefore.Left + 4)
  Click-ForTransition $taskButton "taskbar-minimize"
  $null = Wait-For "workspace minimized" { [ShimmerMouse]::IsIconic($mainHandle) }
  Click-ForTransition $taskButton "taskbar-restore"
  $null = Wait-For "workspace restored" { ![ShimmerMouse]::IsIconic($mainHandle) }
  $panelAfter = Client-Bounds $main
  $stripAfter = (Element $main "打开贴边卡片 $Title").Current.BoundingRectangle
  if (($stripAfter.Right -le ($panelAfter.Left + 4)) -ne $leftBefore) {
    throw "The strip switched sides on taskbar restore."
  }
  Click-ForTransition (Element $main "最小化") "titlebar-minimize"
  $null = Wait-For "titlebar minimized" { [ShimmerMouse]::IsIconic($mainHandle) }
  Click-ForTransition $taskButton "titlebar-restore"
  $null = Wait-For "titlebar restored" { ![ShimmerMouse]::IsIconic($mainHandle) }
  $null = Element $main "打开贴边卡片 $Title"
  Write-Host "The strip stayed on its side during taskbar restore and shared the main window across both minimize controls, maximize and restore."
}

function Verify-GlobalShortcuts($main, $manifest) {
  foreach ($key in @(0x52,0x53)) {
    if ([ShimmerMouse]::ProbeShortcut($key) -ne 1409) { throw "Expected Shimmer to hold the recording shortcut for key $key." }
  }
  $handle = [IntPtr]$main.Current.NativeWindowHandle
  $other = [System.Windows.Forms.Form]::new()
  try {
    $other.Text = 'Foreground shortcut test window'
    $other.Show()
    function Background-Key($combination) {
      $other.Activate()
      [System.Windows.Forms.Application]::DoEvents()
      $null = Wait-For "another app has keyboard focus" { [ShimmerMouse]::GetForegroundWindow() -eq $other.Handle } 5
      [System.Windows.Forms.SendKeys]::SendWait($combination)
    }
    Background-Key '^%b'
    $null = Wait-For "global new memo opens the memo editor" {
      (Find-VisibleNamed $main '便签标题') -and [ShimmerMouse]::GetForegroundWindow() -eq $handle
    }
    Background-Key '^%n'
    $null = Wait-For "global new note opens the note editor" { Find-VisibleNamed $main '笔记标题' }
    Background-Key '^%f'
    $null = Wait-For "global search opens from another app" {
      $editType = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
      $main.FindAll([Windows.Automation.TreeScope]::Descendants, $editType) |
        Where-Object { $_.Current.Name -eq '全局搜索' -and !$_.Current.IsOffscreen } | Select-Object -First 1
    }
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
    Background-Key '^%m'
    $null = Wait-For "global minimize" { [ShimmerMouse]::IsIconic($handle) }
    Background-Key '^%q'
    $null = Wait-For "global popup restores the main window" {
      ![ShimmerMouse]::IsIconic($handle) -and [ShimmerMouse]::GetForegroundWindow() -eq $handle
    }
    [System.Windows.Forms.SendKeys]::SendWait('^%q')
    $null = Wait-For "global popup hides the foreground workspace" { ![ShimmerMouse]::IsWindowVisible($handle) }
    Background-Key '^%q'
    $null = Wait-For "global popup restores the hidden workspace" {
      [ShimmerMouse]::IsWindowVisible($handle) -and [ShimmerMouse]::GetForegroundWindow() -eq $handle
    }

    node scripts/provision-recording-test.cjs
    $audioProvisioned = $LASTEXITCODE -eq 0
    $global:LASTEXITCODE = 0
    Background-Key '^%r'
    $null = Wait-For "global recording key switches the workspace to recording" {
      Find-VisibleNamed $main '开始录音（点一下直接开录，再按暂停 / 继续）'
    }
    if (!$audioProvisioned) {
      Write-Warning 'Windows confirmed both recording hotkey registrations and the start key reached the recording screen. This runner could not provision a microphone for the audio lifecycle.'
      return
    }
    $audio = Wait-For "global recording starts or reports a microphone error" {
      if (Find-VisibleNamed $main '暂停') { return 'recording' }
      foreach ($message in @('当前 WebView 无法访问麦克风*', '麦克风访问被拒绝*', '找不到所选麦克风*', '麦克风暂时无法读取*')) {
        $errorNode = Find-VisibleNamed $main $message
        if ($errorNode) { return $errorNode.Current.Name }
      }
    } 25
    if ($audio -ne 'recording') {
      Write-Warning "Windows confirmed registration of both recording shortcuts and delivery of the start key. Audio capture was unavailable in this runner: $audio"
      return
    }
    Background-Key '^%r'
    $null = Wait-For "global recording pauses" { Find-VisibleNamed $main '继续' }
    Background-Key '^%r'
    $null = Wait-For "global recording resumes" { Find-VisibleNamed $main '暂停' }
    Start-Sleep -Milliseconds 1200
    Background-Key '^%s'
    $null = Wait-For "global recording stops and saves" {
      Get-ChildItem -LiteralPath (Join-Path $manifest.Directory.FullName 'recordings') -File -ErrorAction SilentlyContinue | Select-Object -First 1
    } 25
    Write-Host 'All seven registered Windows shortcuts responded while another window had focus.'
  } finally {
    $other.Close()
    $other.Dispose()
  }
}

$app = Join-Path $env:ProgramFiles '闪念\shimmer.exe'
$captureArgs = '--force-renderer-accessibility --remote-debugging-port=19346 --use-fake-device-for-media-stream --use-fake-ui-for-media-stream'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $captureArgs
$webviewPolicy = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments')
forEach ($appId in @('com.shimmer.app', 'shimmer.exe', '*')) {
  $webviewPolicy.SetValue($appId, $captureArgs, [Microsoft.Win32.RegistryValueKind]::String)
}
$webviewPolicy.Dispose()
$fixture = Start-Process node -ArgumentList 'scripts/recording-model-fixture.cjs' -PassThru
try {
  $null = Wait-For "local model fixture" { (Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:19345/health').StatusCode -eq 200 }
} catch {
  Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue
  throw
}
# The CI desktop is disposable. Exercise delivery with the same notification
# permissions a signed-in user explicitly enables in Windows settings.
$currentUserRegistry = [Microsoft.Win32.Registry]::CurrentUser
$toastPolicy = $currentUserRegistry.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\PushNotifications')
$toastPolicy.SetValue('ToastEnabled', 1, [Microsoft.Win32.RegistryValueKind]::DWord)
$toastPolicy.Dispose()
$shimmerToastSettings = $currentUserRegistry.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\com.shimmer.app')
foreach ($name in @('Enabled', 'ShowBanner', 'ShowInActionCenter')) {
  $shimmerToastSettings.SetValue($name, 1, [Microsoft.Win32.RegistryValueKind]::DWord)
}
$shimmerToastSettings.Dispose()
$env:SHIMMER_REMINDER_TEST_LOG = Join-Path $env:RUNNER_TEMP 'shimmer-reminder-test.log'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:RUNNER_TEMP 'shimmer-uia-profile'
$interfaceError = $null
try {
if ($env:SHIMMER_VERIFY_GLOBAL_SHORTCUTS -eq '1') {
  foreach ($key in @(0x52,0x53)) {
    if ([ShimmerMouse]::ProbeShortcut($key) -ne 0) { throw "Recording shortcut for key $key was already occupied before Shimmer launched." }
  }
}
$process = Start-Process -FilePath $app -PassThru
try {
  $main = Window-Of $process "闪念 Shimmer" 60
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
    Write-Host "Allowing extra time for the emulated WebView2 welcome screen."
    try {
      $null = Wait-For "WebView2 welcome document" {
        $welcome = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Document)
        $main.FindFirst([Windows.Automation.TreeScope]::Descendants, $welcome)
      } 75
    } catch {
      try { Save-Screenshot $main 'windows-arm-first-launch' } catch {}
      Get-Process -Name shimmer,msedgewebview2 -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path | Format-Table -AutoSize | Out-String | Write-Host
      throw
    }
    Save-Screenshot $main 'windows-arm-first-launch'
  }
  Click $main "数据存本地*"
  Click $main "新建数据文件夹*"
  $workspaceRoot = Join-Path $env:RUNNER_TEMP "shimmer-account"
  $directoryInput = Wait-For "editable data directory" {
    $edit = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
    $main.FindAll([Windows.Automation.TreeScope]::Descendants, $edit) |
      Where-Object { $_.Current.Name -eq '选择存储位置' } | Select-Object -First 1
  }
  Click-Node $directoryInput
  [System.Windows.Forms.Clipboard]::SetText($workspaceRoot)
  [System.Windows.Forms.SendKeys]::SendWait("^a^v")
  $null = Wait-For "data directory typed by automation" {
    $value = $directoryInput.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
    $value.Current.Value -eq $workspaceRoot
  }
  Click $main "开始使用"
  try {
    $manifest = Wait-For "local account data file" {
      Get-ChildItem -LiteralPath $workspaceRoot -Filter shimmer.json -Recurse -File -ErrorAction SilentlyContinue |
        Select-Object -First 1
    }
  } catch {
    Save-Screenshot $main 'windows-account-setup'
    throw
  }
  if ($env:SHIMMER_VERIFY_GLOBAL_SHORTCUTS -eq '1') {
    Write-Host "Checking seven shortcut bindings on the installed package."
    try { Verify-GlobalShortcuts $main $manifest }
    catch { try { Save-Screenshot $main 'windows-global-shortcuts-failure' } catch {}; throw }
    finally { Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue }
    return
  }
  if ($env:SHIMMER_VERIFY_IMAGE_VIEWER -eq '1') {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(9000)) { throw "Shimmer failed to exit before seeding the image fixture." }
    $data = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    $png = [System.Drawing.Bitmap]::new(120, 80)
    $stream = [System.IO.MemoryStream]::new()
    try {
      $graphics = [System.Drawing.Graphics]::FromImage($png)
      $graphics.Clear([System.Drawing.Color]::CornflowerBlue)
      $graphics.Dispose()
      $png.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      $source = [Convert]::ToBase64String($stream.ToArray())
    } finally { $stream.Dispose(); $png.Dispose() }
    $data.cards = @(@{
      id = 'ef6717aa-3c18-4bc5-9318-f6ecaf607780'; kind = 'notes'; title = 'Viewer fixture'; pinned = $true
      body = '<p>Draft test</p><p><span data-note-image data-name="Viewer fixture image.png" data-source="data:image/png;base64,' + $source + '"></span></p>'
      lines = @(); tags = @(); createdAt = 1796866759250; updatedAt = 1796866759250
    })
    [System.IO.File]::WriteAllText($manifest.FullName, ($data | ConvertTo-Json -Depth 24), [Text.UTF8Encoding]::new($false))
    $process = Start-Process -FilePath $app -PassThru
    $main = Window-Of $process "闪念 Shimmer"
    try { Verify-ImageAndRail $main $process $manifest }
    catch { try { Save-Screenshot $main 'windows-image-rail-failure' } catch {}; throw }
    finally { Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue }
    return
  }
  if ($env:SHIMMER_VERIFY_PINNED_DESKTOP -eq '1') {
    try {
      Verify-PinnedShowDesktop $main
    } catch {
      try { Save-Screenshot $main 'windows-pinned-show-desktop-failure' } catch {}
      throw
    } finally { Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue }
    return
  }
  if ($env:SHIMMER_VERIFY_RELEASE_FIXES -eq '1') {
    $clipId = 'bdb2f061-4b39-413c-a981-20200abbccdd'
    $index = Join-Path $manifest.Directory.FullName 'recordings-index'
    $recordings = Join-Path $manifest.Directory.FullName 'recordings'
    $null = New-Item -ItemType Directory -Path $index, $recordings -Force
    Copy-Item 'scripts/fixtures/recording-v020.webm' (Join-Path $recordings 'fixture.webm')
    @{
      id = $clipId; duration = 8000; createdAt = 1796866759250
      path = 'recordings/fixture.webm'; deleted = $false; transcribeFailed = $false
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $index "$clipId.json") -Encoding ASCII
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(9000)) { throw "Shimmer failed to exit before legacy recording verification." }
    $data = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    $data.cards = @($data.cards) + @(@{
      id = 'ef6717aa-3c18-4bc5-9318-f6ecaf607780'; kind = 'notes'; title = 'Floating resize check'
      body = '<p>A saved note for the floating resize check.</p>'; lines = @(); tags = @()
      createdAt = 1796866759250; updatedAt = 1796866759250
    })
    [System.IO.File]::WriteAllText($manifest.FullName, ($data | ConvertTo-Json -Depth 24), [Text.UTF8Encoding]::new($false))
    $process = Start-Process -FilePath $app -PassThru
    $main = Window-Of $process "闪念 Shimmer"
    try {
      Verify-WorkspaceGeometry $main
      Verify-ReleaseFixes $main $process
    } catch {
      $failure = $_
      try { Save-Screenshot $main 'windows-release-fixes-failure' } catch {}
      if (!$process.HasExited) {
        try {
          Hide-MainToTray $main
          Verify-TrayExit $main $process
        } catch { Write-Warning $_ }
      }
      throw $failure
    }
    Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue
    return
  }
  Type-Text $main "便签标题" "Shimmer Windows memo"
  Type-Text $main "清单第 1 行" "Restart proof"
  if ($env:SHIMMER_VERIFY_TRANSITIONS_ONLY -eq '1') {
    Click $main "收起卡片"
    Click $main "展开 Shimmer Windows memo"
    Click $main "贴边"
    $null = Element $main "打开贴边卡片 Shimmer Windows memo"
    Verify-WorkspaceTransitions $main $process "Shimmer Windows memo"
    Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue
    return
  }
  Click $main "收起卡片"
  Click $main "导出便签"
  $savePath = Join-Path $env:RUNNER_TEMP "shimmer-selected.md"
  $check = Wait-For "export selection checkbox" {
    $main.FindAll([Windows.Automation.TreeScope]::Descendants,
      (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::CheckBox))) |
      Where-Object { $_.Current.BoundingRectangle.Width -gt 0 -and !$_.Current.IsOffscreen } |
      Select-Object -First 1
  }
  Click-Node $check
  Click $main "导出选中"
  $saveDialog = Window-Of $process "导出便签"
  Save-Screenshot $saveDialog 'windows-export-save-as'
  [System.Windows.Forms.Clipboard]::SetText($savePath)
  [System.Windows.Forms.SendKeys]::SendWait("^a^v{ENTER}")
  $null = Wait-For "native contents exported" {
    (Test-Path $savePath) -and ((Get-Content $savePath -Raw -Encoding UTF8) -match "Restart proof")
  }
  Write-Host "Selected content was saved through the native Windows Save As dialog."
  Click $main "导出便签"
  Click $main "导出全部"
  $null = Window-Of $process "导出便签"
  $allPath = Join-Path $env:RUNNER_TEMP "shimmer-all.md"
  [System.Windows.Forms.Clipboard]::SetText($allPath)
  [System.Windows.Forms.SendKeys]::SendWait("^a^v{ENTER}")
  $null = Wait-For "all contents exported" {
    (Test-Path $allPath) -and ((Get-Content $allPath -Raw -Encoding UTF8) -match "Restart proof")
  }
  Write-Host "Export All saved the list through the native Windows Save As dialog."
  $modelError = $null
  try {
    Click $main "设置"
    Click $main "转写引擎*"
    Type-Text $main "API 地址" "http://127.0.0.1:19345/v1"
    Click-Node (Element $main "模型 ID")
    [System.Windows.Forms.SendKeys]::SendWait("^atest-asr")
    Type-Text $main "API Key" "shimmer-test-key"
    Click $main "测试连接"
    $null = Element $main "连接成功 · Connection voice sample received"
    Save-Screenshot $main 'windows-asr-connection'
    Click $main "转写引擎*"
    Click $main "摘要引擎*"
    Type-Text $main "API 地址" "http://127.0.0.1:19345/v1"
    Type-Text $main "API Key" "shimmer-test-key"
    Click $main "测试连接"
    $null = Element $main "连接成功 · Shimmer recording summary"
    Write-Host "The installed app saved credentials and both model settings tested through HTTP."
  } catch {
    $modelError = $_
    Write-Host ("Model checks failed: " + $_.Exception.Message)
    try { Save-Screenshot $main 'windows-model-test-failure' } catch {}
  } finally {
    Click $main "设置"
  }
  $recordingError = $null
  try {
    node scripts/provision-recording-test.cjs
    if ($LASTEXITCODE -ne 0) { Write-Host "DevTools permission was unavailable; trying the microphone with runner policy." }
    Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'" |
      Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object {
        Write-Host ("WebView test switches: audio={0}, debug={1}" -f
          ($_.CommandLine -match '--use-fake-device-for-media-stream'), ($_.CommandLine -match '--remote-debugging-port=19346'))
      }
    $captureDevices = Get-ChildItem -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Capture' -ErrorAction SilentlyContinue |
      Where-Object { (Get-ItemProperty -LiteralPath $_.PSPath -Name DeviceState -ErrorAction SilentlyContinue).DeviceState -eq 1 }
    Write-Host ("Active Windows audio capture endpoints: " + @($captureDevices).Count)
    Click $main "录音"
    $startRecording = Element $main "开始录音*"
    try {
      $startAction = $startRecording.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
      $startAction.Toggle()
    } catch { Click-Node $startRecording }
    Start-Sleep -Milliseconds 300
    try { Save-Screenshot $main 'windows-recording-start' } catch {}
    try { $null = Element $main "暂停" } catch {
      Save-Screenshot $main 'windows-recording-start-failure'
      $main.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -match '录音|音频|麦克风|WebM|桌面版' } |
        ForEach-Object { Write-Host "Recording surface: $($_.Current.Name)" }
      throw
    }
    Start-Sleep -Milliseconds 400
    Click $main "暂停"
    $null = Element $main "继续"
    Click $main "继续"
    Start-Sleep -Milliseconds 800
    Click $main "停止"
    $recordingIndex = Join-Path $manifest.Directory.FullName 'recordings-index'
    $recorded = Wait-For "saved WebM recording" {
      $metadata = Get-ChildItem -LiteralPath $recordingIndex -Filter '*.json' -File -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($metadata) {
        $row = Get-Content -LiteralPath $metadata.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        $audioFile = if ([IO.Path]::IsPathRooted($row.path)) { $row.path } else { Join-Path $manifest.Directory.FullName $row.path }
        if ((Test-Path -LiteralPath $audioFile) -and (Get-Item -LiteralPath $audioFile).Length -gt 200) { $metadata }
      }
    }
    $savedRecording = Get-Content -LiteralPath $recorded.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    $audioFile = if ([IO.Path]::IsPathRooted($savedRecording.path)) { $savedRecording.path } else { Join-Path $manifest.Directory.FullName $savedRecording.path }
    $title = Element $main "展开 录音 *"
    Click-Node $title
    Click $main "播放原录音"
    $null = Element $main "暂停播放"
    Save-Screenshot $main 'windows-recording-playback'
    Write-Host "The Windows WebView recorded a test source, saved a playable file, and exposed its player."
    Click $main "设置"
    Click $main "转写引擎*"
    Click-Node (Element $main "模型 ID")
    [System.Windows.Forms.SendKeys]::SendWait("^areject-audio")
    Click $main "设置"
    Click $main "开始转写"
    Click (Window-Of $process "在线转写") "开始转写"
    $null = Wait-For "model error retained the original recording" {
      (Get-Content -LiteralPath $recorded.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).transcribeFailed -and
        (Test-Path -LiteralPath $audioFile)
    }
    Click $main "设置"
    Click $main "转写引擎*"
    Click-Node (Element $main "模型 ID")
    [System.Windows.Forms.SendKeys]::SendWait("^atest-asr")
    Click $main "设置"
    Click $main "重试转写"
    Click (Window-Of $process "在线转写") "开始转写"
    $null = Element $main "Shimmer recording transcript"
    Click $main "生成纪要"
    $null = Element $main "Shimmer recording summary"
    Save-Screenshot $main 'windows-recording-summary'
    Write-Host "Both online model probes called the HTTP service. The original recording survived an injected API error, then transcribed and summarized."
  } catch {
    $recordingError = $_
    Write-Host ("Recording check failed: " + $_.Exception.Message)
    try { Save-Screenshot $main 'windows-recording-check-failure' } catch {}
  }
  Click $main "便签"
  Click $main "展开 Shimmer Windows memo"
  Click $main "贴边"
  $edge = $main
  $null = Element $edge "打开贴边卡片 Shimmer Windows memo"
  Save-Screenshot $edge 'windows-edge'
  Click $main "置顶窗口"
  Click $main "置顶浮贴"
  $float = Window-Of $process '闪念浮贴'
  $null = Element $float "Shimmer Windows memo"
  $null = Element $float "Restart proof"
  $null = Element $edge "打开贴边卡片 Shimmer Windows memo"
  $close = Element $float "收回浮贴"
  $before = $float.Current.BoundingRectangle
  $buttonBounds = $close.Current.BoundingRectangle
  $x = [int]$buttonBounds.Left - 12
  $y = [int]($buttonBounds.Top + $buttonBounds.Height / 2)
  $null = [ShimmerMouse]::SetCursorPos($x, $y)
  [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 300
  for ($i = 1; $i -le 5; $i++) {
    $null = [ShimmerMouse]::SetCursorPos($x - 6 * $i, $y + 4 * $i)
    Start-Sleep -Milliseconds 70
  }
  [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  $null = Wait-For "floating window movement" { [Math]::Abs($float.Current.BoundingRectangle.X - $before.X) -gt 10 }
  Write-Host "The floating window moved on pointer drag."
  Save-Screenshot $float 'windows-floating'
  Click $float "收回浮贴"
  Click $main "取消置顶"
  Click $main "取消贴边"
  Click $main "收起卡片"
  Click $main "笔记"
  Click $main "新建笔记"
  Type-Text $main "笔记标题" "Shimmer Windows note"
  Type-Text $main "笔记正文" "A note survives a restart"
  $clipboardFile = Join-Path $env:RUNNER_TEMP 'windows-edge.png'
  $clipboardImage = [System.Drawing.Bitmap]::FromFile($clipboardFile)
  $clipboardPng = [System.IO.MemoryStream]::new([System.IO.File]::ReadAllBytes($clipboardFile))
  try {
    $formats = [System.Windows.Forms.DataObject]::new()
    $formats.SetImage($clipboardImage)
    $formats.SetData('PNG', $false, $clipboardPng)
    [System.Windows.Forms.Clipboard]::SetDataObject($formats, $true, 5, 100)
    [System.Windows.Forms.SendKeys]::SendWait("^{END}^v")
    $null = Element $main "未保存 · Ctrl+S 保存"
    if ((Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8) -match "Shimmer Windows note") {
      throw "The note was persisted before Ctrl+S."
    }
    [System.Windows.Forms.SendKeys]::SendWait("^s")
    $null = Wait-For "clipboard image persisted in selected folder" {
      $data = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
      $note = $data.cards | Where-Object { $_.title -eq "Shimmer Windows note" } | Select-Object -First 1
      $note.body -match 'data:image/(png|jpeg|gif|webp|bmp);base64,'
    }
    $savedData = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    $savedNote = $savedData.cards | Where-Object { $_.title -eq "Shimmer Windows note" } | Select-Object -First 1
    $imageName = [Net.WebUtility]::HtmlDecode([regex]::Match($savedNote.body, 'data-name="([^"]+)"').Groups[1].Value)
    if (!$imageName) { throw "The persisted note image is missing its display name." }
    Save-Screenshot $main 'windows-note-image'
    Write-Host "The image pasted from the Windows clipboard was saved in the account folder."
  } catch {
    Write-Host ("Persisted note body length: " + $note.body.Length)
    Write-Host ("Clipboard formats: " + [string]::Join(", ", [System.Windows.Forms.Clipboard]::GetDataObject().GetFormats()))
    Save-Screenshot $main 'windows-note-image-failure'
    throw
  } finally {
    $clipboardPng.Dispose()
    $clipboardImage.Dispose()
  }
  Click $main "收起卡片"
} finally {
  if (!$process.HasExited) {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(5000)) { Stop-Process -Id $process.Id -Force }
  }
}

$process = Start-Process -FilePath $app -PassThru
try {
  $main = Window-Of $process "闪念 Shimmer"
  if ($recorded) {
    Click $main "录音"
    $null = Element $main "展开 录音 *"
    Click $main "笔记"
  }
  Click $main "展开 Shimmer Windows note"
  $null = Element $main "笔记正文"
  Click $main "贴边"
  $edge = $main
  $null = Element $edge "打开贴边卡片 Shimmer Windows note"
  Click $main "置顶窗口"
  Click $main "置顶浮贴"
  $float = Window-Of $process '闪念浮贴'
  $null = Element $float "Shimmer Windows note"
  $null = Element $float "A note survives a restart"
  $null = Element $float $imageName
  Save-Screenshot $float 'windows-note-float-image'
  $bounds = Client-Bounds $float
  $null = [ShimmerMouse]::SetCursorPos(($bounds.Left + 8), ($bounds.Bottom - 16))
  for ($click = 0; $click -lt 2; $click++) {
    [ShimmerMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [ShimmerMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 70
  }
  $null = Element $float "浮贴笔记标题"
  Click $float "笔记正文"
  [System.Windows.Forms.SendKeys]::SendWait("^{END}{ENTER}Floating update")
  Start-Sleep -Milliseconds 200
  if ((Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8) -match "Floating update") {
    throw "The floating note persisted without Ctrl+S."
  }
  [System.Windows.Forms.SendKeys]::SendWait("^s")
  $null = Wait-For "floating note Ctrl+S persisted" {
    (Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8) -match "Floating update"
  }
  Save-Screenshot $float 'windows-note-float-saved'
  Write-Host "The independent floating note opened for editing on double-click and saved on Ctrl+S."
  Click $main "便签"
  Click $main "展开 Shimmer Windows memo"
  Click $main "贴边"
  $null = Element $edge "打开贴边卡片 Shimmer Windows memo"
  $null = Element $edge "打开贴边卡片 Shimmer Windows note"
  $null = Element $float "Shimmer Windows note"
  $null = Element $float "A note survives a restart"
  Write-Host "The edge strip showed both saved cards while the floating window kept the selected note."
  Click $float "收回浮贴"
  Click $main "取消置顶"
  Verify-DesktopDrag $main (Element $main "打开贴边卡片 Shimmer Windows note")
  Verify-ScreenDock $main 'left'
  Verify-ScreenDock $main 'right'
  Verify-ScreenDock $main 'top'
  $open = Element $edge "打开贴边卡片 Shimmer Windows memo"
  $rect = $open.Current.BoundingRectangle
  $null = [ShimmerMouse]::SetCursorPos([int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))
  Start-Sleep -Milliseconds 370
  $unpin = Element $edge "取消贴边：Shimmer Windows memo"
  $titleRect = $open.Current.BoundingRectangle
  $unpinRect = $unpin.Current.BoundingRectangle
  $left = [int][Math]::Floor([Math]::Min($titleRect.Left, $unpinRect.Left))
  $top = [int][Math]::Floor([Math]::Min($titleRect.Top, $unpinRect.Top))
  $right = [int][Math]::Ceiling([Math]::Max($titleRect.Right, $unpinRect.Right))
  $bottom = [int][Math]::Ceiling([Math]::Max($titleRect.Bottom, $unpinRect.Bottom))
  if ($right -gt $left -and $bottom -gt $top) {
    $hoverBitmap = [System.Drawing.Bitmap]::new(($right - $left), ($bottom - $top))
    $hoverGraphics = [System.Drawing.Graphics]::FromImage($hoverBitmap)
    try {
      $hoverGraphics.CopyFromScreen($left, $top, 0, 0, $hoverBitmap.Size)
      $hoverBitmap.Save((Join-Path $env:RUNNER_TEMP 'windows-edge-hover.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $hoverGraphics.Dispose()
      $hoverBitmap.Dispose()
    }
  }
  Click-Node $unpin
  $null = Wait-For "unpin persisted after the app can retract again" {
    $data = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    $memo = $data.cards | Where-Object { $_.title -eq "Shimmer Windows memo" } | Select-Object -First 1
    $memo -and !$memo.pinned
  }
  Write-Host "The edge strip removed a pin through its hover close control."
  Verify-WorkspaceTransitions $main $process "Shimmer Windows note"
  $mainHandle = [IntPtr]$main.Current.NativeWindowHandle
  $closeToTray = Element $main "最小化到托盘"
  try {
    # Invoke the app button directly because the CI console can cover the restored window.
    $action = $closeToTray.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $action.Invoke()
    $null = Wait-For "main window and attached strip simultaneously hidden to tray" {
      ![ShimmerMouse]::IsWindowVisible($mainHandle)
    } 6
  } catch {
    Write-Host ("Tray visibility after close click: {0}" -f [ShimmerMouse]::IsWindowVisible($mainHandle))
    Save-Screenshot $main 'windows-tray-failure'
    throw
  }
  Write-Host "Hiding the main window to the tray also hid its strip."
  Write-Host "The installed app opened the attached strip and independent floating windows and recovered saved cards after restart."
} finally {
  if (!$process.HasExited) {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(5000)) { Stop-Process -Id $process.Id -Force }
  }
}

} catch {
  $interfaceError = $_
  Write-Host ("Interface check failed: " + $_.Exception.Message)
  if ($main) { try { Save-Screenshot $main 'windows-interface-failure' } catch {} }
  if (!$manifest -and $env:PROCESSOR_ARCHITECTURE -ne "ARM64") { throw }
}

Stop-Process -Id $fixture.Id -ErrorAction SilentlyContinue
Remove-ItemProperty -Path 'HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments' -Name @('com.shimmer.app', 'shimmer.exe', '*') -ErrorAction SilentlyContinue
if ($env:SHIMMER_VERIFY_GLOBAL_SHORTCUTS -eq '1' -or $env:SHIMMER_VERIFY_PINNED_DESKTOP -eq '1' -or $env:SHIMMER_VERIFY_INTERACTIONS_ONLY -eq '1' -or $env:SHIMMER_VERIFY_RELEASE_FIXES -eq '1' -or $env:SHIMMER_VERIFY_TRANSITIONS_ONLY -eq '1') {
  if ($interfaceError) { throw $interfaceError }
  if ($modelError) { throw $modelError }
  if ($recordingError) { throw $recordingError }
  Write-Host "Interaction checks completed. Scheduled reminder delivery is a separate check."
  return
}

# Exercise real Windows notifications with the app foregrounded, minimized,
# and completely exited. Each phase receives a separately identifiable toast.
$probeRoot = Join-Path $env:RUNNER_TEMP 'shimmer-notification-probe'
$null = New-Item -ItemType Directory -Path $probeRoot -Force
@'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0-windows10.0.19041.0</TargetFramework>
  </PropertyGroup>
</Project>
'@ | Set-Content (Join-Path $probeRoot 'Probe.csproj')
@'
using System;
using System.Linq;
using System.Text.Json;
using Windows.UI.Notifications;
var appId = "com.shimmer.app";
var notifier = ToastNotificationManager.CreateToastNotifier(appId);
if (args[0] == "desktop-control") {
    var xml = new Windows.Data.Xml.Dom.XmlDocument();
    xml.LoadXml("<toast><visual><binding template=\"ToastGeneric\"><text>Shimmer Windows 11 desktop control</text></binding></visual></toast>");
    notifier.AddToSchedule(new ScheduledToastNotification(xml, DateTimeOffset.UtcNow.AddSeconds(15)) { Id = "shimmer-arm" });
    Console.WriteLine("Windows 11 accepted the desktop control.");
    return;
}
if (args[0] == "control") {
    var xml = new Windows.Data.Xml.Dom.XmlDocument();
    xml.LoadXml("<toast><visual><binding template=\"ToastGeneric\"><text>Shimmer Windows scheduling control</text></binding></visual></toast>");
    var scheduled = new ScheduledToastNotification(xml, DateTimeOffset.UtcNow.AddMinutes(1)) { Id = "shimmer-control" };
    try {
        notifier.AddToSchedule(scheduled);
        Console.WriteLine("Native control scheduled: " + notifier.GetScheduledToastNotifications().Any(x => x.Id == "shimmer-control"));
        notifier.RemoveFromSchedule(scheduled);
    } catch (Exception error) {
        Console.WriteLine($"Native control failed: 0x{error.HResult:X8} {error}");
    }
    return;
}

Console.WriteLine(JsonSerializer.Serialize(new {
    entries = args[0] == "history"
        ? ToastNotificationManager.History.GetHistory(appId).Select(x => x.Content.GetXml()).ToArray()
        : notifier.GetScheduledToastNotifications().Select(x => x.Content.GetXml()).ToArray()
}));
'@ | Set-Content (Join-Path $probeRoot 'Program.cs')
dotnet build (Join-Path $probeRoot 'Probe.csproj') --nologo -o (Join-Path $probeRoot 'out')
if ($LASTEXITCODE -ne 0) { throw "Could not build the Windows notification test reader." }
$script:notificationProbeDll = Join-Path $probeRoot 'out\Probe.dll'
function Read-Notifications($Mode) {
  $json = dotnet $script:notificationProbeDll $Mode
  if ($LASTEXITCODE -ne 0) { throw "Windows notification reader failed for $Mode." }
  $json | ConvertFrom-Json
}

function Wait-ForToast($Title, $TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    $toast = (Read-Notifications 'history').entries | Where-Object { $_.Contains($Title) }
    if ($toast) { return $toast }
    Start-Sleep -Milliseconds 450
  } until ((Get-Date) -gt $deadline)
  Write-Host ("Schedule after due: " + ((Read-Notifications 'scheduled').entries -join ", "))
  Write-Host ("History after due: " + ((Read-Notifications 'history').entries -join ", "))
  throw "Windows notification history did not contain '$Title'."
}

if (!$manifest) {
  $registrationKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes\AppUserModelId\com.shimmer.app')
  $registrationKey.SetValue('DisplayName', '闪念')
  $registrationKey.Dispose()
  dotnet $script:notificationProbeDll desktop-control
  if ($LASTEXITCODE -ne 0) { throw "Windows 11 failed to schedule the independent desktop control." }
  $null = Wait-ForToast "Shimmer Windows 11 desktop control" 45
  Write-Host "Windows 11 delivered the independent desktop control after its scheduler exited."
  throw $interfaceError
}

function Observe-Toast($Title, $Due) {
  $deliveryTime = [DateTimeOffset]::FromUnixTimeMilliseconds($Due)
  $deadline = $deliveryTime.AddSeconds(8)
  $captured = $false
  do {
    if (!$captured -and [DateTimeOffset]::UtcNow -ge $deliveryTime.AddMilliseconds(650)) {
      $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $shot = [System.Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
      $gr = [System.Drawing.Graphics]::FromImage($shot)
      try {
        $gr.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size)
        $phase = ($Title -split ' ')[-1]
        $shot.Save((Join-Path $env:RUNNER_TEMP "windows-reminder-$phase.png"), [System.Drawing.Imaging.ImageFormat]::Png)
      } finally { $gr.Dispose(); $shot.Dispose() }
      $captured = $true
    }
    if ((Read-Notifications 'history').entries | Where-Object { $_.Contains($Title) }) {
      Write-Host "Windows notification history recorded '$Title'."
      return $true
    }
    Start-Sleep -Milliseconds 400
  } until ([DateTimeOffset]::UtcNow -gt $deadline)
  $stillScheduled = @((Read-Notifications 'scheduled').entries | Where-Object { $_.Contains($Title) }).Count
  Write-Host "No Windows notification history record for '$Title'. Scheduled entries remaining after due: $stillScheduled."
  return $false
}

$account = Get-Content -LiteralPath $manifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
$prefix = "Shimmer reminder $([Guid]::NewGuid().ToString('N').Substring(0, 8))"
$now = [DateTimeOffset]::UtcNow
$scheduledTests = @(
  @{ name = "foreground"; seconds = 25 },
  @{ name = "background"; seconds = 43 },
  @{ name = "exited"; seconds = 65 }
)
foreach ($spec in $scheduledTests) {
  $due = $now.AddSeconds($spec.seconds).ToUnixTimeMilliseconds()
  $spec.due = $due
  $account.cards += [pscustomobject]@{
    id = [Guid]::NewGuid().ToString(); title = "$prefix $($spec.name)"; kind = "memos"
    reminderAt = $due; createdAt = $now.ToUnixTimeMilliseconds(); updatedAt = $now.ToUnixTimeMilliseconds()
    lines = @(); body = ""; tags = @()
  }
}
[System.IO.File]::WriteAllText($manifest.FullName, ($account | ConvertTo-Json -Depth 30))
$process = Start-Process -FilePath $app -PassThru
try {
  $main = Window-Of $process "闪念 Shimmer"
  $null = Wait-For "Shimmer Windows notification identity" {
    Test-Path 'HKCU:\Software\Classes\AppUserModelId\com.shimmer.app'
  }
  Write-Host "Windows can see the installed app identity in the current-user registry."
  Get-StartApps | Where-Object { $_.Name -match '闪念|Shimmer' -or $_.AppID -like '*shimmer*' } | Format-Table -AutoSize | Out-String | Write-Host
  Get-Service '*Wpn*' | Select-Object Name,Status | Format-Table -AutoSize | Out-String | Write-Host
  $baseline = Read-Notifications 'scheduled'
  Write-Host "Native queue contains $(@($baseline.entries).Count) entries."
  try {
    $null = Wait-For "Windows native reminder registration" {
      @((Read-Notifications 'scheduled').entries | Where-Object { $_.Contains($prefix) }).Count -eq 3
    }
  } catch {
    if (Test-Path $env:SHIMMER_REMINDER_TEST_LOG) { Get-Content $env:SHIMMER_REMINDER_TEST_LOG | Write-Host }
    dotnet $script:notificationProbeDll control | Write-Host
    if (Get-Command cargo -ErrorAction SilentlyContinue) {
      $nativeRoot = Join-Path $env:RUNNER_TEMP 'shimmer-rust-notification-probe'
      $null = New-Item -ItemType Directory -Path (Join-Path $nativeRoot 'src') -Force
@'
[package]
name = "shimmer-notification-probe"
version = "0.1.0"
edition = "2021"
[dependencies]
windows = { version = "0.61", features = ["Foundation", "Foundation_Collections", "Data_Xml_Dom", "UI_Notifications", "Win32_System_WinRT"] }
winreg = "0.55"
'@ | Set-Content (Join-Path $nativeRoot 'Cargo.toml')
      $implementation = Get-Content 'src-tauri/src/reminders.rs' -Raw -Encoding UTF8
      $implementation = $implementation.Substring($implementation.IndexOf('fn register_app'))
@'
struct Reminder {
    id: String,
    title: String,
    at: i64,
}
fn main() {
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64 + 12_000;
    let sample = Reminder { at, id: "sample".into(), title: "Shimmer Rust scheduling control".into() };
    let result = register_app("com.shimmer.app").map_err(|e| e.to_string())
        .and_then(|()| sync("com.shimmer.app", "ci-rust-control", vec![sample]));
    println!("Rust scheduling control: {:?}", result);
}
'@ + [Environment]::NewLine + $implementation | Set-Content (Join-Path $nativeRoot 'src\main.rs') -Encoding UTF8
      cargo run --offline --manifest-path (Join-Path $nativeRoot 'Cargo.toml')
      if ($LASTEXITCODE -ne 0) { cargo run --manifest-path (Join-Path $nativeRoot 'Cargo.toml') }
      $rustScheduled = (Read-Notifications 'scheduled').entries | Where-Object { $_.Contains("Shimmer Rust scheduling control") }
      if ($rustScheduled) {
        $null = Wait-ForToast "Shimmer Rust scheduling control" 50
        Write-Host "Windows delivered the isolated Rust reminder after the scheduling process exited."
      }
    }
    Click $main "便签"
    $screen = $main.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
      Where-Object { $_.Current.Name -like "*$prefix*" -or $_.Current.Name -like "*Windows*提醒*" } |
      ForEach-Object { $_.Current.Name }
    Write-Host ("Reminders visible in Shimmer: " + ($screen -join ', '))
    Save-Screenshot $main 'windows-reminder-registration-failure'
    throw
  }
  $foregroundDelivered = Observe-Toast "$prefix foreground" $scheduledTests[0].due
  Click $main "最小化"
  $backgroundDelivered = Observe-Toast "$prefix background" $scheduledTests[1].due
} finally {
  if (!$process.HasExited) {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(5000)) { Stop-Process -Id $process.Id -Force }
  }
}
$null = Wait-For "reminder retained after Shimmer exited" {
  (Read-Notifications 'scheduled').entries | Where-Object { $_.Contains("$prefix exited") }
}
$exitedDelivered = Observe-Toast "$prefix exited" $scheduledTests[2].due
if (!$foregroundDelivered -or !$backgroundDelivered -or !$exitedDelivered) {
  throw "Windows registered the reminders, but delivery could not be confirmed in all three states."
}

if ($interfaceError) { throw $interfaceError }
