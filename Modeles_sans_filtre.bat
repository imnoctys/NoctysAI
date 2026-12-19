@echo off
rem NoctysAI - installe la famille de modeles Noctys sans filtre adaptee a ta carte graphique.
rem Options : --liste, --tous, --seulement fast,code, --banc, --max
cd /d "%~dp0"
set PYTHONUTF8=1
set "PY=%~dp0venv\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" outils\modeles_sans_filtre.py %*
pause
