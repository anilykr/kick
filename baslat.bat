@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"

title Kick Cekilis Botu

REM --- Node var mi? ---
where node >nul 2>nul
if errorlevel 1 (
    echo.
    echo  [HATA] Node.js bulunamadi.
    echo  https://nodejs.org adresinden kurup tekrar dene.
    echo.
    pause
    exit /b 1
)

REM --- Portu .env'den oku, yoksa 3000 ---
set "PORT=3000"
if exist ".env" (
    for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
        if /i "%%~A"=="PORT" set "PORT=%%~B"
    )
)
REM Satir sonundaki bosluklari temizle
for /f "tokens=* delims= " %%P in ("!PORT!") do set "PORT=%%P"

REM --- Bot zaten aciksa ikinci kopyayi baslatma, paneli ac ---
REM Ayni portu iki surec dinleyemez; ikinci pencere hata verip kapanirdi.
netstat -ano | findstr /R /C:":!PORT! .*LISTENING" >nul
if not errorlevel 1 (
    echo.
    echo  Bot zaten acik ^(port !PORT! kullanimda^). Panel tarayicida aciliyor.
    echo  Yeniden baslatmak istiyorsan once acik olan bot penceresini kapat.
    echo.
    start "" "http://localhost:!PORT!"
    pause
    exit /b 0
)

echo.
echo  Kick Cekilis Botu baslatiliyor...
echo  Panel: http://localhost:!PORT!
echo  Oyunlar: http://localhost:3001
echo.

REM --- Sunucu ayaga kalkinca tarayiciyi ac ---
REM npm start engelleyici oldugu icin tarayiciyi ayri bir surecte,
REM kisa bir gecikmeyle aciyoruz.
start "" powershell -NoProfile -WindowStyle Hidden -Command ^
    "Start-Sleep -Seconds 2; Start-Process 'http://localhost:!PORT!'"

REM --- Botu calistir (npm start ile ayni komut) ---
node --env-file-if-exists=.env src\index.js

echo.
echo  Bot durdu.
pause
