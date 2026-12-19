@echo off
:: Met NoctysAI a jour en quelques secondes : seul le code change, tes donnees et tes modeles restent en place.
::   mettre_a_jour.bat                  le zip NoctysAI le plus recent de tes Telechargements
::   mettre_a_jour.bat chemin\du.zip    (ou glisse le zip sur ce fichier)
:: D habitude, pas besoin : l application se met a jour toute seule (bandeau Nouvelle version).
title Mise a jour de NoctysAI
cd /d "%~dp0"
if "%~1"=="" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\maj_manuelle.ps1" -Dossier "%~dp0."
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\maj_manuelle.ps1" -Dossier "%~dp0." -Zip "%~1"
)
if errorlevel 1 pause
