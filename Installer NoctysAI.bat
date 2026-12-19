@echo off
:: Installe NoctysAI avec l assistant d installation (une vraie fenetre Windows) : guide, conditions d utilisation,
:: choix du dossier, du modele, des fonctions et des options, puis installation avec de vraies barres de progression.
:: Relancer ce fichier reprend, repare ou met a jour l installation. Version console (sans fenetre) : install.bat
title Installation de NoctysAI
cd /d "%~dp0"
if not exist "%~dp0outils\assistant_installation.ps1" (
    echo  Il manque des fichiers : extrais tout le .zip ^(clic droit ^> Extraire tout^) puis relance.
    pause
    exit /b 1
)
echo  L assistant d installation de NoctysAI s ouvre...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\installer.ps1" --gui
if errorlevel 3 (
    echo.
    echo  L installation ne s est pas terminee : le detail est dans logs\installation.log
    pause
)
