@echo off
chcp 65001 >nul
title NoctysAI - Reparer WSL
echo Reparation de WSL (erreur Docker "Wsl/CommandTimedOut") : une fenetre d'autorisation Windows va s'ouvrir.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\reparer_wsl.ps1"
