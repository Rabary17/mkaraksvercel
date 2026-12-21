@echo off
rem Double-clic : met yt-dlp à jour puis attend les demandes YouTube du back-office.
cd /d "%~dp0"
python -m pip install -q -U yt-dlp certifi
python youtube_agent.py %*
pause
