# Installateur « classique » de NoctysAI (secours) : utilisé si l'installateur plein écran
# (outils\installateur.py) ne peut pas démarrer. Lancé par outils\installer.ps1. Compatible Windows PowerShell 5.1 (inclus dans Windows 10/11).
# Tout est journalisé dans logs\installation.log.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Root
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') | Out-Null
$Log = Join-Path $Root 'logs\installation.log'
"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Installation dans $Root" | Out-File $Log -Encoding utf8

$MainModel = 'huihui_ai/Qwen3.8-abliterated:27b-q3_K'
$EmbedModel = 'nomic-embed-text'
$OllamaUrl = 'http://127.0.0.1:11434'
$TotalSteps = 14
$script:StepIndex = 0
$script:StepStart = Get-Date
$script:Results = New-Object System.Collections.ArrayList
$script:Critical = $false
$Started = Get-Date

# ======================================================================
#  Affichage
# ======================================================================

function Write-Log([string]$text) { Add-Content -Path $Log -Value $text -Encoding utf8 }

function Get-Width {
    try { return [Math]::Max(60, [Console]::WindowWidth - 1) } catch { return 100 }
}

function Get-Bar([double]$frac, [int]$width = 28) {
    if ($frac -lt 0) { $frac = 0 }
    if ($frac -gt 1) { $frac = 1 }
    $n = [int][Math]::Round($frac * $width)
    return ([string][char]0x2588 * $n) + ([string][char]0x2591 * ($width - $n))
}

function Format-Size([double]$bytes) {
    if ($bytes -ge 1GB) { return '{0:N1} Go' -f ($bytes / 1GB) }
    if ($bytes -ge 1MB) { return '{0:N0} Mo' -f ($bytes / 1MB) }
    if ($bytes -ge 1KB) { return '{0:N0} Ko' -f ($bytes / 1KB) }
    return '{0:N0} o' -f $bytes
}

function Format-Duration([double]$seconds) {
    if ($seconds -lt 0 -or [double]::IsInfinity($seconds) -or [double]::IsNaN($seconds)) { return '?' }
    $s = [int]$seconds
    if ($s -ge 3600) { return '{0} h {1:D2}' -f [int][Math]::Floor($s / 3600), [int][Math]::Floor(($s % 3600) / 60) }
    if ($s -ge 60) { return '{0} min {1:D2} s' -f [int][Math]::Floor($s / 60), ($s % 60) }
    return "$s s"
}

# Ligne « en direct » : réécrite sur place à chaque mise à jour
function Show-Live([string]$text) {
    $w = Get-Width
    if ($text.Length -gt $w) { $text = $text.Substring(0, $w - 1) + [char]0x2026 }
    [Console]::Write("`r" + $text.PadRight($w))
}

function Clear-Live {
    $w = Get-Width
    [Console]::Write("`r" + (' ' * $w) + "`r")
}

function Start-Step([string]$name) {
    $script:StepIndex++
    $script:StepName = $name
    $script:StepStart = Get-Date
    $pct = [int](100 * ($script:StepIndex - 1) / $TotalSteps)
    try { $Host.UI.RawUI.WindowTitle = "Installation de NoctysAI - $pct % - $name" } catch {}
    Write-Host ''
    Write-Host ('  {0} {1,3} %   ' -f (Get-Bar ($pct / 100) 24), $pct) -ForegroundColor DarkCyan -NoNewline
    Write-Host ('Etape {0}/{1} : {2}' -f $script:StepIndex, $TotalSteps, $name) -ForegroundColor White
    Write-Log "--- Etape $($script:StepIndex)/$TotalSteps : $name"
}

