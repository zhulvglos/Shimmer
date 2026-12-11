param([string]$Msi)
$ErrorActionPreference = 'Stop'
function Invoke-Com($Object, $Name, $Arguments = @()) {
  $Object.GetType().InvokeMember($Name, 'InvokeMethod', $null, $Object, $Arguments)
}
function Query-First($SQL) {
  $view = Invoke-Com $database 'OpenView' @($SQL)
  $null = Invoke-Com $view 'Execute'
  $record = Invoke-Com $view 'Fetch'
  if ($record) { return $record.GetType().InvokeMember('StringData', 'GetProperty', $null, $record, @(1)) }
}
$installer = New-Object -ComObject WindowsInstaller.Installer
$database = Invoke-Com $installer 'OpenDatabase' @($Msi, [int]0)
$text = Query-First 'SELECT `Value` FROM `Property` WHERE `Property` = ''WIXUI_EXITDIALOGOPTIONALCHECKBOXTEXT'''
$default = Query-First 'SELECT `Value` FROM `Property` WHERE `Property` = ''WIXUI_EXITDIALOGOPTIONALCHECKBOX'''
$target = Query-First 'SELECT `Target` FROM `CustomAction` WHERE `Action` = ''LaunchWithModelDownload'''
$selected = Query-First 'SELECT `Condition` FROM `ControlEvent` WHERE `Dialog_` = ''ExitDialog'' AND `Argument` = ''LaunchWithModelDownload'''
$skipped = Query-First 'SELECT `Condition` FROM `ControlEvent` WHERE `Dialog_` = ''ExitDialog'' AND `Argument` = ''LaunchApplication'''
if (!$text -or $default -or $target -ne '--open-model-download' -or $selected -notmatch 'CHECKBOX = 1' -or $skipped -notmatch 'NOT WIXUI_EXITDIALOGOPTIONALCHECKBOX') {
  throw 'The finish-page download option is missing, defaults to selected, or launches the wrong action.'
}
Write-Host 'MSI finish page leaves the model download unchecked by default and has separate launch paths for both choices.'

if ([IO.Path]::GetFileName($Msi) -match '_0\.1\.(21|22|23|24)_') {
  $reason = Query-First 'SELECT `Value` FROM `Property` WHERE `Property` = ''WIXUI_EXITDIALOGOPTIONALTEXT'''
  if ($text -ne '下载 Whisper large-v3 离线语音模型（约 3.1 GB）' -or
      $reason -ne '不依赖网络，免费语音转文字，但转写时占用内存。') {
    throw 'The installer model name or explanation does not match the approved wording.'
  }
}
