# Lance BookAutomator : serveur Next (port 3001), serveur social (8001) s'il est installé,
# vérifie VoiceStudio (3900), puis ouvre l'app dans le navigateur.
# Usage : double-clic sur le raccourci « BookAutomator », ou
#   powershell -ExecutionPolicy Bypass -File launcher\start-bookautomator.ps1 [-NoBrowser] [-Prod]
# -Prod : version compilée (next build puis next start) — démarrage plus long, pages bien plus rapides ensuite.
param([switch]$NoBrowser, [switch]$Prod)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Logs = Join-Path $Root "logs"
$AppUrl = "http://localhost:3001"
New-Item -ItemType Directory -Force -Path $Logs | Out-Null

function Test-Port([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect("127.0.0.1", $Port); return $true } catch { return $false } finally { $client.Dispose() }
}

function Show-Message([string]$Text, [string]$Title = "BookAutomator") {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($Text, $Title) | Out-Null
}

try {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Show-Message "Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance BookAutomator."
        exit 1
    }

    Set-Location $Root
    if (-not (Test-Path (Join-Path $Root "node_modules"))) {
        Write-Host "Installation des dépendances (première fois)…"
        npm install *> (Join-Path $Logs "npm-install.log")
    }

    # 1. Application Next.js
    if (Test-Port 3001) {
        Write-Host "BookAutomator tourne déjà sur $AppUrl"
    } else {
        Write-Host "Démarrage de BookAutomator…"
        $cmd = if ($Prod) { "npm run build > `"$Logs\build.log`" 2>&1 && npm run start > `"$Logs\app.log`" 2>&1" } else { "npm run dev > `"$Logs\app.log`" 2>&1" }
        Start-Process -FilePath "cmd.exe" -WorkingDirectory $Root -WindowStyle Minimized `
            -ArgumentList "/c", "title BookAutomator (ne pas fermer) && $cmd"
    }

    # 2. Serveur social (publication automatique) : seulement si Python et ses dépendances sont là
    if (-not (Test-Port 8001)) {
        $python = Get-Command python -ErrorAction SilentlyContinue
        if ($python) {
            & $python.Source -c "import fastapi, uvicorn" 2>$null
            if ($LASTEXITCODE -eq 0) {
                # Sortie redirigée vers un fichier : sans UTF-8, Python plante sur les émojis du message de démarrage.
                $env:PYTHONIOENCODING = "utf-8"
                Start-Process -FilePath $python.Source -WorkingDirectory $Root -WindowStyle Minimized `
                    -ArgumentList "social_server.py" -RedirectStandardOutput "$Logs\social.log" -RedirectStandardError "$Logs\social.err.log"
            }
        }
    }

    # 3. Attendre que l'app réponde (première compilation : jusqu'à ~1 min 30)
    $deadline = (Get-Date).AddSeconds($(if ($Prod) { 420 } else { 120 })) # la compilation complète prend plusieurs minutes
    while (-not (Test-Port 3001) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 800 }
    if (-not (Test-Port 3001)) {
        Show-Message "BookAutomator n'a pas démarré. Regarde le journal : $Logs\app.log"
        exit 1
    }

    # 4. VoiceStudio (voix off) : simple vérification, c'est une application séparée
    if (-not (Test-Port 3900)) {
        Write-Host "VoiceStudio n'est pas lancé : la voix off réaliste sera indisponible (la voix du navigateur reste disponible)."
    }

    if (-not $NoBrowser) { Start-Process $AppUrl }
} catch {
    Show-Message "Erreur au lancement : $($_.Exception.Message)"
    exit 1
}
