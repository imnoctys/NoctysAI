@echo off
cd /d "%~dp0"

call "%~dp0setup_env.bat"
if errorlevel 1 (
    pause
    exit /b 1
)

echo [Sandbox] Construction de l'image Docker (si Docker est installe)...
docker build -t local-agent-sandbox ./sandbox 2>nul

echo [Agent] Demarrage sur http://localhost:8787 ...
set PYTHONUTF8=1
"%~dp0venv\Scripts\python.exe" outils\superviseur.py
pause
