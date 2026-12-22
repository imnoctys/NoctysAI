# Inscrit NoctysAI dans Parametres -> Applications (pour l'utilisateur courant, sans droits administrateur).
param([string]$Racine = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Racine = (Resolve-Path $Racine).Path
$cle = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NoctysAI'
$version = (Get-Content (Join-Path $Racine 'VERSION') -Raw -ErrorAction SilentlyContinue)
if ($version) { $version = $version.Trim() } else { $version = '?' }
$ico = Join-Path $env:LOCALAPPDATA 'NoctysAI\NoctysAI.ico'
if (-not (Test-Path $ico)) { $ico = Join-Path $Racine 'static\agent.ico' }
$desinst = Join-Path $Racine 'outils\desinstaller.ps1'
$cmdDesinst = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$desinst`""
$exe = Join-Path $Racine 'NoctysAI.exe'
if (Test-Path $exe) {
    try { $t = Start-Process -FilePath $exe -ArgumentList '/essai' -PassThru -Wait; if ($t.ExitCode -eq 0) { $cmdDesinst = "`"$exe`" /desinstaller" } } catch {}
}
# Taille approximative (Ko) sans le dossier venv qui change souvent
$taille = 0
try { $taille = [int]((Get-ChildItem $Racine -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum / 1KB) } catch {}
New-Item -Path $cle -Force | Out-Null
$v = @{
    DisplayName = 'NoctysAI'; DisplayVersion = $version; Publisher = 'NoctysAI'; DisplayIcon = "$ico,0"
    InstallLocation = $Racine; HelpLink = 'https://github.com/imnoctys/NoctysAI'; URLInfoAbout = 'https://github.com/imnoctys/NoctysAI'
    UninstallString = $cmdDesinst
    QuietUninstallString = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$desinst`" -Silencieux -GarderDonnees"
    InstallDate = (Get-Date -Format 'yyyyMMdd')
}
foreach ($k in $v.Keys) { Set-ItemProperty -Path $cle -Name $k -Value $v[$k] }
Set-ItemProperty -Path $cle -Name NoModify -Value 1 -Type DWord
Set-ItemProperty -Path $cle -Name NoRepair -Value 1 -Type DWord
Set-ItemProperty -Path $cle -Name EstimatedSize -Value $taille -Type DWord
Write-Host "NoctysAI $version inscrite dans Parametres -> Applications."
exit 0
