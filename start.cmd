@echo off
chcp 65001 >nul
title 골든 북 팩토리
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 ( echo  [!] Node.js 필요 — https://nodejs.org LTS 설치 후 재실행 & pause & exit /b 1 )
if not exist node_modules ( echo  처음 실행 — 부품 설치 중... & call npm install --no-audit --no-fund )
echo.
echo  ◆ 골든 북 팩토리를 시작합니다 ◆  (이 검은 창은 닫지 마세요)
echo.
start "" "http://localhost:8487"
node server.js
pause
