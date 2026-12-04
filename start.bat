@echo off
REM Dubbelklik dit bestand om Mijn Reizen te starten.
title Mijn Reizen
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is niet gevonden. Installeer het via https://nodejs.org ^(de LTS-versie^),
  echo start daarna je pc opnieuw op en probeer het nog een keer.
  pause
  exit /b 1
)

REM Draait de app al (bijv. een vergeten venster)? Dan die eerst stoppen, zodat je altijd de nieuwste versie krijgt.
set STOPPED=
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":5173 .*LISTENING"') do (
  if not defined STOPPED echo De app draaide nog ^(proces %%P^). Die wordt eerst gestopt...
  taskkill /PID %%P /F >nul 2>nul
  set STOPPED=1
)
if defined STOPPED timeout /t 2 /nobreak >nul

echo Pakketten controleren ^(na een update kan dit even duren^)...
call npm install --no-audit --no-fund --loglevel=error
if errorlevel 1 (
  echo.
  echo Er ging iets mis bij npm install. Maak een screenshot van dit venster.
  pause
  exit /b 1
)

echo.
echo Mijn Reizen draait op http://localhost:5173 en opent zo in je browser.
echo Laat dit venster open. Sluit het om de app te stoppen.
echo.
call npm run dev -- --open --bypass-lock
pause
