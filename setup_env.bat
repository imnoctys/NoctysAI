@echo off
:: Prepare (ou repare) l'environnement Python du projet. Appele par Setup-NoctysAI, start_all.bat et run.bat.
:: Rapide si tout est deja en place : il verifie juste que les bibliotheques s'importent.
:: Code de sortie 0 = pret, 1 = probleme (le message explique quoi faire).
setlocal
cd /d "%~dp0"
set "VPY=%~dp0venv\Scripts\python.exe"

:: 1. Python installe ?
where python >nul 2>&1
if errorlevel 1 (
    echo [ERREUR] Python est introuvable. Installe-le depuis https://www.python.org/downloads/
    echo          en cochant "Add python.exe to PATH", puis relance.
    exit /b 1
)
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
if errorlevel 1 (
    echo [ERREUR] Python 3.10 ou plus recent est necessaire. Version actuelle :
    python --version
    exit /b 1
)

:: 2. Environnement virtuel present et fonctionnel ? (sinon on le recree)
if exist "%VPY%" (
    "%VPY%" -c "import sys" >nul 2>&1
    if errorlevel 1 (
        echo        Environnement Python abime, recreation...
        powershell -NoProfile -ExecutionPolicy Bypass -Command "$v=[IO.Path]::GetFullPath('%~dp0venv'); Get-CimInstance Win32_Process -EA SilentlyContinue | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($v, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }" >nul 2>&1
        rmdir /s /q venv
    )
)
if not exist "%VPY%" (
    echo        Creation de l'environnement Python...
    python -m venv venv
    if errorlevel 1 (
        echo [ERREUR] Impossible de creer l'environnement virtuel ^(python -m venv venv^).
        exit /b 1
    )
)

:: 3. Bibliotheques deja installees ? -> rien a faire
"%VPY%" -c "import yaml, fastapi, uvicorn, httpx, bs4, ddgs, pypdf, psutil, cryptography" >nul 2>&1
if not errorlevel 1 goto env_ready

:: 4. Installation, avec les messages visibles
:: Un ancien serveur (ou son superviseur) qui tourne encore depuis venv verrouille des fichiers
:: (erreur WinError 32 "fichier utilise par un autre processus") : on l'arrete d'abord.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$v=[IO.Path]::GetFullPath('%~dp0venv'); Get-CimInstance Win32_Process -EA SilentlyContinue | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($v, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }" >nul 2>&1
echo        Installation du coeur de NoctysAI ^(quelques secondes avec uv^), pour :
"%VPY%" --version
:: uv telecharge en parallele : 10 a 50 fois plus rapide que pip. Repli sur pip s'il echoue.
set "UV=%~dp0venv\Scripts\uv.exe"
if not exist "%UV%" "%VPY%" -m pip install "uv>=0.5" -q --disable-pip-version-check --no-warn-script-location >nul 2>&1
set "UV_LINK_MODE=copy"
if exist "%UV%" (
    "%UV%" pip install --python "%VPY%" -r requirements.txt
) else (
    "%VPY%" -m pip install -r requirements.txt --disable-pip-version-check --no-warn-script-location
)
if errorlevel 1 (
    echo        Nouvel essai dans 5 secondes ^(un antivirus peut bloquer un fichier le temps de l'analyser^)...
    ping -n 6 127.0.0.1 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$v=[IO.Path]::GetFullPath('%~dp0venv'); Get-CimInstance Win32_Process -EA SilentlyContinue | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($v, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }" >nul 2>&1
    "%VPY%" -m pip install -r requirements.txt --disable-pip-version-check --no-warn-script-location
)
if errorlevel 1 (
    echo.
    echo [ERREUR] L'installation des bibliotheques a echoue ^(voir le message juste au-dessus^).
    echo          Causes frequentes :
    echo           - pas de connexion internet, ou un antivirus/proxy qui bloque pip ;
    echo           - "fichier utilise par un autre processus" : redemarre le PC puis relance ;
    echo           - une version de Python trop recente pour une bibliotheque : installe Python 3.12
    echo             depuis python.org, supprime le dossier "venv" du projet, puis relance.
    exit /b 1
)

"%VPY%" -c "import yaml, fastapi, uvicorn, httpx" >nul 2>&1
if errorlevel 1 (
    echo [ERREUR] Les bibliotheques semblent installees mais ne se chargent pas. Supprime le dossier
    echo          "venv" du projet puis relance.
    exit /b 1
)

:: 5. Le reste (voix, navigateur de l'IA, Word, video...) : composants optionnels, Reglages -> Composants dans l'application.

goto env_ready

:env_ready
:: Fenetre native de l'application (WebView2 de Windows, plus legere qu'un navigateur a part) : optionnelle,
:: sans elle l'icone ouvre une fenetre Edge. Installee une seule fois, jamais bloquante.
"%VPY%" -c "import webview, pystray" >nul 2>&1
if errorlevel 1 (
    if exist "%~dp0venv\Scripts\uv.exe" ( "%~dp0venv\Scripts\uv.exe" pip install --python "%VPY%" -q "pywebview>=5.0" "pystray>=0.19" >nul 2>&1 ) else ( "%VPY%" -m pip install "pywebview>=5.0" "pystray>=0.19" --disable-pip-version-check --no-warn-script-location -q >nul 2>&1 )
)
echo        Environnement Python pret.
exit /b 0
