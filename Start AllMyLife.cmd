@echo off
setlocal
cd /d "%~dp0"
title AllMyLife

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   AllMyLife needs Node.js to save your memories to a file.
  echo   Install it from https://nodejs.org and then double-click this file again.
  echo.
  echo   ^(You can also open public\index.html directly - memories are then
  echo   saved inside that browser only.^)
  echo.
  pause
  exit /b 1
)

node server.js --open
if errorlevel 1 pause
