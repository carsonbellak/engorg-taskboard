@echo off
chcp 65001 >nul
title Send my changes to the desktop
"%~dp0nodejs\node.exe" "%~dp0send-to-desktop.js" %*
echo.
pause
