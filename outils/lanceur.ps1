# Lance NoctysAI : Ollama, Docker, environnement Python, serveur, puis la fenêtre de l'application.
#   lanceur.ps1            fenêtre visible avec les étapes, les barres de progression et les infos en direct
#   lanceur.ps1 -Silent    aucune fenêtre (icône du bureau) ; en cas d'erreur, un message et le journal s'ouvrent
param([switch]$Silent)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'ui.ps1')
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Root
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') | Out-Null
$Log = Join-Path $Root 'logs\lancement.log'
"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Lancement" | Out-File $Log -Encoding utf8
$Py = Join-Path $Root 'venv\Scripts\python.exe'
$Url = 'http://127.0.0.1:8787/'
$Total = 6
$Started = Get-Date

function Say([string]$status, [string]$text) {
    Add-Content -Path $Log -Value "  [$status] $text" -Encoding utf8
    if (-not $Silent) { Write-AgentLine $status $text }
}
function Step([int]$i, [string]$name) {
    Add-Content -Path $Log -Value "--- $i/$Total $name" -Encoding utf8
    if (-not $Silent) { Write-AgentProgress $i $Total $name }
}
# Mode d'ouverture choisi à l'installation (modifiable dans Réglages) : app = fenêtre dédiée, navigateur = onglet
function Get-UiMode {
    try { $m = (Get-Content (Join-Path $Root 'lancement.json') -Raw -Encoding UTF8 | ConvertFrom-Json).mode } catch { $m = '' }
    if ($m -eq 'navigateur') { 'navigateur' } else { 'app' }
}
# Navigateur Chromium installé (Chrome ou Brave, jamais Edge), trouvé par le registre puis par les chemins habituels
function Find-AppBrowser {
    foreach ($exe in 'chrome.exe', 'brave.exe') {
        foreach ($key in "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe",
                         "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe",
                         "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\$exe") {
            try {
                $p = (Get-ItemProperty -Path $key -ErrorAction Stop).'(default)'
                if ($p) { $p = $p.Trim('"'); if (Test-Path $p) { return $p } }
            } catch {}
        }
    }
    $cands = @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
        "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe")
    return ($cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1)
}
# Mode « app » : une vraie fenêtre à part (sans onglets ni barre d'adresse), via le mode --app de Chromium,
# avec son propre profil (fermée proprement par « Tout fermer », séparée de tes onglets). Le fichier
# « First Run » et --no-first-run évitent l'écran d'accueil du navigateur. Sans Chromium : onglet normal.
function Open-AppWindow([string]$target) {
    if ((Get-UiMode) -eq 'navigateur') { Start-Process $target; return }
    $browser = Find-AppBrowser
    if ($browser) {
        $appProfile = Join-Path $env:LOCALAPPDATA 'AgentIA\fenetre'
        New-Item -ItemType Directory -Force -Path $appProfile | Out-Null
        $sentinel = Join-Path $appProfile 'First Run'
        if (-not (Test-Path $sentinel)) { Set-Content -Path $sentinel -Value '' -Encoding ascii }
        Add-Content -Path $Log -Value "  [info] fenetre app : $browser" -Encoding utf8
        Start-Process -FilePath $browser -ArgumentList @("--app=`"$target`"", "--user-data-dir=`"$appProfile`"", '--window-size=1440,900',
            '--no-first-run', '--no-default-browser-check', '--disable-sync', '--hide-crash-restore-bubble', '--disable-session-crashed-bubble')
    } else {
        Add-Content -Path $Log -Value '  [warn] aucun navigateur Chromium trouve : ouverture dans le navigateur par defaut' -Encoding utf8
        Start-Process $target
    }
}

