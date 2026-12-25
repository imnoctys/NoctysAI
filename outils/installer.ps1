# Démarrage de l'installation (lancé par Setup-NoctysAI).
# 1. Trouve Python 3.10 ou plus, et l'installe avec winget s'il manque.
# 2. Lance l'installateur plein écran (outils\installateur.py) : vraies barres de téléchargement, détail en direct.
# 3. S'il ne peut pas démarrer, bascule sur l'installateur classique (outils\installer_classique.ps1).

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
# Fichiers venus d'un zip telecharge : retire la marque « venant d'Internet » (sinon Windows demande a chaque lancement)
Get-ChildItem -LiteralPath $Root -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

Set-Location $Root
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') | Out-Null

# Assistant d'installation (vraie fenêtre Windows, sans navigateur) : il trouve ou installe Python lui-même.
# Codes : 0 = installée, 1 = échec (le journal le dit), 2 = annulée, 3 = la fenêtre n'a pas pu s'ouvrir → installation en console.
if ($args -contains '--gui') {
    $a = Start-Process powershell.exe -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
        '-File', "`"$(Join-Path $PSScriptRoot 'assistant_installation.ps1')`"", '-Source', "`"$Root`"")
    if ($a.ExitCode -ne 3) { exit $a.ExitCode }
    Write-Host "  La fenetre d'installation n'a pas pu s'ouvrir : installation en console a la place." -ForegroundColor Yellow
    $args = @($args | Where-Object { $_ -ne '--gui' })
}
. (Join-Path $PSScriptRoot 'ui.ps1')

