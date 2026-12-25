@echo off
setlocal
pushd "%~dp0" || exit /b 1

where uv.exe >nul 2>&1 || (
    echo Error: uv is not available on PATH.
    goto failed
)
where npm.cmd >nul 2>&1 || (
    echo Error: npm is not available on PATH. Install Node.js first.
    goto failed
)

if not exist "frontend\node_modules\.bin\vite.cmd" (
    echo Installing frontend dependencies...
    call npm.cmd --prefix "frontend" ci --no-audit --no-fund
    if errorlevel 1 goto failed
)

set "NOVELDESK_API_TARGET=http://127.0.0.1:8000"
start "NovelDesk Backend" /D "%CD%" "%ComSpec%" /d /k "uv run --project backend --locked uvicorn noveldesk.main:app --host 127.0.0.1 --port 8000"
if errorlevel 1 goto failed
start "NovelDesk Frontend" /D "%CD%\frontend" "%ComSpec%" /d /k "npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort"
if errorlevel 1 goto failed

echo After both services are ready, open http://127.0.0.1:5173/
popd
exit /b 0

:failed
echo Startup stopped. Check the error above and any opened service window.
pause
popd
exit /b 1
