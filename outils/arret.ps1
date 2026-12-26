# Arrête TOUT ce que NoctysAI utilise, proprement, puis de force si besoin.
#   arret.ps1                       tout : serveur, programmes, conteneurs, VM, fenêtre, Ollama, Docker Desktop
#   arret.ps1 -KeepOllama -KeepDocker   garde Ollama et/ou Docker Desktop ouverts
#   arret.ps1 -FromApp -WaitPid N   appelé par le bouton d'arrêt de l'interface (sans fenêtre)
param([switch]$KeepOllama, [switch]$KeepDocker, [switch]$KeepWindow, [switch]$FromApp, [int]$WaitPid = 0, [long]$Since = 0, [switch]$NoPause)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'ui.ps1')
$Root = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot, '..'))      # pas Resolve-Path : un dossier nommé « IA [1] » serait lu comme un motif
if (-not $PSScriptRoot -or $Root.Length -lt 4) { exit 1 }      # sans dossier sûr, « tout ce qui est à NoctysAI » voudrait dire « tout »
[void][IO.Directory]::CreateDirectory((Join-Path $Root 'logs'))
$Log = Join-Path $Root 'logs\arret.log'
function Note([string]$line, [bool]$new = $false) { if ($new) { [IO.File]::WriteAllText($Log, "$line`r`n", (New-Object Text.UTF8Encoding $true)) } else { [IO.File]::AppendAllText($Log, "$line`r`n") } }
Note "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Arret (depuis l'interface : $FromApp)" $true
$Quiet = $FromApp
$Total = 6
# Visible tant que la fermeture dure : NoctysAI rouverte entre-temps attend qu'elle soit finie (outils\app.py, wait_closing)
$Mutex = New-Object System.Threading.Mutex($false, 'NoctysAI.Arret')
$Start = if ($Since -gt 0) { [DateTimeOffset]::FromUnixTimeSeconds($Since).LocalDateTime } else { (Get-Date).AddYears(1) }

