@echo off
rem Double-clic : installe (la premiere fois) ce qu il faut dans un dossier .venv, puis attend les demandes du back-office.
rem Liens YouTube + fabrication complete des karaokes sur cet ordinateur. Laisser la fenetre ouverte.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Premiere installation : environ 10 minutes et 3 Go...
  python -m venv .venv || goto :erreur
  ".venv\Scripts\python.exe" -m pip install -q -U pip
  ".venv\Scripts\python.exe" -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchaudio==2.8.0 || goto :erreur
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto :erreur
  ".venv\Scripts\python.exe" -m pip install onnxruntime pretty_midi mir_eval resampy scipy
  ".venv\Scripts\python.exe" -m pip install --no-deps basic-pitch==0.4.0
)
".venv\Scripts\python.exe" -m pip install -q -U yt-dlp certifi
where ffmpeg >nul 2>nul || echo ATTENTION : ffmpeg introuvable. Installe-le avec : winget install Gyan.FFmpeg  puis rouvre cette fenetre. Sans lui, pas de versions par ton.
".venv\Scripts\python.exe" agent.py %*
pause
exit /b
:erreur
echo Installation impossible. Verifie que Python 3.10 a 3.13 est installe et la connexion internet.
pause