# Réglages mémoire d'Ollama (aussi enregistrés de façon permanente par l'installation)
$env:OLLAMA_FLASH_ATTENTION = '1'
$env:OLLAMA_KV_CACHE_TYPE = 'q8_0'
$env:OLLAMA_KEEP_ALIVE = '1h'
$env:OLLAMA_GPU_OVERHEAD = '1073741824'   # 1 Go garde pour Windows : evite les plantages EOF
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_MAX_LOADED_MODELS = '1'
# Réglages gardés par NoctysAI (mode compatibilité, profil de la machine) : ils passent après les valeurs ci-dessus
try {
    $oe = (Get-Content (Join-Path $Root 'lancement.json') -Raw -Encoding UTF8 | ConvertFrom-Json).ollama_env
    if ($oe) { foreach ($p in $oe.PSObject.Properties) { if ($p.Name -like 'OLLAMA_*') { Set-Item -Path "env:$($p.Name)" -Value ([string]$p.Value) } } }
} catch {}

if (-not $Silent) {
    try { $Host.UI.RawUI.BackgroundColor = 'Black'; $Host.UI.RawUI.ForegroundColor = 'Gray' } catch {}
    Show-AgentBanner 'Lancement' 'Ollama, Docker, Python, serveur : je m''occupe de tout.'
}

# ---------- 1. Déjà lancée ? ----------
Step 1 'Verification'
if (Test-AgentUrl ($Url + 'status')) {
    Say 'ok' "L'IA tourne deja : ouverture de la fenetre."
    Open-AppWindow $Url
    if (-not $Silent) { Start-Sleep -Seconds 2 }
    exit 0
}
Say 'info' "Dossier : $Root"
# Fenêtre de démarrage tout de suite : elle bascule seule sur l'interface quand tout est prêt
$splash = 'file:///' + ((Join-Path $Root 'static\demarrage.html') -replace '\\', '/' -replace ' ', '%20')
Open-AppWindow $splash
Say 'ok' 'Fenetre de demarrage ouverte.'

# ---------- 2. Ollama ----------
Step 2 'Ollama (le cerveau)'
if (-not (Test-AgentUrl 'http://127.0.0.1:11434/api/tags')) {
    $app = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'      # le moteur seul, sans fenetre
    if (Test-Path $app) { Start-Process -FilePath $app -ArgumentList 'serve' -WindowStyle Hidden }
    elseif (Get-Command ollama -ErrorAction SilentlyContinue) { Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden }
    else { Say 'fail' "Ollama n'est pas installe : relance Setup-NoctysAI." }
    $ok = Wait-Agent { Test-AgentUrl 'http://127.0.0.1:11434/api/tags' } 40 'Demarrage d''Ollama'
    if ($ok) { Say 'ok' 'Ollama demarre.' } else { Say 'warn' 'Ollama ne repond pas encore : on continue, il rattrapera.' }
} else { Say 'ok' 'Ollama deja en marche.' }
try {
    $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3
    $n = @($tags.models).Count
    $big = @($tags.models | Sort-Object size -Descending | Select-Object -First 1)
    if ($n -gt 0) { Say 'info' ("{0} modele(s) installe(s), le plus gros : {1} ({2:N1} Go)" -f $n, $big[0].name, ($big[0].size / 1GB)) }
    else { Say 'warn' 'Aucun modele installe : relance Setup-NoctysAI (ou onglet Modeles).' }
} catch {}
try {
    $gpu = & nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1
    if ($gpu) { $g = $gpu -split ',\s*'; Say 'info' ("Carte graphique : {0} ({1} / {2} Mo utilises)" -f $g[0], $g[1], $g[2]) }
} catch {}

# ---------- 3. Docker ----------
Step 3 'Docker (sandbox et machine virtuelle)'
$dockerUp = $false
# « docker info » peut rester bloque longtemps : seulement si Docker tourne, et 4 secondes au plus
if ((Get-Command docker -ErrorAction SilentlyContinue) -and (Get-Process -Name 'com.docker.backend' -ErrorAction SilentlyContinue)) {
    try {
        $di = Start-Process -FilePath 'docker' -ArgumentList 'info' -WindowStyle Hidden -PassThru
        $null = $di.Handle
        if ($di.WaitForExit(4000)) { $dockerUp = ($di.ExitCode -eq 0) } else { $di.Kill() }
    } catch {}
}
if ($dockerUp) { Say 'ok' 'Docker deja en marche.' }
elseif (Get-Process -Name 'Docker Desktop', 'com.docker.backend' -ErrorAction SilentlyContinue) {
    Say 'ok' 'Docker Desktop demarre deja (on ne le relance pas).'
}
elseif (Test-Path "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe") {
    Start-Process -FilePath "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
    Say 'ok' 'Docker Desktop demarre en arriere-plan (la sandbox bascule toute seule dessus).'
} else { Say 'warn' 'Docker absent : la sandbox fonctionne en mode local.' }
Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c "' + (Join-Path $Root 'outils\build_images.bat') + '"') -WindowStyle Hidden
Say 'info' 'Images de la sandbox et de la VM : mises a jour en arriere-plan (journal : logs\images.log).'

