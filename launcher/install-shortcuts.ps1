# Crée les raccourcis « BookAutomator » et « Arrêter BookAutomator » sur le Bureau.
$Root = Split-Path -Parent $PSScriptRoot
$Desktop = [Environment]::GetFolderPath("Desktop")
$Shell = New-Object -ComObject WScript.Shell
$Icon = Join-Path $Root "app\favicon.ico"

function New-Shortcut([string]$Name, [string]$Script, [string]$Description) {
    $link = $Shell.CreateShortcut((Join-Path $Desktop "$Name.lnk"))
    $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $PSScriptRoot $Script)`""
    $link.WorkingDirectory = $Root
    $link.Description = $Description
    if (Test-Path $Icon) { $link.IconLocation = $Icon }
    $link.Save()
    Write-Host "Raccourci créé : $Name"
}

New-Shortcut "BookAutomator" "start-bookautomator.ps1" "Démarre BookAutomator et l'ouvre dans le navigateur"
New-Shortcut "Arrêter BookAutomator" "stop-bookautomator.ps1" "Arrête les serveurs de BookAutomator"
