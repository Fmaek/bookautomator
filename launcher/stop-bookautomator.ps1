# Arrête BookAutomator : processus qui écoutent sur les ports 3001 (app) et 8001 (serveur social).
# VoiceStudio (3900) n'est pas touché : c'est une application séparée.
foreach ($port in 3001, 8001) {
    $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $owners) {
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc) {
            Write-Host "Arrêt de $($proc.ProcessName) (PID $procId) sur le port $port"
            Stop-Process -Id $procId -Force
        }
    }
}
