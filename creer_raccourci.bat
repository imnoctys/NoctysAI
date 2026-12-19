@echo off
:: Cree l'icone "NoctysAI" sur le bureau et dans le menu Demarrer (a faire une seule fois).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\creer_raccourci.ps1" -Racine "%~dp0."
pause
