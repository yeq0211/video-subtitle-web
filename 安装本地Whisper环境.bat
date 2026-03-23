@echo off
setlocal EnableExtensions

cd /d "%~dp0"

echo ========================================
echo   Install Local Whisper Runtime
echo ========================================
echo.

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python launcher "py" was not found.
  pause
  exit /b 1
)

py -m pip install --upgrade pip
if errorlevel 1 (
  echo [ERROR] Failed to upgrade pip.
  pause
  exit /b 1
)

py -m pip install -r requirements-local-asr.txt
if errorlevel 1 (
  echo [ERROR] Failed to install faster-whisper.
  pause
  exit /b 1
)

echo.
echo Done.
echo - FFmpeg is no longer bundled in node_modules.
echo - Put ffmpeg.exe / ffprobe.exe in C:\ffmpeg\bin\, or set FFMPEG_PATH / FFPROBE_PATH.
echo - The first local transcription will download the Whisper model.
echo - If you want to pre-download the model manually, ask Codex for the prefetch command.
echo.
pause
exit /b 0
