$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing

Add-Type @'
using System.Runtime.InteropServices;
public static class ShimmerMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, System.UIntPtr extraInfo);
}
'@
$null = [ShimmerMouse]::SetProcessDPIAware()

function Wait-For($Label, $Probe) {
  $deadline = (Get-Date).AddSeconds(15)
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

function Window-Of($Process, $Title) {
  return Wait-For $Title {
    $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ProcessIdProperty, $Process.Id)
    [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $condition) |
      Where-Object { $_.Current.Name -eq $Title } |
      Select-Object -First 1
  }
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

$app = Join-Path $env:ProgramFiles '闪念\shimmer.exe'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--force-renderer-accessibility'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:RUNNER_TEMP 'shimmer-uia-profile'
$process = Start-Process -FilePath $app -PassThru
try {
  $main = Wait-For "Shimmer main window" {
    $process.Refresh()
    if ($process.MainWindowHandle -ne 0) {
      [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
    }
  }
  Click $main "数据存本地*"
  Click $main "新建数据文件夹*"
  Click $main "开始使用"
  Type-Text $main "便签标题" "Shimmer Windows memo"
  Type-Text $main "清单第 1 行" "Restart proof"
  Click $main "收起卡片"
  Click $main "展开 Shimmer Windows memo"
  Click $main "贴边"
  $edge = Window-Of $process '闪念贴边条'
  $null = Element $edge "打开贴边卡片 Shimmer Windows memo"
  Save-Screenshot $edge 'windows-edge'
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
  Click $main "取消贴边"
  Click $main "收起卡片"
  Click $main "笔记"
  Click $main "新建笔记"
  Type-Text $main "笔记标题" "Shimmer Windows note"
  Type-Text $main "笔记正文" "A note survives a restart"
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
  Click $main "展开 Shimmer Windows note"
  $null = Element $main "笔记正文"
  Click $main "贴边"
  $edge = Window-Of $process '闪念贴边条'
  $null = Element $edge "打开贴边卡片 Shimmer Windows note"
  Click $main "置顶浮贴"
  $float = Window-Of $process '闪念浮贴'
  $null = Element $float "Shimmer Windows note"
  $null = Element $float "A note survives a restart"
  Click $main "便签"
  Click $main "展开 Shimmer Windows memo"
  Click $main "贴边"
  $null = Element $edge "打开贴边卡片 Shimmer Windows memo"
  $null = Element $edge "打开贴边卡片 Shimmer Windows note"
  $null = Element $float "Shimmer Windows note"
  $null = Element $float "A note survives a restart"
  Write-Host "The edge strip showed both saved cards while the floating window kept the selected note."
  Click $float "收回浮贴"
  Click $main "取消贴边"
  Write-Host "The installed app opened independent edge and floating windows and recovered saved cards after restart."
} finally {
  if (!$process.HasExited) {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(5000)) { Stop-Process -Id $process.Id -Force }
  }
}
