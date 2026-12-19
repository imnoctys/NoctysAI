@echo off
:: Ferme TOUT ce que l'IA utilise : serveur, programmes lances, sandbox, machine virtuelle,
:: fenetre de l'IA, Ollama et Docker Desktop. Meme chose que le bouton d'arret de l'interface.
:: Pour garder Ollama ou Docker ouverts :  stop_all.bat /garder-ollama  /garder-docker
cd /d "%~dp0"
title NoctysAI - Arret
mode con: cols=100 lines=34 >nul 2>&1
set "OPTS="
set "ARGS= %* "
if not "%ARGS:/garder-ollama=%"=="%ARGS%" set "OPTS=%OPTS% -KeepOllama"
if not "%ARGS:/garder-docker=%"=="%ARGS%" set "OPTS=%OPTS% -KeepDocker"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\arret.ps1" %OPTS%
exit /b %errorlevel%
