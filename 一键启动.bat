@echo off
setlocal EnableExtensions

cd /d "%~dp0"
set "WORKDIR=%CD%"
set "APP_PORT=3000"
set "FFMPEG_CMD="
set "FFPROBE_CMD="

echo ========================================
echo   Video Subtitle Web Launcher
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Please install Node.js 18+ first.
  echo [INFO] https://nodejs.org/
  echo.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Please check your Node.js installation.
  echo.
  pause
  exit /b 1
)

if not exist ".env" (
  echo [WARN] .env not found. The app will use current system environment variables.
)

call :load_env ".env"
call :load_env ".env.local"

if not defined FFMPEG_CMD if defined FFMPEG_PATH set "FFMPEG_CMD=%FFMPEG_PATH%"
if not defined FFPROBE_CMD if defined FFPROBE_PATH set "FFPROBE_CMD=%FFPROBE_PATH%"

if not defined FFMPEG_CMD if exist "C:\ffmpeg\bin\ffmpeg.exe" set "FFMPEG_CMD=C:\ffmpeg\bin\ffmpeg.exe"
if not defined FFPROBE_CMD if exist "C:\ffmpeg\bin\ffprobe.exe" set "FFPROBE_CMD=C:\ffmpeg\bin\ffprobe.exe"

if not defined FFMPEG_CMD (
  where ffmpeg >nul 2>nul
  if not errorlevel 1 set "FFMPEG_CMD=ffmpeg"
)

if not defined FFPROBE_CMD (
  where ffprobe >nul 2>nul
  if not errorlevel 1 set "FFPROBE_CMD=ffprobe"
)

if defined FFMPEG_CMD if /i not "%FFMPEG_CMD%"=="ffmpeg" if not exist "%FFMPEG_CMD%" (
  echo [ERROR] FFMPEG_PATH points to a missing file:
  echo         %FFMPEG_CMD%
  echo.
  pause
  exit /b 1
)

if defined FFPROBE_CMD if /i not "%FFPROBE_CMD%"=="ffprobe" if not exist "%FFPROBE_CMD%" (
  echo [ERROR] FFPROBE_PATH points to a missing file:
  echo         %FFPROBE_CMD%
  echo.
  pause
  exit /b 1
)

if not defined FFMPEG_CMD (
  echo [ERROR] FFmpeg was not found.
  echo [INFO] Install FFmpeg and choose one of the following:
  echo [INFO] 1. Put ffmpeg.exe under C:\ffmpeg\bin\
  echo [INFO] 2. Add ffmpeg to PATH
  echo [INFO] 3. Set FFMPEG_PATH in .env or .env.local
  echo.
  pause
  exit /b 1
)

if not defined FFPROBE_CMD (
  echo [ERROR] FFprobe was not found.
  echo [INFO] Install FFmpeg and choose one of the following:
  echo [INFO] 1. Put ffprobe.exe under C:\ffmpeg\bin\
  echo [INFO] 2. Add ffprobe to PATH
  echo [INFO] 3. Set FFPROBE_PATH in .env or .env.local
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/4] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] Dependency installation failed.
    echo.
    pause
    exit /b 1
  )
) else (
  echo [1/4] Dependencies already installed.
)

if not defined APP_PORT set "APP_PORT=3000"

set "START_COMMAND=npm start"
if /i "%USE_DEV_MODE%"=="1" set "START_COMMAND=npm run dev"

echo [2/4] Starting server window...
if /i "%DRY_RUN%"=="1" (
  echo [DRY_RUN] start "Video Subtitle Web" /D "%WORKDIR%" cmd /k %START_COMMAND%
) else (
  start "Video Subtitle Web" /D "%WORKDIR%" cmd /k %START_COMMAND%
)

echo [3/4] Waiting for server...
if /i not "%DRY_RUN%"=="1" timeout /t 3 /nobreak >nul

if /i "%NO_BROWSER%"=="1" (
  echo [4/4] Browser auto-open skipped.
) else (
  echo [4/4] Opening browser...
  if /i "%DRY_RUN%"=="1" (
    echo [DRY_RUN] start "" "http://localhost:%APP_PORT%"
  ) else (
    start "" "http://localhost:%APP_PORT%"
  )
)

echo.
echo Done.
echo - URL: http://localhost:%APP_PORT%
echo - FFmpeg: %FFMPEG_CMD%
echo - FFprobe: %FFPROBE_CMD%
echo - Set USE_DEV_MODE=1 before running to use watch mode.
echo - Set NO_BROWSER=1 before running to skip browser auto-open.
echo - Set DRY_RUN=1 before running to test script flow only.
echo.
exit /b 0

:load_env
if not exist "%~1" goto :eof
for /f "usebackq tokens=1* delims==" %%A in ("%~1") do (
  if /i "%%A"=="PORT" set "APP_PORT=%%~B"
  if /i "%%A"=="FFMPEG_PATH" set "FFMPEG_CMD=%%~B"
  if /i "%%A"=="FFPROBE_PATH" set "FFPROBE_CMD=%%~B"
)
goto :eof
