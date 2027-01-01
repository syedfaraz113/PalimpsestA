@echo off
setlocal
cd /d "%~dp0"
if exist .git (echo This folder already has Git history. & goto finish)
if not exist history.bundle (echo Missing history.bundle & goto finish)
git init -b feature/hearing || goto finish
git fetch history.bundle refs/heads/main:refs/heads/main refs/heads/feature/hearing:refs/remotes/bundle/hearing refs/tags/starter:refs/tags/starter refs/tags/rc-241934:refs/tags/rc-241934 || goto finish
git reset --mixed refs/remotes/bundle/hearing || goto finish
git status --short
echo Local Git history imported. No files were pushed.
echo In PowerShell add your empty private repository as origin and push main first.
:finish
pause
