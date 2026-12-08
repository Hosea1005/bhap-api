@echo off
rem Pembungkus gateway.ps1 supaya bisa dijalankan tanpa mengubah
rem ExecutionPolicy PowerShell. Contoh: gateway start | stop | reload | status | logs
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0gateway.ps1" %*