function Update-PathFromRegistry {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

# Renvoie le chemin complet d'un Python >= 3.10, ou $null
function Find-Python {
    $candidates = @(
        @('python'),
        @('py', '-3'),
        @((Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe')),
        @((Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe')),
        @((Join-Path $env:LOCALAPPDATA 'Programs\Python\Python311\python.exe'))
    )
    foreach ($c in $candidates) {
        $exe = $c[0]
        $pyArgs = @()
        if ($c.Count -gt 1) { $pyArgs = @($c[1..($c.Count - 1)]) }
        if ($exe -like '*\*' -and -not (Test-Path $exe)) { continue }
        try {
            $out = & $exe @pyArgs -c "import sys; print('%d.%d' % sys.version_info[:2]); print(sys.executable)" 2>$null
            if ($LASTEXITCODE -eq 0 -and $out) {
                $lines = @($out)
                if ($lines.Count -ge 2 -and [version]$lines[0].Trim() -ge [version]'3.10') { return $lines[1].Trim() }
            }
        } catch {}
    }
    return $null
}

if ($args -contains '--simple') { Show-AgentBanner 'Installation' 'Preparation...' } else { Show-AgentSplash 'Installation de ton IA locale - preparation' }

# Lancé depuis l'intérieur du .zip (dossier temporaire) : rien ne serait gardé
if ($Root -match '\\AppData\\Local\\Temp\\' -and $Root -match '\.zip') {
    Write-Host ''
    Write-Host '  Tu as lance Setup-NoctysAI depuis l''interieur du fichier .zip.' -ForegroundColor Yellow
    Write-Host '  Fais d''abord clic droit sur le .zip > Extraire tout, puis lance Setup-NoctysAI dans le dossier extrait.' -ForegroundColor Yellow
    Read-Host '  Appuie sur Entree pour fermer'
    exit 1
}
# Le dossier doit être modifiable (pas dans Program Files, pas en lecture seule)
try {
    $null = New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') -ErrorAction Stop
    $probe = Join-Path $Root 'logs\.ecriture'
    Set-Content -Path $probe -Value 'ok' -ErrorAction Stop
    Remove-Item $probe -Force -ErrorAction SilentlyContinue
} catch {
    Write-Host ''
    Write-Host "  Impossible d'ecrire dans $Root." -ForegroundColor Red
    Write-Host '  Deplace le dossier NoctysAI dans Documents (ou sur le Bureau), puis relance Setup-NoctysAI.' -ForegroundColor Red
    Read-Host '  Appuie sur Entree pour fermer'
    exit 1
}
# Fichiers venus d'Internet : Windows les marque et peut bloquer les scripts ; on enlève la marque
# (seulement nos dossiers : pas le venv, qui peut contenir des milliers de fichiers)
try {
    foreach ($d in @($Root, (Join-Path $Root 'outils'))) { Get-ChildItem -Path $d -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue }
    foreach ($d in @('backend', 'static')) { Get-ChildItem -Path (Join-Path $Root $d) -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue }
} catch {}

$py = $null
Write-AgentSpin 'Recherche de Python' 0 ([TimeSpan]::Zero)
try { $py = Find-Python } catch { $py = $null }
Write-AgentSpin '' -1 ([TimeSpan]::Zero)
if (-not $py) {
    # Le plus rapide : uv (Astral, licence MIT/Apache) installe un Python complet en quelques secondes, sans fenetre d'installation.
    # uv est pris avec winget (paquet officiel astral-sh.uv) ; sinon on passe a l'installation classique de Python ci-dessous.
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
            try { $null = Invoke-AgentAnimated 'winget' @('install', '-e', '--id', 'astral-sh.uv', '--accept-package-agreements', '--accept-source-agreements', '--silent') "Installation de l'installeur rapide uv" } catch {}
            Update-PathFromRegistry
            $uvLocal = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\uv.exe'
            if ((-not (Get-Command uv -ErrorAction SilentlyContinue)) -and (Test-Path $uvLocal)) { $env:Path += ';' + (Split-Path $uvLocal) }
        }
        if (Get-Command uv -ErrorAction SilentlyContinue) {
            try {
                $null = Invoke-AgentAnimated 'uv' @('python', 'install', '3.12') 'Installation de Python 3.12 avec uv (quelques secondes)'
                $cand = (& uv python find 3.12 2>$null | Select-Object -First 1)
                if ($cand -and (Test-Path $cand.Trim())) { $py = $cand.Trim() }
            } catch {}
        }
    }
}
if (-not $py) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        for ($try = 1; $try -le 2 -and -not $py; $try++) {
            try { $null = Invoke-AgentAnimated 'winget' @('install', '-e', '--id', 'Python.Python.3.12', '--accept-package-agreements', '--accept-source-agreements', '--silent') "Installation de Python 3.12 (essai $try/2)" } catch { Write-AgentLine 'warn' "winget n'a pas pu demarrer : $($_.Exception.Message)" }
            Update-PathFromRegistry
            $py = Find-Python
        }
    }
    if (-not $py) {
        Write-Host ''
        Write-Host '  Python est introuvable. Installe-le depuis https://www.python.org/downloads/' -ForegroundColor Red
        Write-Host '  (coche "Add python.exe to PATH" pendant l''installation), puis relance Setup-NoctysAI.' -ForegroundColor Red
        Write-Host ''
        Read-Host '  Appuie sur Entree pour fermer'
        exit 1
    }
}

# Installateur plein écran. Codes : 0 = tout est prêt, 1 = problème bloquant, 2 = interrompu, autre = n'a pas pu démarrer
try { [Console]::CursorVisible = $true; [Console]::ResetColor() } catch {}
& $py (Join-Path $PSScriptRoot 'installateur.py') @args
$code = $LASTEXITCODE
try { [Console]::CursorVisible = $true; [Console]::ResetColor() } catch {}
if ($code -eq 0 -or $code -eq 1 -or $code -eq 2) { exit $code }

Write-Host ''
Write-Host "  L'installateur plein ecran n'a pas pu demarrer (code $code) : passage a l'installateur classique." -ForegroundColor Yellow
Start-Sleep -Seconds 2
& (Join-Path $PSScriptRoot 'installer_classique.ps1')
exit $LASTEXITCODE
