@echo off
setlocal EnableExtensions

cd /d "%~dp0"
set "WORKDIR=%CD%"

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

set "APP_PORT=3000"
if defined PORT set "APP_PORT=%PORT%"
if exist ".env" (
  for /f "usebackq tokens=1* delims==" %%A in (".env") do (
    if /i "%%A"=="PORT" set "APP_PORT=%%B"
  )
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
echo - Set USE_DEV_MODE=1 before running to use watch mode.
echo - Set NO_BROWSER=1 before running to skip browser auto-open.
echo - Set DRY_RUN=1 before running to test script flow only.
echo.
exit /b 0
