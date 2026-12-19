# Lancé par Setup-NoctysAI.exe, avec le paquet déjà extrait dans un dossier temporaire.
# Ouvre l'assistant d'installation (nouvelle installation ou mise à jour qui garde tout).
param([Parameter(Mandatory)][string]$Source, [string]$Zip = '')
Get-ChildItem -LiteralPath $Source -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
$a = Start-Process powershell.exe -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
    '-File', "`"$(Join-Path $Source 'outils\assistant_installation.ps1')`"", '-Source', "`"$Source`"", '-Zip', "`"$Zip`"")
if ($a.ExitCode -eq 3) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show("La fenêtre d'installation n'a pas pu s'ouvrir sur ce PC. Extrais NoctysAI-*.zip et lance « Installer NoctysAI.bat » : l'installation se fera en console.", 'NoctysAI', 'OK', 'Warning') | Out-Null
}
exit $a.ExitCode
