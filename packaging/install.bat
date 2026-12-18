@echo off
cd /d "%~dp0"
tabray-host.exe install %*
echo.
pause
