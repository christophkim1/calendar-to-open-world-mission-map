@echo off
rem Double-click to run the mission map. Keep this window open while you use it.
cd /d "%~dp0"
where py >nul 2>nul && (py server.py %* & goto :end)
where python >nul 2>nul && (python server.py %* & goto :end)
echo Python isn't installed. Get it free from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then run this again.
:end
pause
