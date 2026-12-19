@echo off
:: Lance tout ce dont l'IA a besoin (Ollama, Docker, Python, serveur) puis ouvre sa fenetre.
:: Double-clic = fenetre avec le design, les etapes, les barres de progression et les infos en direct.
:: L'icone "NoctysAI" du bureau l'appelle en mode /silent : aucune fenetre, erreurs dans un message.
cd /d "%~dp0"
if /i "%~1"=="/silent" (
    powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0outils\lanceur.ps1" -Silent
    exit /b %errorlevel%
)
title NoctysAI - Lancement
mode con: cols=100 lines=38 >nul 2>&1
color 07
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\lanceur.ps1"
exit /b %errorlevel%
