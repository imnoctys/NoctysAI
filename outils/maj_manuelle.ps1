# Mise à jour manuelle et rapide de NoctysAI (secours si la mise à jour depuis l'application ne passe pas).
#   maj_manuelle.ps1                   le zip NoctysAI-*.zip le plus récent des Téléchargements
#   maj_manuelle.ps1 -Zip chemin.zip   un zip précis
#   maj_manuelle.ps1 -Dossier D:\...   le dossier de NoctysAI (sinon : trouvé via l'icône du bureau)
# Ne touche jamais : venv, memory, conversations, workspace, logs, plugins, skills, tasks, sauvegardes, .env, réglages perso.
#   maj_manuelle.ps1 -Source D:\...   un dossier NoctysAI deja extrait (utilise par l'assistant d'installation)
param([string]$Zip = '', [string]$Dossier = '', [string]$Source = '', [switch]$SansRelance)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Say([string]$t, [string]$c = 'Gray') { Write-Host "  $t" -ForegroundColor $c }
Write-Host ''
Write-Host '  NoctysAI  |  mise a jour rapide' -ForegroundColor Magenta
Write-Host ''

# ---------- 1. Où est NoctysAI ? ----------
function Test-Noctys([string]$d) { $d -and (Test-Path (Join-Path $d 'backend\main.py')) }
if (-not (Test-Noctys $Dossier)) {
    $Dossier = ''
    $here = Split-Path -Parent $PSScriptRoot
    if (Test-Noctys $here) { $Dossier = $here }
}
if (-not $Dossier) {
    $sh = New-Object -ComObject WScript.Shell
    foreach ($lnk in @("$env:USERPROFILE\Desktop\NoctysAI.lnk", "$env:PUBLIC\Desktop\NoctysAI.lnk",
                       "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\NoctysAI.lnk")) {
        if (Test-Path $lnk) {
            $s = $sh.CreateShortcut($lnk)
            foreach ($cand in @($s.WorkingDirectory, (Split-Path -Parent ($s.Arguments.Trim('"', ' '))), (Split-Path -Parent $s.TargetPath))) {
                if (Test-Noctys $cand) { $Dossier = $cand; break }
            }
        }
        if ($Dossier) { break }
    }
}
if (-not $Dossier) {
    foreach ($cand in @('D:\IA\NoctysAI\NoctysAI', 'D:\IA\NoctysAI', "$env:USERPROFILE\NoctysAI", 'C:\NoctysAI')) { if (Test-Noctys $cand) { $Dossier = $cand; break } }
}
if (-not $Dossier) { Say 'Dossier de NoctysAI introuvable. Relance avec : -Dossier "chemin\de\NoctysAI"' 'Red'; exit 1 }
$Dossier = (Resolve-Path $Dossier).Path
Say "Dossier : $Dossier"
$avant = (Get-Content (Join-Path $Dossier 'VERSION') -Raw -ErrorAction SilentlyContinue)
if ($avant) { $avant = $avant.Trim() } else { $avant = '?' }

