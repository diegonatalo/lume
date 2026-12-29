# Installs Lume on a throwaway Windows (CI), checks what the installer did, runs the E2E on the
# installed app, and uninstalls it. With -Previous, starts from an installed Electron version
# with data, to check the switch. It changes the user's machine: it only runs in CI.
param([string]$Previous)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'This script installs and uninstalls Lume. It only runs in CI.' }

$setup = (Get-ChildItem "$PSScriptRoot/../src-tauri/target/release/bundle/nsis/*-setup.exe").FullName
$installDir = "$env:LOCALAPPDATA\Lume"
$oldDir = "$env:LOCALAPPDATA\Programs\lume"
$data = "$env:APPDATA\lume"
$uninstallKeys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
$verbs = @{
  'HKCU:\Software\Classes\Directory\shell\Lume'            = '%1'
  'HKCU:\Software\Classes\Directory\Background\shell\Lume' = '%V'
}
$shortcuts = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Lume.lnk",
"$([Environment]::GetFolderPath('Desktop'))\Lume.lnk"

function Assert($condition, $what) {
  if (-not $condition) { throw "FAILED: $what" }
  Write-Host "ok: $what"
}
function Get-Entry { @(Get-ItemProperty $uninstallKeys | Where-Object DisplayName -Like 'Lume*') }
function Invoke-Setup($path, $arguments) {
  $process = Start-Process $path $arguments -Wait -PassThru
  Assert ($process.ExitCode -eq 0) "$(Split-Path $path -Leaf) $arguments"
}

New-Item -ItemType Directory -Force "$data\presets" | Out-Null
$settings = '{"recentFolders":[]}'
Set-Content "$data\settings.json" $settings -NoNewline
Set-Content "$data\presets\keep.txt" 'mine' -NoNewline

if ($Previous) {
  Invoke-Setup $Previous '/S'
  Assert (Test-Path "$oldDir\lume.exe") 'the Electron version is installed'
  Assert ((Get-Entry).Count -eq 1) 'the Electron version is in the list of apps'
}

Invoke-Setup $setup '/S'
$exe = "$installDir\lume.exe"
Assert (Test-Path $exe) 'the app is installed for the user'
$notices = Get-Content "$installDir\licenses\THIRD-PARTY.txt" -Raw
$versions = Get-Content "$PSScriptRoot/../node_modules/@img/sharp-libvips-win32-x64/versions.json" -Raw | ConvertFrom-Json
foreach ($library in $versions.PSObject.Properties) {
  Assert ($notices.Contains("- $($library.Name) $($library.Value) (")) "the notices list $($library.Name) $($library.Value)"
}
foreach ($text in 'GNU LESSER GENERAL PUBLIC LICENSE', 'GNU GENERAL PUBLIC LICENSE', 'Libraries inside lume.exe') {
  Assert ($notices.Contains($text)) "the notices have: $text"
}
Assert (-not (Test-Path $oldDir)) 'nothing of the Electron version is left'
$entries = Get-Entry
Assert ($entries.Count -eq 1) 'there is one Lume in the list of apps'
Assert ($entries[0].UninstallString -like "*$installDir\uninstall.exe*") 'and it is this one'
Assert (-not (Test-Path 'HKCU:\Software\75f0e7df-30db-5b9a-9eea-c046bd2e7534')) 'no Electron key is left'
$shell = New-Object -ComObject WScript.Shell
foreach ($link in $shortcuts) {
  Assert (Test-Path $link) "shortcut $link"
  Assert ($shell.CreateShortcut($link).TargetPath -eq $exe) 'it opens this version'
}
foreach ($verb in $verbs.Keys) {
  Assert ((Get-ItemProperty -LiteralPath $verb).'(default)' -eq 'Abrir no Lume') "menu $verb"
  $command = (Get-ItemProperty -LiteralPath "$verb\command").'(default)'
  Assert ($command -eq "`"$exe`" `"$($verbs[$verb])`"") "it runs $command"
}

$env:LUME_EXE = $exe
pnpm test:e2e
Assert ($LASTEXITCODE -eq 0) 'the E2E passes on the installed app'

# "_?=" keeps the uninstaller in place, so that -Wait waits for the end.
Invoke-Setup "$installDir\uninstall.exe" "/S _?=$installDir"
Assert (-not (Test-Path $exe)) 'the app is uninstalled'
Assert ((Get-Entry).Count -eq 0) 'no Lume is left in the list of apps'
foreach ($path in $shortcuts + @($verbs.Keys)) {
  Assert (-not (Test-Path -LiteralPath $path)) "$path is gone"
}
Assert ((Get-Content "$data\settings.json" -Raw) -eq $settings) 'the settings stay'
Assert ((Get-Content "$data\presets\keep.txt" -Raw) -eq 'mine') 'the presets stay'
