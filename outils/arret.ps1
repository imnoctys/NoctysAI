# Arrête TOUT ce que NoctysAI utilise, proprement, puis de force si besoin.
#   arret.ps1                       tout : serveur, programmes, conteneurs, VM, fenêtre, Ollama, Docker Desktop
#   arret.ps1 -KeepOllama -KeepDocker   garde Ollama et/ou Docker Desktop ouverts
#   arret.ps1 -FromApp -WaitPid N   appelé par le bouton d'arrêt de l'interface (sans fenêtre)
param([switch]$KeepOllama, [switch]$KeepDocker, [switch]$KeepWindow, [switch]$FromApp, [int]$WaitPid = 0, [switch]$NoPause)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'ui.ps1')
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') | Out-Null
$Log = Join-Path $Root 'logs\arret.log'
"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Arret (depuis l'interface : $FromApp)" | Out-File $Log -Encoding utf8
$Quiet = $FromApp
$Total = 6

function Say([string]$status, [string]$text) {
    Add-Content -Path $Log -Value "  [$status] $text" -Encoding utf8
    if (-not $Quiet) { Write-AgentLine $status $text }
}
function Step([int]$i, [string]$name) {
    Add-Content -Path $Log -Value "--- $i/$Total $name" -Encoding utf8
    if (-not $Quiet) { Write-AgentProgress $i $Total $name }
}
function Get-Procs([string]$pattern) {
    Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like $pattern }
}

if (-not $Quiet) { Show-AgentBanner 'Arret' 'Je ferme tout ce que l''IA utilise.' }

# ---------- 1. Serveur ----------
Step 1 'Serveur de l''IA'
if ($WaitPid -gt 0) {
    # Le serveur a déjà tout arrêté proprement (modèle déchargé, VM, programmes) : on attend qu'il se ferme
    $p = Get-Process -Id $WaitPid
    if ($p) { [void]$p.WaitForExit(8000) }
} elseif (Test-AgentUrl 'http://127.0.0.1:8787/status') {
    try {
        Invoke-RestMethod -Uri 'http://127.0.0.1:8787/system/shutdown' -Method Post -ContentType 'application/json' `
            -Body '{"skip_script": true}' -TimeoutSec 20 | Out-Null
        Say 'ok' 'Arret propre demande (modele decharge, programmes et VM arretes).'
        [void](Wait-Agent { -not (Test-AgentUrl 'http://127.0.0.1:8787/status' 800) } 10 'Fermeture du serveur')
    } catch {}
}
# Le superviseur d'abord (sinon il relancerait le serveur), puis le serveur
$left = @(Get-Procs '*superviseur.py*') + @(Get-Procs '*backend*main.py*')
foreach ($p in $left) { Stop-Process -Id $p.ProcessId -Force }
if ($left.Count) { Say 'ok' ("{0} processus du serveur termine(s)." -f $left.Count) } else { Say 'ok' 'Serveur arrete.' }

# ---------- 2. Programmes lancés par l'IA ----------
Step 2 'Programmes lances par l''IA'
$n = 0
foreach ($pat in @("*$Root*", '*@modelcontextprotocol*', '*mcp-server*', '*chromium-agent*')) {
    foreach ($p in @(Get-Procs $pat)) {
        if ($p.ProcessId -eq $PID -or $p.Name -match '^(powershell|pwsh|cmd|conhost|explorer|code|windowsterminal|wscript|msedge)\.exe$') { continue }
        Stop-Process -Id $p.ProcessId -Force; $n++
    }
}
Say 'ok' ("{0} programme(s) ferme(s) (serveurs MCP, scripts, navigateur pilote)." -f $n)

# ---------- 3. Conteneurs Docker ----------
Step 3 'Sandbox et machine virtuelle'
if (Get-Command docker -ErrorAction SilentlyContinue) {
    & docker info *> $null
    if ($LASTEXITCODE -eq 0) {
        $vm = @(& docker ps -q --filter 'name=^local-agent-vm$' 2>$null | Where-Object { $_ })
        foreach ($id in $vm) { & docker stop -t 5 $id *> $null }
        if ($vm.Count) { Say 'ok' 'Machine virtuelle arretee (tout est conserve pour la prochaine fois).' }
        $ids = @()
        $ids += & docker ps -aq --filter 'ancestor=local-agent-sandbox' 2>$null
        $ids += & docker ps -aq --filter 'label=local-agent-process' 2>$null
        $ids = @($ids | Where-Object { $_ } | Select-Object -Unique)
        foreach ($id in $ids) { & docker rm -f $id *> $null }
        Say 'ok' ("{0} conteneur(s) de sandbox arrete(s)." -f $ids.Count)
    } else { Say 'skip' 'Docker ne tourne pas.' }
} else { Say 'skip' 'Docker absent.' }

# ---------- 4. Fenêtre de l'IA ----------
Step 4 'Fenetre de l''application'
if (-not $KeepWindow) {
    $w = @(Get-Procs '*AgentIA\fenetre*')
    foreach ($p in $w) { Stop-Process -Id $p.ProcessId -Force }
    Say 'ok' $(if ($w.Count) { 'Fenetre fermee.' } else { 'Aucune fenetre ouverte.' })
} else { Say 'skip' 'Fenetre conservee.' }

# ---------- 5. Ollama ----------
Step 5 'Ollama'
if (-not $KeepOllama) {
    $o = @(Get-Process -Name 'ollama app', 'ollama', 'ollama_llama_server', 'llama-server' -ErrorAction SilentlyContinue)
    $o | Stop-Process -Force
    Say 'ok' $(if ($o.Count) { 'Ollama ferme (memoire graphique liberee).' } else { 'Ollama ne tournait pas.' })
} else { Say 'skip' 'Ollama conserve.' }

# ---------- 6. Docker Desktop ----------
Step 6 'Docker Desktop'
if (-not $KeepDocker) {
    $dd = @(Get-Process -Name 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' -ErrorAction SilentlyContinue)
    if ($dd.Count) {
        & docker desktop stop *> $null
        Start-Sleep -Seconds 2
        Get-Process -Name 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' -ErrorAction SilentlyContinue | Stop-Process -Force
        Say 'ok' 'Docker Desktop ferme.'
    } else { Say 'skip' 'Docker Desktop ne tournait pas.' }
} else { Say 'skip' 'Docker Desktop conserve.' }

Add-Content -Path $Log -Value 'Termine.' -Encoding utf8
if (-not $Quiet) {
    Write-Host ''
    Write-Host ('  ' + (Get-AgentBar 1 26)) -ForegroundColor Magenta -NoNewline
    Write-Host ' 100 %' -ForegroundColor DarkGray
    Write-AgentPanel 'Tout est arrete' @('L''IA, ses programmes, ses conteneurs et sa fenetre sont fermes.', 'Pour la relancer : icone « NoctysAI » du bureau.') 'Green'
    if (-not $NoPause) { Write-Host ''; Write-Host '  Fermeture dans 5 secondes...' -ForegroundColor DarkGray; Start-Sleep -Seconds 5 }
}
exit 0
