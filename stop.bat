@echo off
setlocal EnableExtensions
chcp 65001 >nul
title SEMS - Stop
cd /d "%~dp0"

echo.
echo  ===============================================
echo    SEMS - Portali i Sigurt Akademik  (STOP)
echo  ===============================================
echo.

rem --- Mbyll dritaret e nisura nga start.bat (bashke me proceset brenda tyre) ---
taskkill /FI "WINDOWTITLE eq SEMS Backend*" /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq SEMS Frontend*" /T /F >nul 2>nul

rem --- Siguri shtese: ndal vetem proceset Node qe degjojne ne portat 4000 / 5173 ---
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4000,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue } | Where-Object { $_.ProcessName -eq 'node' } | Stop-Process -Force -ErrorAction SilentlyContinue"

rem --- Compellio Registry lokal (nese u nis me Docker). Te dhenat mbeten ne volume. ---
where docker >nul 2>nul
if not errorlevel 1 docker compose -f "%~dp0registry\docker-compose.yml" stop >nul 2>nul

powershell -NoProfile -Command "Start-Sleep 1; if (Get-NetTCPConnection -LocalPort 4000,5173 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 (
  echo [!] Nje program tjeter po perdor ende porten 4000 ose 5173.
) else (
  echo [OK] SEMS u ndal.
)
echo.
timeout /t 3 >nul
exit /b 0
