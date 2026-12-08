@echo off
chcp 65001 >nul
title Randevu Sistemi
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :node_yok

if not exist ".env" copy ".env.example" ".env" >nul

if exist "node_modules\fastify\package.json" goto :baslat
echo  Ilk calistirma: gerekli paketler kuruluyor, bu bir-iki dakika surebilir...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto :kurulum_hatasi

:baslat
start "" "http://localhost:3000/panel"
node src\server.js
echo.
echo  Sunucu durdu.
pause
exit /b 0

:node_yok
echo.
echo  Node.js bulunamadi. https://nodejs.org adresinden LTS surumunu, 24 veya ustu, kurun;
echo  sonra bu dosyayi yeniden calistirin.
echo.
pause
exit /b 1

:kurulum_hatasi
echo  Paketler kurulamadi. Internet baglantisini kontrol edip tekrar deneyin.
pause
exit /b 1
