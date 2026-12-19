@echo off
:: Installe tout ce qu'il faut pour NoctysAI.
:: outils\installer.ps1 trouve (ou installe) Python, puis ouvre l'installateur plein ecran
:: outils\installateur.py : vraies barres de telechargement, debit, temps restant, journal en direct.
:: Options : install.bat /simple   affichage ligne par ligne (si la fenetre s'affiche mal)
::           install.bat /express  sans questions : modele conseille pour ta machine, options par defaut
:: Ecran anime : ciel etoile, logo NOCTYS en vague de couleurs, le chat mascotte, astuces qui defilent.
:: Robuste : reessais automatiques des telechargements, reprise apres coupure, verifications du dossier.
title Installation de NoctysAI
set "HERE=%~dp0"
cd /d "%HERE%"
mode con: cols=118 lines=42 >nul 2>&1
set "OPT="
:: plusieurs options possibles a la fois (ex. install.bat /express /simple)
:args
if "%~1"=="" goto argsdone
if /i "%~1"=="/simple" set "OPT=%OPT% --simple"
if /i "%~1"=="/sans-animation" set "OPT=%OPT% --simple"
if /i "%~1"=="/express" set "OPT=%OPT% --express"
shift
goto args
:argsdone
cls
echo.
echo   NoctysAI  ^|  demarrage de l'installation...
where powershell >nul 2>&1
if errorlevel 1 (
    echo.
    echo  Windows PowerShell est introuvable sur ce PC : il est necessaire pour installer NoctysAI.
    echo  Il est inclus dans Windows 10 et 11 ; verifie qu'il n'a pas ete desactive.
    pause
    exit /b 1
)
if not exist "%HERE%outils\installer.ps1" (
    echo.
    echo  Il manque des fichiers : extrais tout le .zip ^(clic droit ^> Extraire tout^) puis relance install.bat.
    pause
    exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%outils\installer.ps1" %OPT%
set "CODE=%ERRORLEVEL%"
if "%CODE%"=="0" exit /b 0
echo.
if "%CODE%"=="2" (
    echo   Installation interrompue. Relance install.bat quand tu veux : ce qui est deja fait est garde.
) else (
    echo   L'installation ne s'est pas terminee correctement.
    echo   Le detail est dans logs\installation.log ; relance install.bat : il reprend ou il s'est arrete.
)
echo.
pause
exit /b %CODE%
