@echo off
setlocal
cd /d "%~dp0"
"%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\MSBuild.exe" "src\push-ups.csproj" /nologo /target:Build /property:Configuration=Release /verbosity:minimal
if errorlevel 1 exit /b 1
if not exist "app\web" mkdir "app\web"
xcopy "web\dist\*" "app\web\" /E /I /Y /Q >nul
exit /b %errorlevel%
