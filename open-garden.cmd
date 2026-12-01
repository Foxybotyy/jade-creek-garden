@echo off
rem Starts a small local server for the garden and opens it in your browser.
rem Keep this window open while you visit. Close it to stop.
cd /d "%~dp0"
where npm >nul 2>nul || (
  echo Node.js is needed. Install it from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules call npm install
if not exist public\assets\hdr\forest.png (
  echo The garden assets are missing. Run "npm run assets" first.
  pause
  exit /b 1
)
call npm run build || (
  pause
  exit /b 1
)
call npm run preview -- --open --port 5180
pause
