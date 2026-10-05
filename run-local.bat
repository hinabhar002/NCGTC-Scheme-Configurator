@echo off
setlocal
set ROOT_DIR=%~dp0
set FRONTEND_DIR=%ROOT_DIR%artifacts\ncgtc-scheme-configurator
set API_DIR=%ROOT_DIR%artifacts\api-server
if "%PORT%"=="" set PORT=8080
set APP_PORT=%PORT%

where java >nul 2>nul || (echo Missing Java 17 or newer. See LOCAL_SETUP.md.& exit /b 1)
where mvn >nul 2>nul || (echo Missing Maven. See LOCAL_SETUP.md.& exit /b 1)
where node >nul 2>nul || (echo Missing Node.js. See LOCAL_SETUP.md.& exit /b 1)
where pnpm >nul 2>nul || (echo Missing pnpm. See LOCAL_SETUP.md.& exit /b 1)

cd /d "%ROOT_DIR%"
if not exist "%ROOT_DIR%node_modules" (
  call pnpm install --frozen-lockfile
  if errorlevel 1 exit /b %errorlevel%
)

set BASE_PATH=/
set PORT=5173
call pnpm --filter @workspace/ncgtc-scheme-configurator run build
if errorlevel 1 exit /b %errorlevel%

set PORT=%APP_PORT%
set STATIC_DIR=%API_DIR%\src\main\resources\static
if exist "%STATIC_DIR%" rmdir /s /q "%STATIC_DIR%"
mkdir "%STATIC_DIR%"
xcopy "%FRONTEND_DIR%\dist\public\*" "%STATIC_DIR%\" /E /I /Y >nul
if errorlevel 1 exit /b %errorlevel%

call mvn -f "%API_DIR%\pom.xml" clean package -DskipTests
if errorlevel 1 exit /b %errorlevel%

java -jar "%API_DIR%\target\ncgtc-local-api.jar" --server.port=%APP_PORT%
endlocal
