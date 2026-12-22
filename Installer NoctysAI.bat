@echo off
:: Installe NoctysAI depuis ce dossier. Ouvre la meme fenetre que Setup-NoctysAI.exe (NoctysAI.exe /installer) ;
:: si Windows refuse ce programme, l assistant PowerShell prend le relais.
:: Relancer ce fichier reprend, repare ou met a jour l installation. Version console (sans fenetre) : install.bat
title Installation de NoctysAI
cd /d "%~dp0"
if not exist "%~dp0outils\assistant_installation.ps1" (
    echo  Il manque des fichiers : extrais tout le .zip ^(clic droit ^> Extraire tout^) puis relance.
    pause
    exit /b 1
)
echo  L installation de NoctysAI s ouvre...
if not exist "%~dp0NoctysAI.exe" goto assistant
powershell -NoProfile -ExecutionPolicy Bypass -Command "Unblock-File -LiteralPath '.\NoctysAI.exe'" >nul 2>&1
"%~dp0NoctysAI.exe" /essai >nul 2>&1
if errorlevel 1 goto assistant
start "" "%~dp0NoctysAI.exe" /installer
exit /b 0
:assistant
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\installer.ps1" --gui
if errorlevel 3 (
    echo.
    echo  L installation ne s est pas terminee : le detail est dans logs\installation.log
    pause
)
