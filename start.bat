@echo off
setlocal EnableExtensions
chcp 65001 >nul
title SEMS - Start
cd /d "%~dp0"

echo.
echo  ===============================================
echo    SEMS - Portali i Sigurt Akademik  (START)
echo  ===============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js nuk u gjet. Instaloje nga https://nodejs.org ^(versioni LTS^) dhe provo perseri.
  goto :fail
)

rem --- A eshte tashme i ndezur? ---
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 4000,5173 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 (
  echo [i] SEMS duket se eshte tashme i ndezur. Per ta rinisur, kliko fillimisht stop.bat
  goto :open
)

rem --- Instalimi i paketave (vetem heren e pare) ---
if not exist "backend\node_modules" (
  echo [..] Po instalohen paketat e backend-it ^(heren e pare, 1-2 minuta^)...
  call npm --prefix backend install --no-audit --no-fund
  if errorlevel 1 goto :fail
)
if not exist "frontend\node_modules" (
  echo [..] Po instalohen paketat e frontend-it ^(heren e pare, 1-2 minuta^)...
  call npm --prefix frontend install --no-audit --no-fund
  if errorlevel 1 goto :fail
)

rem --- Konfigurimi i pare: backend\.env (modaliteti DEMO, me 2 portofola demo) ---
if not exist "backend\.env" (
  node scripts\setup-env.mjs
  if errorlevel 1 goto :fail
)

rem --- Compellio Registry API lokal (Docker). Pa Docker: Registry i simuluar (mock). ---
where docker >nul 2>nul
if errorlevel 1 (
  echo [i] Docker nuk u gjet: Compellio Registry punon ne modalitetin MOCK. Instalo Docker Desktop per Registry-n e vertete.
) else (
  echo [..] Po niset Compellio Registry API ^(http://localhost:8080^) me Docker...
  docker compose -f "%~dp0registry\docker-compose.yml" up -d
  if errorlevel 1 (
    echo [!] Registry nuk u nis. A eshte i hapur Docker Desktop? Vazhdon ne modalitetin MOCK.
  ) else (
    set "COMPELLIO_URL=http://localhost:8080"
  )
)

echo.
echo [..] Po niset backend-i  ^(http://localhost:4000^)...
start "SEMS Backend" /D "%~dp0backend" cmd /c "npm start || pause"

echo [..] Po niset frontend-i ^(http://localhost:5173^)...
start "SEMS Frontend" /D "%~dp0frontend" cmd /c "npm run dev || pause"

rem --- Prit derisa te dy serverat te jene gati (max ~40 s) ---
powershell -NoProfile -Command "$t=0; while($t -lt 40){ $b=Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue; $f=Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue; if($b -and $f){ exit 0 }; Start-Sleep 1; $t++ }; exit 1"
if errorlevel 1 (
  echo [!] Serverat nuk u nisen ne kohe. Shiko dritaret "SEMS Backend" dhe "SEMS Frontend" per gabimin.
  goto :fail
)
echo [OK] SEMS eshte i ndezur.

:open
if defined SEMS_NO_BROWSER goto :done
start "" "http://localhost:5173"

:done
echo.
echo  Per ta ndalur projektin: kliko stop.bat
echo.
timeout /t 5 >nul
exit /b 0

:fail
echo.
pause
exit /b 1
