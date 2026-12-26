@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0"

set "PORT=3456"
if exist ".env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
    if /I "%%A"=="PORT" if not "%%B"=="" (
      for /f "tokens=1" %%P in ("%%B") do set "PORT=%%P"
    )
  )
)

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js ne najden. Ustanovite Node.js LTS s sajta https://nodejs.org
  pause
  exit /b 1
)

if not exist "backend\node_modules" (
  echo [*] Ustanovka zavisimostej backend...
  call npm --prefix backend install
  if errorlevel 1 goto :build_err
)

if not exist "frontend\node_modules" (
  echo [*] Ustanovka zavisimostej frontend...
  call npm --prefix frontend install
  if errorlevel 1 goto :build_err
)

if not exist "backend\dist\index.js" (
  echo [*] Sborka backend...
  call npm --prefix backend run build
  if errorlevel 1 goto :build_err
)

if not exist "frontend\dist\index.html" (
  echo [*] Sborka frontend...
  call npm --prefix frontend run build
  if errorlevel 1 goto :build_err
)

set "CINEMA_URL=http://127.0.0.1:%PORT%"

powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri '%CINEMA_URL%/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  if not exist "data" mkdir "data"
  echo [*] Zapusk servera Lisij Kinozal na portu %PORT%...
  start "LisaCinemaServer" /min cmd /c "cd /d ""%~dp0"" && node backend\dist\index.js >> data\server.log 2>&1"
  echo [*] Ozhidanie gotovnosti servera...
  powershell -NoProfile -Command "$ok=$false; for($i=0; $i -lt 25; $i++) { Start-Sleep -Milliseconds 800; try { $r = Invoke-RestMethod -Uri '%CINEMA_URL%/api/health' -TimeoutSec 2; if($r.ok){ $ok=$true; break } } catch {} }; if(-not $ok){ exit 1 }"
  if errorlevel 1 (
    echo [!] Server ne otvetil za 20 sekund. Proverte log: data\server.log
    pause
    exit /b 1
  )
)

set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"

if defined BROWSER (
  start "" "!BROWSER!" --app=%CINEMA_URL% --start-fullscreen --autoplay-policy=no-user-gesture-required
) else (
  start "" "%CINEMA_URL%"
)

exit /b 0

:build_err
echo [!] Oshibka pri ustanovke ili sborke proekta.
pause
exit /b 1
