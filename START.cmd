@echo off
setlocal
cd /d "%~dp0"
where node >nul || goto fail
docker info >nul 2>&1 || (echo Start Docker Desktop and wait for the engine. & goto fail)
if not exist .env node scripts\setup.cjs
if not exist .env goto fail
if not exist evidence mkdir evidence
docker build -t palimpsest:local . || goto fail
docker compose up -d --no-build --wait --wait-timeout 240 || goto fail
docker compose ps >evidence\docker-services.txt
set BASE_URL=http://127.0.0.1:8080
node --env-file=.env scripts\rehearsal.cjs || goto fail
node --env-file=.env scripts\field.cjs data\hearing.json demo-%RANDOM% || goto fail
curl.exe -fsS http://127.0.0.1:8080/health >evidence\health.json || goto fail
echo Open .env privately for CURATOR_PASSWORD, EXAMINER_PASSWORD and HISTORIAN_PASSWORD.
echo Keep .env private. Use a fresh folio name for a new demonstration.
start "" http://127.0.0.1:8080/
pause
exit /b 0
:fail
echo Launch failed. Check Docker Desktop, Node 22.12+ or 24, available ports and the error above.
pause
exit /b 1
