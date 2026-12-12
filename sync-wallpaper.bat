@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync-wallpaper.ps1"
if %errorlevel% neq 0 pause