# ---------- 2. Quel zip (ou quel dossier deja extrait) ? ----------
$tmp = ''
if ($Source -and (Test-Noctys $Source)) {
    $src = (Resolve-Path $Source).Path
    Say "Nouvelle version : dossier $src"
} else {
    if (-not $Zip) {
        $dl = @("$env:USERPROFILE\Downloads", "$env:USERPROFILE\Téléchargements") | Where-Object { Test-Path $_ }
        $z = Get-ChildItem -Path $dl -Filter 'NoctysAI*.zip' -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^NoctysAI(-\d{4}\.\d{2}\.\d{2})?( \(\d+\))?\.zip$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($z) { $Zip = $z.FullName }
    }
    if (-not $Zip -or -not (Test-Path $Zip)) { Say 'Aucun zip NoctysAI trouvé dans tes Téléchargements.' 'Red'; exit 1 }
    Say "Nouvelle version : $(Split-Path -Leaf $Zip)"
    # ---------- 3. Extraction et vérification ----------
    $tmp = Join-Path $env:TEMP ('noctys-maj-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    Expand-Archive -Path $Zip -DestinationPath $tmp -Force
    $src = Get-ChildItem -Path $tmp -Recurse -Filter 'main.py' | Where-Object { $_.Directory.Name -eq 'backend' } | Select-Object -First 1
    if (-not $src) { Say "Ce zip ne contient pas NoctysAI." 'Red'; Remove-Item $tmp -Recurse -Force; exit 1 }
    $src = $src.Directory.Parent.FullName
}
if ((Resolve-Path $src).Path -eq (Resolve-Path $Dossier).Path) { Say 'Cette version est deja celle du dossier : rien a copier.' 'Green'; exit 0 }
$apres = (Get-Content (Join-Path $src 'VERSION') -Raw).Trim()
Say "$avant  ->  $apres" 'Cyan'

# ---------- 4. Arrêt du serveur seulement (Ollama, Docker et la fenêtre restent) ----------
$port = 8787
try { $m = Select-String -Path (Join-Path $Dossier 'config.yaml') -Pattern '^\s*port:\s*(\d+)' | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } } catch {}
$up = { try { Invoke-RestMethod "http://127.0.0.1:$port/health" -TimeoutSec 2 | Out-Null; $true } catch { $false } }
if (& $up) {
    Say 'Arret du serveur...'
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$port/system/shutdown" -Method Post -ContentType 'application/json' -Body '{"skip_script": true}' -TimeoutSec 15 | Out-Null } catch {}
    for ($i = 0; $i -lt 20 -and (& $up); $i++) { Start-Sleep -Milliseconds 500 }
}
# Si le serveur traîne : seulement ses processus (superviseur et main.py de CE dossier), jamais ce script
$self = $PID
Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $self -and $_.CommandLine -and ($_.CommandLine -like '*superviseur.py*' -or $_.CommandLine -like '*backend*main.py*') -and
    ($_.ExecutablePath -like "$Dossier*" -or $_.CommandLine -like "*$Dossier*")
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# ---------- 5. Sauvegarde puis copie (robocopy : seulement ce qui a changé) ----------
$upd = Join-Path $Dossier '_mises_a_jour'
New-Item -ItemType Directory -Force -Path $upd | Out-Null
$bk = Join-Path $upd ("avant-$avant-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$xd = @('venv', '.venv', 'memory', 'conversations', 'workspace', 'logs', 'plugins', 'skills', 'tasks', '_packages', '_backups', '_mises_a_jour', 'sauvegardes', 'voices', '.git', '__pycache__')
$xf = @('.env', '.env.*', 'langages.json', 'lancement.json', 'stockage.json', 'installation.json', '*.pyc')
Say 'Sauvegarde du code actuel...'
& robocopy $Dossier $bk /E /XD @xd /XF @xf /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
Say 'Copie du nouveau code...'
# Un programme ouvert ne peut pas etre ecrase, mais il peut etre renomme : la fenetre ouverte continue, la suivante sera la nouvelle
Get-ChildItem -LiteralPath $Dossier -Filter 'NoctysAI.ancien-*.exe' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
if ((Test-Path (Join-Path $Dossier 'NoctysAI.exe')) -and (Test-Path (Join-Path $src 'NoctysAI.exe'))) { try { Rename-Item -LiteralPath (Join-Path $Dossier 'NoctysAI.exe') -NewName ('NoctysAI.ancien-' + (Get-Date -Format 'HHmmss') + '.exe') -ErrorAction Stop } catch {} }
& robocopy $src $Dossier /E /XD @xd /XF @xf /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null
$code = $LASTEXITCODE
foreach ($vieux in 'Installer NoctysAI.bat', 'install.bat', 'Compagnon.bat') { $v = Join-Path $Dossier $vieux; if ((Test-Path -LiteralPath $v) -and -not (Test-Path -LiteralPath (Join-Path $src $vieux))) { Remove-Item -LiteralPath $v -Force -ErrorAction SilentlyContinue } }
# Fichiers venus d'un zip telecharge : retire la marque « venant d'Internet » (sinon Windows demande a chaque lancement)
Get-ChildItem -LiteralPath $Dossier -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
if ($code -ge 8) {
    Say "La copie a echoue (code $code) : remise de l'ancienne version..." 'Red'
    & robocopy $bk $Dossier /E /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null
    exit 1
}
@{ version = $apres; from = $avant; date = [double](Get-Date -UFormat %s); mode = 'manuelle'; backup = (Split-Path -Leaf $bk) } |
    ConvertTo-Json | Set-Content -Path (Join-Path $upd 'derniere.json') -Encoding UTF8
# On garde les 3 dernières sauvegardes
Get-ChildItem $upd -Directory -Filter 'avant-*' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 3 | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

# ---------- 6. Bibliothèques (seulement si requirements.txt a changé) ----------
$py = Join-Path $Dossier 'venv\Scripts\python.exe'
$req = Join-Path $Dossier 'requirements.txt'; $oldReq = Join-Path $bk 'requirements.txt'
if ((Test-Path $py) -and (Test-Path $oldReq) -and ((Get-FileHash $req).Hash -ne (Get-FileHash $oldReq).Hash)) {
    Say 'Nouvelles bibliotheques Python (uv, en parallele)...'
    $uv = Join-Path $Dossier 'venv\Scripts\uv.exe'
    if (-not (Test-Path $uv)) { & $py -m pip install 'uv>=0.5' -q --disable-pip-version-check 2>$null | Out-Null }
    $env:UV_LINK_MODE = 'copy'
    if (Test-Path $uv) { & $uv pip install --python $py -q -r $req } else { & $py -m pip install --disable-pip-version-check -q -r $req }
}
# Icone du bureau et du menu Demarrer : recreee si elle a disparu, et son image reparee
$rac = Join-Path $Dossier 'outils\creer_raccourci.ps1'
if (Test-Path $rac) { try { & powershell -NoProfile -ExecutionPolicy Bypass -File $rac -Racine $Dossier -Silencieux -SiAbsent | Out-Null; Say 'Icone NoctysAI verifiee.' } catch {} }
$ins = Join-Path $Dossier 'outils\inscription_windows.ps1'
if (Test-Path $ins) { try { & powershell -NoProfile -ExecutionPolicy Bypass -File $ins -Racine $Dossier | Out-Null } catch {} }
Say "NoctysAI $apres est installee." 'Green'

# ---------- 7. Relance ----------
if (-not $SansRelance) {
    $vbs = Join-Path $Dossier 'NoctysAI.vbs'
    if (Test-Path $vbs) { Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$vbs`""; Say 'Relance de NoctysAI...' }
}
Start-Sleep -Seconds 2
exit 0
