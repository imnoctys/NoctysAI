# Cree (ou repare) l'icone "NoctysAI" sur le bureau et dans le menu Demarrer.
#   -Silencieux : pas de message (utilise par les mises a jour et l'application)
#   -SiAbsent   : ne cree que les raccourcis qui manquent (n'ecrase rien)
param([string]$Racine = (Split-Path -Parent $PSScriptRoot), [switch]$Silencieux, [switch]$SiAbsent)
$ErrorActionPreference = 'SilentlyContinue'
$Racine = (Resolve-Path $Racine).Path
$vbs = Join-Path $Racine 'NoctysAI.vbs'
$ico = Join-Path $Racine 'static\agent.ico'

# L'icone est copiee hors du dossier du programme : une mise a jour qui remplace static\ ne la fait plus disparaitre
$icoDir = Join-Path $env:LOCALAPPDATA 'NoctysAI'
New-Item -ItemType Directory -Force -Path $icoDir | Out-Null
$icoStable = Join-Path $icoDir 'NoctysAI.ico'
if (Test-Path $ico) { Copy-Item $ico $icoStable -Force }
if (-not (Test-Path $icoStable)) { $icoStable = $ico }

# NoctysAI.exe (ecran d'ouverture, une seule icone dans la barre des taches) ; si Windows refuse de le lancer, NoctysAI.vbs
$exe = Join-Path $Racine 'NoctysAI.exe'; $exeOk = $false
if (Test-Path $exe) {
    Unblock-File -LiteralPath $exe
    try { $t = Start-Process -FilePath $exe -ArgumentList '/essai' -PassThru -Wait -ErrorAction Stop; $exeOk = ($t.ExitCode -eq 0) } catch {}
}

# Bureau : le vrai (OneDrive peut le deplacer) + l'ancien emplacement s'il est different et visible
$bureaux = @([Environment]::GetFolderPath('Desktop'))
$classique = Join-Path $env:USERPROFILE 'Desktop'
if ((Test-Path $classique) -and ($bureaux -notcontains $classique)) { $bureaux += $classique }
$cibles = @()
foreach ($b in $bureaux) { if ($b -and (Test-Path $b)) { $cibles += (Join-Path $b 'NoctysAI.lnk') } }
$cibles += (Join-Path ([Environment]::GetFolderPath('Programs')) 'NoctysAI.lnk')

$shell = New-Object -ComObject WScript.Shell
# Ancien nom ("Agent IA") : remplace
foreach ($b in $bureaux + @([Environment]::GetFolderPath('Programs'))) {
    $ancien = Join-Path $b 'Agent IA.lnk'
    if (Test-Path $ancien) { Remove-Item $ancien -Force }
}
$faits = 0
foreach ($chemin in $cibles) {
    $ancienneCible = $false
    if (Test-Path $chemin) { $ancienneCible = $exeOk -and ($shell.CreateShortcut($chemin).TargetPath -like '*wscript.exe') }
    if ($SiAbsent -and (Test-Path $chemin) -and -not $ancienneCible) {
        # Existe deja : on repare seulement l'icone si elle pointe vers un fichier disparu
        $r = $shell.CreateShortcut($chemin)
        $icoActuelle = ($r.IconLocation -split ',')[0]
        if (-not $icoActuelle -or -not (Test-Path $icoActuelle)) { $r.IconLocation = "$icoStable,0"; $r.Save(); $faits++ }
        continue
    }
    $r = $shell.CreateShortcut($chemin)
    if ($exeOk) { $r.TargetPath = $exe; $r.Arguments = '' }
    else { $r.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'; $r.Arguments = '"' + $vbs + '"' }
    $r.WorkingDirectory = $Racine
    $r.IconLocation = "$icoStable,0"
    $r.Description = 'NoctysAI - ton IA locale'
    $r.Save()
    $faits++
}
if ($exeOk) { Start-Process -FilePath $exe -ArgumentList '/identite' -Wait }      # identite « NoctysAI.App » sur les raccourcis
# Windows garde les anciennes icones en cache : on lui demande de les relire
if ($faits -gt 0) { Start-Process -FilePath 'ie4uinit.exe' -ArgumentList '-show' -WindowStyle Hidden }
if (-not $Silencieux) { Write-Host "Icone 'NoctysAI' prete sur le bureau et dans le menu Demarrer." }
exit 0
