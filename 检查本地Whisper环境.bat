@echo off
setlocal EnableExtensions

cd /d "%~dp0"

echo ========================================
echo   Check Local Whisper Runtime
echo ========================================
echo.

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python launcher "py" was not found.
  pause
  exit /b 1
)

echo {} | py python\local_asr.py --mode health
echo.
pause
exit /b 0