# ---------- 4. Python ----------
Step 4 'Environnement Python'
$envLog = Join-Path $Root 'logs\environnement.log'
if ($Silent) {
    # Redirige par cmd : PowerShell transformerait chaque ligne d'information en fausse erreur
    $ep = Start-Process -FilePath 'cmd.exe' -WindowStyle Hidden -PassThru -ArgumentList ('/c ""' + (Join-Path $Root 'setup_env.bat') + '" > "' + $envLog + '" 2>&1"')
    $null = $ep.Handle
    $ep.WaitForExit()
    $envCode = $ep.ExitCode
} else {
    & cmd.exe /c ('"' + (Join-Path $Root 'setup_env.bat') + '"')
    $envCode = $LASTEXITCODE
}
if ($envCode -ne 0 -or -not (Test-Path $Py)) {
    Say 'fail' "L'environnement Python n'est pas pret."
    if ($Silent) { Show-AgentError "Le lancement a echoue pendant la preparation de Python. Le journal va s'ouvrir : l'erreur est a la fin." $envLog }
    else { Read-Host '  Appuie sur Entree pour fermer' }
    exit 1
}
Say 'ok' 'Bibliotheques pretes.'

# ---------- 5. Serveur ----------
Step 5 'Serveur de l''IA'
$out = Join-Path $Root 'logs\serveur.log'
$err = Join-Path $Root 'logs\serveur-erreurs.log'
# Le superviseur lance le serveur et le relance s'il plante ou demande un redémarrage
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
$proc = Start-Process -FilePath $Py -ArgumentList 'outils\superviseur.py' -WorkingDirectory $Root -WindowStyle Hidden `
    -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
Say 'info' ("Serveur lance (processus {0})." -f $proc.Id)
$ok = Wait-Agent { (Test-AgentUrl ($Url + 'status')) -or $proc.HasExited } 90 'Le serveur se prepare'
if (-not $ok -or $proc.HasExited) {
    Say 'fail' 'Le serveur ne demarre pas.'
    if (-not $Silent) {
        Write-Host ''
        Write-Host '  Dernieres lignes du journal :' -ForegroundColor Yellow
        if (Test-Path $err) { Get-Content $err -Tail 15 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkYellow } }
        Read-Host '  Appuie sur Entree pour fermer'
    } else { Show-AgentError "Le serveur de l'IA ne demarre pas. Le journal va s'ouvrir." $err }
    exit 1
}
Say 'ok' 'Serveur pret.'

# ---------- 6. Prêt ----------
Step 6 'Pret'
$secs = [int]((Get-Date) - $Started).TotalSeconds
$info = @("Interface : $Url", "Demarrage en $secs s")
try {
    $st = Invoke-RestMethod -Uri ($Url + 'status') -TimeoutSec 3
    $info += ('Ollama : ' + $(if ($st.ollama) { 'en ligne' } else { 'hors ligne' }))
    $info += "Sandbox : $($st.sandbox_mode)"
} catch {}
$info += 'Arreter : bouton d''arret de l''interface, ou stop_all.bat'
Add-Content -Path $Log -Value ($info -join ' | ') -Encoding utf8
if (-not $Silent) {
    Write-Host ('  ' + (Get-AgentBar 1 26)) -ForegroundColor Magenta -NoNewline
    Write-Host ' 100 %' -ForegroundColor DarkGray
    Write-AgentPanel 'L''IA est prete' $info 'Green'
    Write-Host ''
    Write-Host '  Cette fenetre se ferme toute seule dans 6 secondes...' -ForegroundColor DarkGray
    Start-Sleep -Seconds 6
}
exit 0
