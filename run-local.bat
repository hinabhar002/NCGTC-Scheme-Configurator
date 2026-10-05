@echo off
setlocal
set ROOT_DIR=%~dp0
set API_DIR=%ROOT_DIR%artifacts\api-server
if "%PORT%"=="" set PORT=8080
set APP_PORT=%PORT%

where java >nul 2>nul || (echo Missing Java 8 or newer. See LOCAL_SETUP.md.& exit /b 1)
where javac >nul 2>nul || (echo Missing Java JDK compiler. See LOCAL_SETUP.md.& exit /b 1)

set CLASSES_DIR=%API_DIR%\target\java8-classes
set WEB_DIR=%ROOT_DIR%artifacts\ncgtc-scheme-configurator\public
if not exist "%CLASSES_DIR%" mkdir "%CLASSES_DIR%"
javac -source 1.8 -target 1.8 -d "%CLASSES_DIR%" "%API_DIR%\src\main\java\in\ncgtc\localapi\NcgtcLocalApiApplication.java"
if errorlevel 1 exit /b %errorlevel%
java -cp "%CLASSES_DIR%" in.ncgtc.localapi.NcgtcLocalApiApplication %APP_PORT% "%WEB_DIR%"
endlocal
