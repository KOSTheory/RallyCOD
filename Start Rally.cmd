@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required.
  pause
  exit /b 1
)
if not exist "package.json" (
  echo The Rally project files are missing. Launch this file from the repository folder.
  pause
  exit /b 1
)
call npm run desktop
if errorlevel 1 pause
endlocal