function Say([string]$status, [string]$text) {
    Note "  [$status] $text"
    if (-not $Quiet) { Write-AgentLine $status $text }
}
function Step([int]$i, [string]$name) {
    Note "--- $i/$Total $name"
    if (-not $Quiet) { Write-AgentProgress $i $Total $name }
}
$R = [Management.Automation.WildcardPattern]::Escape($Root)
function Get-Procs([string[]]$patterns) {
    # Jamais un programme lancé après le début de la fermeture : il appartient à la nouvelle session
    Get-CimInstance Win32_Process | Where-Object { $c = $_.CommandLine; $c -and $_.CreationDate -lt $Start -and @($patterns | Where-Object { $c -like $_ }).Count }
}
# Lancé par une mise à jour ou un .bat : qui l'a lancé doit pouvoir continuer
$Keep = @{ [int64]$PID = $true }
if (-not $FromApp) {
    $q = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
    for ($i = 0; $q -and $i -lt 12; $i++) { $Keep[[int64]$q.ProcessId] = $true; $q = Get-CimInstance Win32_Process -Filter "ProcessId=$($q.ParentProcessId)" }
}
function Test-Mine($p) {
    # Son programme ou son script est dans le dossier de NoctysAI. Un dossier seulement cité dans ses arguments ne suffit pas.
    $mots = @([regex]::Matches([string]$p.CommandLine, '"([^"]*)"|(\S+)') | ForEach-Object { $_.Value.Trim('"') })
    $script = $mots | Select-Object -Skip 1 | Where-Object { $_ -notlike '-*' } | Select-Object -First 1
    foreach ($m in @($p.ExecutablePath, $mots[0], $script)) { if ($m -and ([string]$m).StartsWith("$Root\", [StringComparison]::OrdinalIgnoreCase)) { return $true } }
    return $false
}
function Get-Own {
    # Les programmes que NoctysAI a lancés pour travailler : son Python, ses serveurs MCP, son navigateur piloté. Reconnus par leur emplacement,
    # ou parce que son serveur les a lancés. Rien d'autre : un document du dossier ouvert dans Word, ton navigateur, un jeu ouvert
    # depuis l'IA ou les serveurs MCP d'une autre application restent ouverts.
    $all = @(Get-CimInstance Win32_Process | Where-Object { $_.CreationDate -lt $Start -and -not $Keep[[int64]$_.ProcessId] })
    $ids = @{}; if ($WaitPid -gt 0) { $ids[[int64]$WaitPid] = $true }
    do {
        $n = $ids.Count
        foreach ($p in $all) {
            if (-not $ids[[int64]$p.ProcessId] -and $ids[[int64]$p.ParentProcessId] -and ($p.Name -match '^(python|pythonw|node|uv|uvx|deno|bun|ffmpeg|piper)\.exe$' -or ($p.Name -eq 'cmd.exe' -and $p.CommandLine -match '\s/c\s'))) { $ids[[int64]$p.ProcessId] = $true }
        }
    } while ($ids.Count -gt $n)
    $all | Where-Object {
        $ids[[int64]$_.ProcessId] -or
        ($_.Name -match '^(python|pythonw|node|uv|uvx|deno|bun|ffmpeg|piper)\.exe$' -and (Test-Mine $_)) -or
        ($_.Name -match '^(chrome|chromium|chrome-headless-shell|headless_shell|msedge)\.exe$' -and ($_.CommandLine -like "*--user-data-dir=*$R*" -or $_.CommandLine -like '*--user-data-dir=*navigateur_ia*'))
    }
}
function Complete-Stop { [IO.File]::Delete((Join-Path $Root 'logs\fermeture')); Note 'Termine.' }
function Stop-IfReopened {
    $f = Join-Path $Root 'logs\relance'
    if ([IO.File]::Exists($f) -and [IO.File]::GetLastWriteTime($f) -gt $Start) { Say 'skip' 'NoctysAI vient d''etre rouverte : Ollama et Docker restent en marche.'; Complete-Stop; exit 0 }
}
function Invoke-Docker([string]$a, [int]$ms = 8000) {
    # Docker reste parfois bloqué sans répondre : on ne l'attend jamais plus longtemps que prévu. Rend $null dans ce cas, ou en cas d'erreur.
    $o = [IO.Path]::GetTempFileName()
    $p = Start-Process docker -ArgumentList $a -WindowStyle Hidden -PassThru -RedirectStandardOutput $o -RedirectStandardError "$o.err"
    $r = $null
    if ($p) { $null = $p.Handle; if (-not $p.WaitForExit($ms)) { $p.Kill() } elseif ($p.ExitCode -eq 0) { $r = @(Get-Content $o | Where-Object { $_ }) } }
    Remove-Item $o, "$o.err" -Force
    , $r
}

if (-not $Quiet) { Show-AgentBanner 'Arret' 'Je ferme tout ce que l''IA utilise.' }

# ---------- 1. Serveur ----------
Step 1 'Serveur de l''IA'
if ($WaitPid -gt 0) {
    # Le serveur a déjà tout arrêté proprement (modèle déchargé, VM, programmes) : on attend qu'il se ferme
    $p = Get-Process -Id $WaitPid
    if ($p -and $p.StartTime -lt $Start -and -not $p.WaitForExit(8000)) { $p.Kill() }
} elseif (Test-AgentUrl 'http://127.0.0.1:8787/status') {
    try {
        Invoke-RestMethod -Uri 'http://127.0.0.1:8787/system/shutdown' -Method Post -ContentType 'application/json' `
            -Body '{"skip_script": true}' -TimeoutSec 20 | Out-Null
        Say 'ok' 'Arret propre demande (modele decharge, programmes et VM arretes).'
        [void](Wait-Agent { -not (Test-AgentUrl 'http://127.0.0.1:8787/status' 800) } 10 'Fermeture du serveur')
    } catch {}
}
# Le superviseur d'abord (sinon il relancerait le serveur), puis le serveur
$left = @(Get-Procs "*$R*superviseur.py*", "*$R*backend*main.py*" | Where-Object { $_.Name -match '^pythonw?\.exe$' -and -not $Keep[[int64]$_.ProcessId] -and (Test-Mine $_) })
foreach ($p in $left) { Stop-Process -Id $p.ProcessId -Force }
if ($left.Count) { Say 'ok' ("{0} processus du serveur termine(s)." -f $left.Count) } else { Say 'ok' 'Serveur arrete.' }

# ---------- 2. Programmes lancés par l'IA ----------
Step 2 'Programmes lances par l''IA'
$n = 0
foreach ($p in @(Get-Own)) { Stop-Process -Id $p.ProcessId -Force; $n++ }
Say 'ok' ("{0} programme(s) ferme(s) (serveurs MCP, scripts, navigateur pilote)." -f $n)

# ---------- 3. Conteneurs Docker ----------
Step 3 'Sandbox et machine virtuelle'
Stop-IfReopened
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Say 'skip' 'Docker absent.' }
elseif (-not (Get-Process -Name 'com.docker.backend', 'dockerd' -ErrorAction SilentlyContinue)) { Say 'skip' 'Docker ne tourne pas.' }
else {
    $vm = Invoke-Docker 'ps -q --filter "name=^local-agent-vm$"'
    if ($null -eq $vm) { Say 'skip' 'Docker ne repond pas.' }
    else {
        foreach ($id in $vm) { $null = Invoke-Docker "stop -t 5 $id" 15000 }
        if ($vm.Count) { Say 'ok' 'Machine virtuelle arretee (tout est conserve pour la prochaine fois).' }
        $ids = @((Invoke-Docker 'ps -aq --filter "ancestor=local-agent-sandbox"') + (Invoke-Docker 'ps -aq --filter "label=local-agent-process"') | Where-Object { $_ } | Select-Object -Unique)
        foreach ($id in $ids) { $null = Invoke-Docker "rm -f $id" 15000 }
        Say 'ok' ("{0} conteneur(s) de sandbox arrete(s)." -f $ids.Count)
    }
}

# ---------- 4. Fenêtre de l'IA ----------
Step 4 'Fenetre de l''application'
if (-not $KeepWindow) {
    $w = @(Get-Procs '*AgentIA\fenetre*')
    foreach ($p in $w) { Stop-Process -Id $p.ProcessId -Force }
    Say 'ok' $(if ($w.Count) { 'Fenetre fermee.' } else { 'Aucune fenetre ouverte.' })
} else { Say 'skip' 'Fenetre conservee.' }

# ---------- 5. Ollama ----------
Step 5 'Ollama'
Stop-IfReopened
if (-not $KeepOllama) {
    $o = @(Get-Process -Name 'ollama app', 'ollama', 'ollama_llama_server' -ErrorAction SilentlyContinue)
    $o | Stop-Process -Force
    Say 'ok' $(if ($o.Count) { 'Ollama ferme (memoire graphique liberee).' } else { 'Ollama ne tournait pas.' })
} else { Say 'skip' 'Ollama conserve.' }

# ---------- 6. Docker Desktop ----------
Step 6 'Docker Desktop'
Stop-IfReopened
if (-not $KeepDocker) {
    $dd = @(Get-Process -Name 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' -ErrorAction SilentlyContinue)
    $autres = if ($dd.Count) { Invoke-Docker 'ps -q' }      # ceux de NoctysAI sont déjà arrêtés
    if ($autres.Count) { Say 'skip' ("Docker Desktop reste ouvert : {0} autre(s) conteneur(s) en marche, qui ne sont pas a NoctysAI." -f $autres.Count) }
    elseif ($dd.Count) {
        $null = Invoke-Docker 'desktop stop' 25000
        Start-Sleep -Seconds 1
        Get-Process -Name 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' -ErrorAction SilentlyContinue | Stop-Process -Force
        Say 'ok' 'Docker Desktop ferme.'
    } else { Say 'skip' 'Docker Desktop ne tournait pas.' }
} else { Say 'skip' 'Docker Desktop conserve.' }

Complete-Stop
if (-not $Quiet) {
    Write-Host ''
    Write-Host ('  ' + (Get-AgentBar 1 26)) -ForegroundColor Magenta -NoNewline
    Write-Host ' 100 %' -ForegroundColor DarkGray
    Write-AgentPanel 'Tout est arrete' @('L''IA, ses programmes, ses conteneurs et sa fenetre sont fermes.', 'Pour la relancer : icone « NoctysAI » du bureau.') 'Green'
    if (-not $NoPause) { Write-Host ''; Write-Host '  Fermeture dans 5 secondes...' -ForegroundColor DarkGray; Start-Sleep -Seconds 5 }
}
exit 0
