@echo off
:: Diagnostic et reparation de Docker Desktop (sandbox et bureau virtuel de l'IA).
:: Demarre Docker Desktop, verifie WSL et la virtualisation, construit les images manquantes.
title Reparer Docker - NoctysAI
cd /d "%~dp0"
set "PY=venv\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
echo.
echo   1. Reparer (conseille)
echo   2. Reinstaller Docker de zero (desinstalle, efface sa machine Linux, reinstalle)
echo   3. Desinstaller Docker
echo   4. Reparer seulement WSL (erreur "Wsl/CommandTimedOut")
echo.
choice /c 1234 /n /m "  Ton choix (1, 2, 3 ou 4) : "
if errorlevel 4 ( powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\reparer_wsl.ps1" & goto fin )
if errorlevel 3 ( "%PY%" outils\reparer_docker.py --desinstaller & goto fin )
if errorlevel 2 ( "%PY%" outils\reparer_docker.py --reinstaller & goto fin )
"%PY%" outils\reparer_docker.py
:fin
echo.
pause
