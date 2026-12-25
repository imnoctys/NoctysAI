# Desinstallation propre de NoctysAI (lancee depuis Parametres -> Applications ou "Desinstaller NoctysAI.bat").
#  - arrete NoctysAI, retire les icones (bureau, menu Demarrer, demarrage) et l'inscription Windows ;
#  - tes donnees (conversations, memoire, fichiers, coffre) sont GARDEES par defaut : deplacees dans Documents\NoctysAI-donnees ;
#  - les modeles d'Ollama ne sont pas touches (Ollama est un programme a part).
param([switch]$Silencieux, [switch]$GarderDonnees, [switch]$ToutEffacer, [string]$Racine = '')
$ErrorActionPreference = 'SilentlyContinue'
if (-not $Racine) { $Racine = Split-Path -Parent $PSScriptRoot }
$Racine = (Resolve-Path $Racine).Path
if (-not ((Test-Path (Join-Path $Racine 'backend\main.py')) -and (Test-Path (Join-Path $Racine 'NoctysAI.vbs')))) {
    Write-Host "Ce dossier ne ressemble pas a NoctysAI : rien n'est fait." -ForegroundColor Red; exit 1
}

# Le script tourne depuis le dossier qu'il va supprimer : il se relance depuis le dossier temporaire
if ($PSScriptRoot -like "$Racine*") {
    $copie = Join-Path $env:TEMP 'noctys-desinstaller.ps1'
    Copy-Item $PSCommandPath $copie -Force
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$copie`"", '-Racine', "`"$Racine`"")
    if ($Silencieux) { $a += '-Silencieux' }; if ($GarderDonnees) { $a += '-GarderDonnees' }; if ($ToutEffacer) { $a += '-ToutEffacer' }
    Start-Process powershell.exe -ArgumentList $a
    exit 0
}

Add-Type -AssemblyName System.Windows.Forms
$garder = $true
if (-not $Silencieux) {
    $r = [System.Windows.Forms.MessageBox]::Show(
        "Desinstaller NoctysAI ?`n`nOui : desinstaller et GARDER tes conversations, ta memoire et tes fichiers (deplaces dans Documents\NoctysAI-donnees).`nNon : desinstaller et tout effacer.`nAnnuler : ne rien faire.`n`nLes modeles d'Ollama ne sont pas touches.",
        'NoctysAI', 'YesNoCancel', 'Question')
    if ($r -eq 'Cancel') { exit 0 }
    $garder = ($r -eq 'Yes')
    if (-not $garder) {
        $c = [System.Windows.Forms.MessageBox]::Show("Tout effacer, y compris tes conversations et ta memoire ? Ce n'est pas reversible.", 'NoctysAI', 'YesNo', 'Warning')
        if ($c -ne 'Yes') { $garder = $true }
    }
} elseif ($ToutEffacer -and -not $GarderDonnees) { $garder = $false }      # demande et confirme dans la fenetre de NoctysAI.exe

# 1. Arret
$port = 8787
try { $m = Select-String -Path (Join-Path $Racine 'config.yaml') -Pattern '^\s*port:\s*(\d+)' | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } } catch {}
try { Invoke-RestMethod -Uri "http://127.0.0.1:$port/system/shutdown" -Method Post -ContentType 'application/json' -Body '{"skip_script": true}' -TimeoutSec 10 | Out-Null } catch {}
Start-Sleep -Seconds 2
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$Racine*" -and $_.ProcessId -ne $PID } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Milliseconds 800

# 2. Donnees gardees : deplacees (jamais effacees) dans Documents\NoctysAI-donnees
if ($garder) {
    $dest = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ('NoctysAI-donnees-' + (Get-Date -Format 'yyyyMMdd-HHmm'))
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    foreach ($d in @('memory', 'conversations', 'workspace', 'sauvegardes', 'voices', 'plugins', 'skills', 'tasks')) {
        $p = Join-Path $Racine $d
        if (Test-Path $p) { Move-Item $p (Join-Path $dest $d) -Force }
    }
    foreach ($f in @('config.yaml', 'lancement.json', 'stockage.json')) { $p = Join-Path $Racine $f; if (Test-Path $p) { Copy-Item $p $dest -Force } }
}

# Regle du pare-feu ajoutee pour le telephone : Windows demande l'accord pour la retirer. Un refus n'empeche pas la suite.
netsh advfirewall firewall show rule name="NoctysAI (telephone)" | Out-Null
if ($LASTEXITCODE -eq 0) {
    try { Start-Process netsh.exe -ArgumentList 'advfirewall firewall delete rule name="NoctysAI (telephone)"' -Verb RunAs -WindowStyle Hidden -Wait } catch {}
}

# 3. Icones, demarrage automatique, inscription Windows
$liens = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'NoctysAI.lnk'), (Join-Path $env:USERPROFILE 'Desktop\NoctysAI.lnk'),
           (Join-Path ([Environment]::GetFolderPath('Programs')) 'NoctysAI.lnk'), (Join-Path ([Environment]::GetFolderPath('Startup')) 'NoctysAI.lnk'))
foreach ($l in $liens) { if (Test-Path $l) { Remove-Item $l -Force } }
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NoctysAI' -Recurse -Force

# 4. Programme
Remove-Item $Racine -Recurse -Force
Remove-Item (Join-Path $env:LOCALAPPDATA 'NoctysAI') -Recurse -Force

if ($garder) { Write-Output "DONNEES=$dest" }
if (-not $Silencieux) {
    $msg = 'NoctysAI est desinstallee.'
    if ($garder) { $msg += "`n`nTes donnees sont dans :`n$dest" }
    if (Test-Path $Racine) { $msg += "`n`nQuelques fichiers etaient encore utilises : supprime le dossier a la main :`n$Racine" }
    [System.Windows.Forms.MessageBox]::Show($msg, 'NoctysAI', 'OK', 'Information') | Out-Null
}
exit 0
