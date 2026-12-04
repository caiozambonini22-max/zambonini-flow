@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Zambonini Flow

where node >nul 2>nul
if errorlevel 1 goto semnode

if exist cloudflared.exe goto temcf
echo Baixando o tunel da Cloudflare (so na primeira vez)...
curl -L -o cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
:temcf

if exist senha.txt goto temsenha
echo.
echo Crie uma senha para entrar no painel (usuario: caio)
set /p SENHA=Senha: 
>senha.txt echo %SENHA%
:temsenha

echo.
echo Abrindo o painel... (usuario: caio  /  senha: a que voce criou)
start "" http://localhost:3000
node server.js
pause
exit /b

:semnode
echo Node.js nao encontrado. Instalando...
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
echo.
echo Pronto! Feche esta janela e abra o INICIAR.bat de novo.
pause
