@echo off
setlocal
cd /d "%~dp0.."
"%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\MSBuild.exe" "src\push-ups.csproj" /nologo /target:Build /property:Smoke=true /property:Configuration=Release /verbosity:minimal
if errorlevel 1 exit /b 1
xcopy "web\dist\*" "tests\build\web\" /E /I /Y /Q >nul
if errorlevel 1 exit /b 1
"tests\build\push-ups.exe"
exit /b %errorlevel%
