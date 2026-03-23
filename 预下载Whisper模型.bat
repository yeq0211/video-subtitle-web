@echo off
setlocal EnableExtensions

cd /d "%~dp0"

echo ========================================
echo   Prefetch Whisper Model
echo ========================================
echo.
echo This will download the local Whisper model manually.
echo.

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python launcher "py" was not found.
  pause
  exit /b 1
)

echo {} | py python\local_asr.py --mode prefetch
echo.
pause
exit /b 0
