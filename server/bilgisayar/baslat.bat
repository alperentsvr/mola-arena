@echo off
rem Mola Arena sunucusunu baslatir. Cift tiklayarak da calisir.
rem Ornek: baslat.bat -Yerel   (tunel acmadan)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0baslat.ps1" %*
pause
