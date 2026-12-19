@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\electron.cmd" (
  echo Dependencies are missing. Open PowerShell in this folder and run npm install --no-package-lock.
  pause
  exit /b 1
)
call npm run desktop
if errorlevel 1 pause
endlocal
