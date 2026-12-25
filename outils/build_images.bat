@echo off
:: Construit (ou met a jour) les images Docker de la sandbox et de la VM, en arriere-plan.
:: Lance par NoctysAI (outils\app.py) et start_all.bat. Tant que ce n'est pas fini, l'IA utilise la sandbox en mode local,
:: puis bascule toute seule sur Docker. Journal : logs\images.log
setlocal enabledelayedexpansion
cd /d "%~dp0.."
set "LOG=%~dp0..\logs\images.log"
echo [%date% %time%] Preparation des images Docker > "%LOG%"
where docker >nul 2>&1
if errorlevel 1 goto no_docker
set /a N=0
:wait_docker
docker info >nul 2>&1
if not errorlevel 1 goto docker_ok
set /a N+=1
if !N! GEQ 90 goto docker_timeout
ping -n 3 127.0.0.1 >nul
goto wait_docker

:docker_ok
echo Docker pret, construction de la sandbox (rapide si rien n'a change)... >> "%LOG%"
if exist "venv\Scripts\python.exe" "venv\Scripts\python.exe" outils\langages.py --sync >> "%LOG%" 2>&1
set KO=0
docker build -t local-agent-sandbox ./sandbox >> "%LOG%" 2>&1
if errorlevel 1 set KO=1
echo Construction du bureau virtuel (VM)... >> "%LOG%"
docker build -t local-agent-vm-desktop ./vm_sandbox >> "%LOG%" 2>&1
if errorlevel 1 set KO=1
echo [%date% %time%] Termine. >> "%LOG%"
exit /b %KO%

:no_docker
echo Docker n'est pas installe : la sandbox reste en mode local. >> "%LOG%"
exit /b 2

:docker_timeout
echo Docker ne repond pas apres 3 minutes : la sandbox reste en mode local. >> "%LOG%"
exit /b 2
