@echo off
rem NoctysAI - le personnage sur ton bureau (NoctysAI doit tourner : run.bat ou le raccourci)
set "HERE=%~dp0"
cd /d "%HERE%"
set PYTHONUTF8=1
set "PY=%HERE%venv\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -c "import webview" 2>nul
if errorlevel 1 (
    echo [Compagnon] Installation de pywebview...
    "%PY%" -m pip install --retries 8 --timeout 60 pywebview
)
rem Modes : transparent (par defaut), colorkey, fenetre (repli garanti)
start "" "%PY%" outils\compagnon_bureau.py %*