function End-Step([string]$status, [string]$detail) {
    Clear-Live
    $took = ((Get-Date) - $script:StepStart).TotalSeconds
    switch ($status) {
        'ok'   { $tag = '[ OK ]'; $color = 'Green' }
        'skip' { $tag = '[ -- ]'; $color = 'DarkGray' }
        'warn' { $tag = '[ !! ]'; $color = 'Yellow' }
        default { $tag = '[ XX ]'; $color = 'Red' }
    }
    $suffix = ''
    if ($took -ge 5) { $suffix = '  (' + (Format-Duration $took) + ')' }
    Write-Host ('    {0} {1}{2}' -f $tag, $detail, $suffix) -ForegroundColor $color
    [void]$script:Results.Add([pscustomobject]@{ Step = $script:StepName; Status = $status; Detail = $detail })
    Write-Log "    $tag $detail"
}

function Update-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Test-Command([string]$name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Install-WithWinget([string]$id, [string]$label, [string]$url) {
    if (-not (Test-Command 'winget')) {
        End-Step 'fail' "$label manquant et winget indisponible : installe-le depuis $url"
        return $false
    }
    Write-Host "    Installation de $label via winget (sa propre barre de progression s'affiche ci-dessous)..." -ForegroundColor Gray
    winget install -e --id $id --accept-package-agreements --accept-source-agreements --silent
    $code = $LASTEXITCODE
    Update-Path
    Write-Log "winget $id -> code $code"
    return ($code -eq 0)
}

function Test-Ollama {
    try { Invoke-RestMethod -Uri "$OllamaUrl/api/version" -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

# Téléchargement d'un modèle par l'API d'Ollama, pour lire la progression octet par octet
function Invoke-ModelPull([string]$name) {
    $req = [System.Net.HttpWebRequest]::Create("$OllamaUrl/api/pull")
    $req.Method = 'POST'
    $req.ContentType = 'application/json'
    $req.Timeout = [System.Threading.Timeout]::Infinite
    $req.ReadWriteTimeout = 900000
    $body = [System.Text.Encoding]::UTF8.GetBytes((@{ name = $name; stream = $true } | ConvertTo-Json -Compress))
    $out = $req.GetRequestStream(); $out.Write($body, 0, $body.Length); $out.Close()
    $resp = $req.GetResponse()
    $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
    $lastBytes = 0.0; $lastTime = Get-Date; $speed = 0.0; $layer = ''
    try {
        while (-not $reader.EndOfStream) {
            $line = $reader.ReadLine()
            if (-not $line) { continue }
            $j = $line | ConvertFrom-Json
            if ($j.error) { throw $j.error }
            if ($j.digest -and $j.digest -ne $layer) { $layer = $j.digest; $lastBytes = 0.0; $lastTime = Get-Date }
            if ($j.total -and $j.completed -ne $null -and $j.total -gt 1MB) {
                $now = Get-Date
                $dt = ($now - $lastTime).TotalSeconds
                if ($dt -ge 0.7) {
                    $inst = ($j.completed - $lastBytes) / $dt
                    if ($speed -le 0) { $speed = $inst } else { $speed = 0.7 * $speed + 0.3 * $inst }
                    $lastBytes = [double]$j.completed; $lastTime = $now
                }
                $frac = $j.completed / $j.total
                $eta = '?'
                if ($speed -gt 0) { $eta = Format-Duration (($j.total - $j.completed) / $speed) }
                Show-Live ('    {0} {1,3} %   {2} / {3}   {4}/s   reste {5}' -f (Get-Bar $frac 30), [int]($frac * 100),
                    (Format-Size $j.completed), (Format-Size $j.total), (Format-Size $speed), $eta)
                try { $Host.UI.RawUI.WindowTitle = "Installation de NoctysAI - modele {0} %" -f [int]($frac * 100) } catch {}
            } elseif ($j.status) {
                Show-Live ('    ' + $j.status)
            }
        }
    } finally {
        $reader.Close(); $resp.Close()
    }
}

# ======================================================================
#  Début
# ======================================================================

. (Join-Path $PSScriptRoot 'ui.ps1')
Show-AgentBanner 'Installation' 'Tout ce qu''il faut, en une fois. Les etapes deja faites sont sautees.'
Write-Host '   Journal complet : logs\installation.log' -ForegroundColor DarkGray

# ---------- 1. Machine ----------
Start-Step 'Ta machine'
$ramGb = [Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
$gpu = ''
$vramMb = 0
try {
    $smi = & nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null
    if ($smi) { $parts = ($smi | Select-Object -First 1).Split(','); $gpu = $parts[0].Trim(); $vramMb = [int]$parts[1].Trim() }
} catch {}
$drive = (Get-Item $env:USERPROFILE).PSDrive
$freeGb = [Math]::Round($drive.Free / 1GB)
$machine = "$ramGb Go de RAM, $freeGb Go libres sur $($drive.Name):"
if ($gpu) { $machine = "$gpu ($([Math]::Round($vramMb / 1024)) Go), " + $machine }
if ($ramGb -lt 30) {
    End-Step 'warn' "$machine - moins de 32 Go de RAM : le modele de 24 Go risque d'etre lent"
} elseif ($freeGb -lt 35) {
    End-Step 'warn' "$machine - prevois environ 35 Go libres pour tout installer"
} else {
    End-Step 'ok' $machine
}

# ---------- 2. Python ----------
Start-Step 'Python'
function Get-PythonVersion {
    try {
        $v = & python -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
        if ($LASTEXITCODE -eq 0 -and $v) { return [version]$v.Trim() }
    } catch {}
    return $null
}
$pyVersion = Get-PythonVersion
if ($pyVersion -and $pyVersion -ge [version]'3.10') {
    End-Step 'skip' "deja installe (Python $pyVersion)"
} else {
    if (Install-WithWinget 'Python.Python.3.12' 'Python 3.12' 'https://www.python.org/downloads/') {
        $pyVersion = Get-PythonVersion
        if ($pyVersion) { End-Step 'ok' "Python $pyVersion installe" }
        else { End-Step 'warn' 'Python installe : ferme cette fenetre et relance Setup-NoctysAI pour qu''il soit detecte' ; $script:Critical = $true }
    } elseif ($script:Results[-1].Step -ne 'Python') {
        End-Step 'fail' 'installation de Python echouee (voir le message ci-dessus)'; $script:Critical = $true
    } else { $script:Critical = $true }
}

# ---------- 3. Git ----------
Start-Step 'Git'
if (Test-Command 'git') { End-Step 'skip' 'deja installe' }
elseif (Install-WithWinget 'Git.Git' 'Git' 'https://git-scm.com/download/win') { End-Step 'ok' 'installe' }
elseif ($script:Results[-1].Step -ne 'Git') { End-Step 'warn' 'non installe : seule l''installation de plugins GitHub sera indisponible' }

# ---------- 4. Ollama ----------
Start-Step 'Ollama'
if (Test-Command 'ollama') { End-Step 'skip' 'deja installe' }
elseif (Install-WithWinget 'Ollama.Ollama' 'Ollama' 'https://ollama.com/download/windows') { End-Step 'ok' 'installe' }
elseif ($script:Results[-1].Step -ne 'Ollama') { End-Step 'fail' 'Ollama est indispensable : installe-le depuis https://ollama.com/download/windows'; $script:Critical = $true }

# ---------- 5. Docker ----------
Start-Step 'Docker Desktop (sandbox isolee, optionnel)'
if (Test-Command 'docker') { End-Step 'skip' 'deja installe' }
elseif (Install-WithWinget 'Docker.DockerDesktop' 'Docker Desktop' 'https://www.docker.com/products/docker-desktop/') {
    End-Step 'ok' 'installe (un redemarrage de Windows peut etre necessaire)'
} elseif ($script:Results[-1].Step -notlike 'Docker*') { End-Step 'warn' 'non installe : la sandbox fonctionnera en mode local' }

# ---------- 5b. Node.js et uv (serveurs MCP) ----------
Start-Step 'Node.js et uv (serveurs MCP de l''onglet Extensions, optionnel)'
$hasNode = Test-Command 'npx'
$hasUv = Test-Command 'uvx'
if ($hasNode -and $hasUv) { End-Step 'skip' 'Node.js et uv deja installes' }
elseif (-not (Test-Command 'winget')) {
    End-Step 'warn' 'winget indisponible : installe Node.js (nodejs.org) et uv (docs.astral.sh/uv) si tu veux ces serveurs MCP'
} else {
    if (-not $hasNode) {
        Write-Host '    Installation de Node.js LTS via winget...' -ForegroundColor Gray
        winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements --silent
        Write-Log "winget OpenJS.NodeJS.LTS -> code $LASTEXITCODE"
    }
    if (-not $hasUv) {
        Write-Host '    Installation de uv via winget...' -ForegroundColor Gray
        winget install -e --id astral-sh.uv --accept-package-agreements --accept-source-agreements --silent
        Write-Log "winget astral-sh.uv -> code $LASTEXITCODE"
    }
    Update-Path
    $missing = @()
    if (-not (Test-Command 'npx')) { $missing += 'Node.js' }
    if (-not (Test-Command 'uvx')) { $missing += 'uv' }
    if ($missing.Count -eq 0) { End-Step 'ok' 'Node.js et uv prets' }
    else { End-Step 'warn' ("non installe(s) : " + ($missing -join ', ') + ' -- seuls les serveurs MCP qui en ont besoin seront indisponibles') }
}

# ---------- 6. Réglages Ollama ----------
Start-Step 'Reglages d''Ollama (memoire du contexte)'
foreach ($pair in @(@('OLLAMA_FLASH_ATTENTION', '1'), @('OLLAMA_KV_CACHE_TYPE', 'q8_0'), @('OLLAMA_KEEP_ALIVE', '1h'), @('OLLAMA_GPU_OVERHEAD', '1073741824'), @('OLLAMA_NUM_PARALLEL', '1'), @('OLLAMA_MAX_LOADED_MODELS', '1'))) {
    [Environment]::SetEnvironmentVariable($pair[0], $pair[1], 'User')
    Set-Item -Path "env:$($pair[0])" -Value $pair[1]
}
Show-Live '    Redemarrage d''Ollama pour appliquer les reglages...'
Get-Process -Name 'ollama app', 'ollama' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$engine = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
if (Test-Path $engine) { Start-Process -FilePath $engine -ArgumentList 'serve' -WindowStyle Hidden }
elseif (Test-Command 'ollama') { Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden }
$ollamaUp = $false
for ($i = 0; $i -lt 40; $i++) {
    if (Test-Ollama) { $ollamaUp = $true; break }
    Show-Live ('    Attente d''Ollama... {0} s' -f $i)
    Start-Sleep -Seconds 1
}
if ($ollamaUp) { End-Step 'ok' 'flash attention + cache q8_0 actives, Ollama pret' }
else { End-Step 'fail' 'Ollama ne repond pas : ouvre-le depuis le menu Demarrer puis relance Setup-NoctysAI'; $script:Critical = $true }

# ---------- 7 et 8. Modèles ----------
$installed = @()
if ($ollamaUp) {
    try { $installed = @((Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 10).models | ForEach-Object { $_.name }) } catch {}
}
foreach ($model in @(@($MainModel, 'Modele principal - Qwen 3.8 27B non censure (14 Go)'), @($EmbedModel, 'Modele de memoire (300 Mo)'))) {
    Start-Step $model[1]
    $name = $model[0]
    $present = $installed | Where-Object { $_ -eq $name -or $_ -eq "${name}:latest" }
    if (-not $ollamaUp) { End-Step 'fail' 'saute : Ollama ne repond pas'; continue }
    if ($present) { End-Step 'skip' "deja telecharge ($name)"; continue }
    try {
        Invoke-ModelPull $name
        End-Step 'ok' "$name telecharge"
    } catch {
        Write-Log "Erreur de telechargement : $_"
        End-Step 'fail' "telechargement echoue : $_  (relance Setup-NoctysAI : il reprend la ou il s'est arrete)"
        if ($name -eq $MainModel) { $script:Critical = $true }
    }
}

# ---------- 9. Bibliothèques Python ----------
Start-Step 'Bibliotheques Python'
$py = Join-Path $Root 'venv\Scripts\python.exe'
$envOk = $false
if (Get-PythonVersion) {
    $venvBroken = $false
    if (Test-Path $py) {
        & $py -c "import sys" 2>$null | Out-Null
        $venvBroken = ($LASTEXITCODE -ne 0)
    }
    if ($venvBroken) {
        Show-Live '    Environnement abime, recreation...'
        Remove-Item -Recurse -Force (Join-Path $Root 'venv')
    }
    if (-not (Test-Path $py)) {
        Show-Live '    Creation de l''environnement Python...'
        & python -m venv venv 2>&1 | ForEach-Object { Write-Log "$_" }
    }
    if (Test-Path $py) {
        Show-Live '    Mise a jour de pip...'
        & $py -m pip install --upgrade pip --disable-pip-version-check -q 2>&1 | ForEach-Object { Write-Log "$_" }
        $count = 0
        $errors = New-Object System.Collections.ArrayList
        & $py -m pip install -r requirements.txt --disable-pip-version-check --progress-bar off 2>&1 | ForEach-Object {
            $l = "$_"
            Write-Log $l
            if ($l -match '^Collecting (\S+)') { $count++; Show-Live ('    Analyse de {0}   ({1} paquets)' -f $matches[1], $count) }
            elseif ($l -match '^Requirement already satisfied: (\S+)') { $count++; Show-Live ('    Deja present : {0}   ({1} paquets)' -f $matches[1], $count) }
            elseif ($l -match 'Downloading (\S+) \((.+)\)') { Show-Live ('    Telechargement : {0}  ({1})' -f $matches[1], $matches[2]) }
            elseif ($l -match '^Installing collected packages') { Show-Live ('    Installation de {0} paquets, ca peut prendre une minute...' -f $count) }
            elseif ($l -match '^ERROR') { [void]$errors.Add($l) }
        }
        if ($LASTEXITCODE -eq 0) {
            $envOk = $true
            End-Step 'ok' "$count paquets prets"
        } else {
            $first = 'voir logs\installation.log'
            if ($errors.Count) { $first = $errors[0] }
            End-Step 'fail' "installation echouee : $first"
            $script:Critical = $true
        }
    } else {
        End-Step 'fail' 'impossible de creer l''environnement Python'; $script:Critical = $true
    }
} else {
    End-Step 'fail' 'saute : Python introuvable'; $script:Critical = $true
}


# ---------- 10. Navigateur pour la navigation web ----------
Start-Step 'Navigateur automatise (navigation web de l''IA)'
if ($envOk) {
    & $py -m playwright install --only-shell chromium 2>&1 | ForEach-Object {
        $l = "$_"
        Write-Log $l
        if ($l -match '(\d+)% of ([\d.,]+ ?\w+)') {
            Show-Live ('    {0} {1,3} %  de {2}' -f (Get-Bar ([int]$matches[1] / 100) 30), $matches[1], $matches[2])
        } elseif ($l -match '^Downloading (.+)') {
            Show-Live ('    Telechargement : {0}' -f $matches[1])
        }
    }
    if ($LASTEXITCODE -eq 0) { End-Step 'ok' 'Chromium pret' }
    else { End-Step 'warn' 'non installe : seule la navigation interactive (browse_interact) sera indisponible' }
} else { End-Step 'skip' 'saute (bibliotheques Python absentes)' }

# ---------- 11. Images Docker ----------
Start-Step 'Sandbox et bureau virtuel (images Docker)'
function Test-DockerUp { & docker info 2>$null | Out-Null; return ($LASTEXITCODE -eq 0) }
if (-not (Test-Command 'docker')) {
    End-Step 'skip' 'Docker absent : sandbox en mode local'
} else {
    $up = Test-DockerUp
    if (-not $up) {
        $dd = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
        if (Test-Path $dd) { Start-Process -FilePath $dd }
        for ($i = 0; $i -lt 120 -and -not $up; $i += 3) {
            Show-Live ('    Demarrage de Docker Desktop... {0} s / 120 s' -f $i)
            Start-Sleep -Seconds 3
            $up = Test-DockerUp
        }
    }
    if (-not $up) {
        End-Step 'warn' 'Docker ne repond pas : les images seront construites au premier lancement'
    } else {
        $buildOk = $true
        foreach ($img in @(@('local-agent-sandbox', 'sandbox', 'sandbox'), @('local-agent-vm-desktop', 'vm_sandbox', 'bureau virtuel'))) {
            & docker build --progress=plain -t $img[0] $img[1] 2>&1 | ForEach-Object {
                $l = "$_"
                Write-Log $l
                if ($l -match '^#\d+ \[(?:[^\]]*?)(\d+)/(\d+)\] (.+)$') {
                    $frac = [int]$matches[1] / [int]$matches[2]
                    Show-Live ('    {0}  {1} : etape {2}/{3}  {4}' -f (Get-Bar $frac 20), $img[2], $matches[1], $matches[2], $matches[3])
                } elseif ($l -match '^#\d+ CACHED') {
                    Show-Live ("    {0} : deja a jour (cache)" -f $img[2])
                }
            }
            if ($LASTEXITCODE -ne 0) { $buildOk = $false }
        }
        if ($buildOk) { End-Step 'ok' 'sandbox et bureau virtuel prets' }
        else { End-Step 'warn' 'construction incomplete : nouvel essai automatique au lancement (voir le journal)' }
    }
}

# ---------- 12. Icône ----------
Start-Step 'Icone "NoctysAI" sur le bureau'
try {
    & (Join-Path $PSScriptRoot 'creer_raccourci.ps1') -Racine $Root | Out-Null
    End-Step 'ok' 'sur le bureau et dans le menu Demarrer'
} catch {
    End-Step 'warn' "non creee : $_  (lance creer_raccourci.bat)"
}

# ======================================================================
#  Récapitulatif
# ======================================================================
try { $Host.UI.RawUI.WindowTitle = "Installation de NoctysAI - terminee" } catch {}
$total = Format-Duration ((Get-Date) - $Started).TotalSeconds
Write-Host ''
Write-Host ('  {0} 100 %' -f (Get-Bar 1 24)) -ForegroundColor DarkCyan
Write-Host ''
$rows = @()
foreach ($r in $script:Results) {
    switch ($r.Status) {
        'ok'   { $t = [string][char]0x2714 }
        'skip' { $t = [string][char]0x2013 }
        'warn' { $t = '!' }
        default { $t = [string][char]0x2718 }
    }
    $rows += ('{0}  {1,-34} {2}' -f $t, $r.Step, $r.Detail)
}
Write-AgentPanel 'Recapitulatif' $rows $(if ($script:Critical) { 'Red' } else { 'Green' })
Write-Host ''
Write-Log "Termine en $total. Critique : $($script:Critical)"

if ($script:Critical) {
    Write-Host "  L'installation n'est pas complete (lignes en rouge). Corrige le probleme indique," -ForegroundColor Red
    Write-Host '  puis relance Setup-NoctysAI : ce qui est deja fait ne sera pas refait.' -ForegroundColor Red
    Write-Host "  Journal detaille : $Log" -ForegroundColor DarkGray
    Write-Host ''
    Read-Host '  Appuie sur Entree pour fermer'
    exit 1
}

Write-Host "  Tout est pret en $total." -ForegroundColor Green
Write-Host '  Pour lancer ton IA : double-clique sur l''icone "NoctysAI" du bureau.' -ForegroundColor White
Write-Host '  Pour l''arreter : bouton d''arret en haut a droite de l''interface.' -ForegroundColor Gray
Write-Host ''
$answer = Read-Host '  Lancer l''IA maintenant ? (O/N)'
if ($answer -match '^[oOyY]') {
    Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + (Join-Path $Root 'NoctysAI.vbs') + '"')
}
exit 0
