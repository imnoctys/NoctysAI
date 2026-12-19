# Repare WSL quand Docker Desktop affiche "DockerDesktop/Wsl/CommandTimedOut" (wsl --version ne repond plus).
# Etapes : fermer Docker Desktop, arreter WSL (de force si besoin), relancer les services de virtualisation,
# verifier les fonctionnalites Windows, mettre WSL a jour, reinitialiser le reseau si WSL reste bloque.
# Chaque commande est limitee dans le temps : le script ne peut pas rester bloque lui-meme.
param([switch]$NoPause)
$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot

# Droits administrateur : on se relance avec la fenetre d'autorisation de Windows
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    if ($NoPause) { $a += '-NoPause' }
    try { $p = Start-Process powershell -Verb RunAs -ArgumentList $a -PassThru -Wait; exit $p.ExitCode }
    catch { Write-Host 'Autorisation refusee : la reparation de WSL a besoin des droits administrateur.'; exit 5 }
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root 'logs') | Out-Null
$Log = Join-Path $Root 'logs\reparer_wsl.log'
$ResultFile = Join-Path $Root 'logs\reparer_wsl.resultat'
Set-Content -Path $ResultFile -Value 'en cours' -Encoding ascii
"=== Reparation de WSL : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File -FilePath $Log -Encoding utf8

function Say([string]$t) { Write-Host $t; Add-Content -Path $Log -Value $t -Encoding utf8 }

function Run-Timed([string]$exe, [string]$argList, [int]$sec) {
    try { $p = Start-Process -FilePath $exe -ArgumentList $argList -PassThru -WindowStyle Hidden } catch { return -1 }
    if (-not $p.WaitForExit($sec * 1000)) { try { $p.Kill() } catch {}; return 124 }
    return $p.ExitCode
}

function Restart-Timed([string]$name, [int]$sec) {
    $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
    if (-not $svc) { return 'absent' }
    if ($svc.StartType -eq 'Disabled') { Set-Service -Name $name -StartupType Manual -ErrorAction SilentlyContinue }
    $job = Start-Job -ScriptBlock { param($n) Restart-Service -Name $n -Force -ErrorAction Stop } -ArgumentList $name
    if (Wait-Job $job -Timeout $sec) {
        $state = if ($job.State -eq 'Completed') { 'relance' } else { 'echec' }
    } else {
        Stop-Job $job; $state = 'bloque'
    }
    Remove-Job $job -Force -ErrorAction SilentlyContinue
    return $state
}

# Docker Desktop abandonne au bout de quelques secondes : WSL doit repondre vite, pas seulement repondre
function Test-Wsl {
    $t = [Diagnostics.Stopwatch]::StartNew()
    $c = Run-Timed 'wsl.exe' '--version' 20
    $t.Stop()
    Say ("   wsl --version : code {0} en {1:N1} s" -f $c, $t.Elapsed.TotalSeconds)
    return ($c -eq 0 -and $t.Elapsed.TotalSeconds -lt 6)
}

$needReboot = $false

Say '1. Fermeture de Docker Desktop...'
Get-Process 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

Say '2. Arret de WSL...'
if ((Run-Timed 'wsl.exe' '--shutdown' 30) -eq 124) {
    Say '   wsl --shutdown bloque : arret force des processus WSL.'
}
Get-Process wsl, wslhost, wslrelay, wslservice -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

Say '3. Relance des services de virtualisation...'
foreach ($s in 'WSLService', 'LxssManager', 'vmcompute', 'hns') { Say ("   {0} : {1}" -f $s, (Restart-Timed $s 60)) }

Say '4. Verification des fonctionnalites Windows...'
foreach ($f in 'Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform') {
    $feat = Get-WindowsOptionalFeature -Online -FeatureName $f -ErrorAction SilentlyContinue
    if ($feat -and $feat.State -ne 'Enabled') {
        Say "   $f desactivee : activation."
        Enable-WindowsOptionalFeature -Online -FeatureName $f -NoRestart -All -ErrorAction SilentlyContinue | Out-Null
        $needReboot = $true
    } else { Say "   $f : ok" }
}
$bcd = (& bcdedit /enum '{current}' 2>$null) -join "`n"
if ($bcd -match 'hypervisorlaunchtype\s+Off') {
    Say '   Hyperviseur desactive au demarrage : reactivation.'
    & bcdedit /set hypervisorlaunchtype auto | Out-Null
    $needReboot = $true
}

Say '5. Test de WSL...'
$ok = Test-Wsl
if (-not $ok) {
    Say '   WSL ne repond toujours pas : mise a jour de WSL (quelques minutes)...'
    $code = Run-Timed 'wsl.exe' '--update --web-download' 900
    Say "   wsl --update : code $code"
    Run-Timed 'wsl.exe' '--shutdown' 30 | Out-Null
    $ok = Test-Wsl
}
if (-not $ok) {
    # Paquet WSL abime : on le reinstalle (les distributions Linux, dont celle de Docker, sont conservees)
    Say '   Toujours bloque : reinstallation du paquet WSL (tes distributions sont conservees)...'
    Get-Process wsl, wslhost, wslrelay, wslservice -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    $c1 = Run-Timed 'wsl.exe' '--uninstall' 300
    $c2 = Run-Timed 'wsl.exe' '--install --no-distribution --web-download' 900
    Say "   wsl --uninstall : code $c1 ; wsl --install : code $c2"
    $ok = Test-Wsl
    if (-not $ok) { $needReboot = $true }
}
if (-not $ok) {
    Say '   Toujours bloque : reinitialisation du reseau de Windows (winsock), cause connue de ce blocage.'
    & netsh winsock reset | Out-Null
    $needReboot = $true
}

if ($ok -and -not $needReboot) {
    Say 'WSL repond de nouveau. Redemarrage de Docker Desktop...'
    $dd = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if ((Test-Path $dd) -and -not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) { Start-Process $dd }
    Set-Content -Path $ResultFile -Value 'ok' -Encoding ascii
    $exitCode = 0
} elseif ($needReboot) {
    Say 'Un redemarrage du PC est necessaire pour terminer la reparation de WSL.'
    Set-Content -Path $ResultFile -Value 'reboot' -Encoding ascii
    $exitCode = 3
} else {
    Say 'WSL reste bloque. Redemarre le PC ; si ca continue : Microsoft Store > "Windows Subsystem for Linux" > Mettre a jour.'
    Set-Content -Path $ResultFile -Value 'echec' -Encoding ascii
    $exitCode = 1
}

if (-not $NoPause) {
    if ($needReboot) {
        $r = Read-Host 'Redemarrer le PC maintenant ? (O/N)'
        if ($r -match '^[oOyY]') { Restart-Computer -Force }
    } else { Read-Host 'Appuie sur Entree pour fermer' | Out-Null }
}
exit $exitCode
