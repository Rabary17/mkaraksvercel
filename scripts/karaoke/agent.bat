@echo off
rem Double-clic : attend les demandes du back-office (liens YouTube + fabrication complete des karaokes). Laisser la fenetre ouverte.
rem Environnement Python, dans cet ordre : celui du banc d essai (%USERPROFILE%\venv-bench) s il contient deja PyTorch et Demucs,
rem sinon .venv a cote de ce fichier, complete ou cree au besoin (premiere fois : environ 10 minutes et 3 Go).
cd /d "%~dp0"
set "PY=%USERPROFILE%\venv-bench\Scripts\python.exe"
if exist "%PY%" "%PY%" -c "import torch, torchaudio, demucs, librosa, soundfile" 2>nul && goto :pret
set "PY=.venv\Scripts\python.exe"
if exist "%PY%" "%PY%" -c "import torch, torchaudio, demucs, librosa, soundfile" 2>nul && goto :pret
echo Installation des outils de traitement : environ 10 minutes et 3 Go...
if not exist "%PY%" python -m venv .venv || goto :erreur
"%PY%" -m pip install -q -U pip
"%PY%" -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchaudio==2.8.0 || goto :erreur
"%PY%" -m pip install -r requirements.txt || goto :erreur
:pret
echo Environnement Python : %PY%
rem Petits complements, installes seulement s ils manquent : telechargement YouTube, notes des accords (Basic Pitch).
"%PY%" -c "import yt_dlp, certifi" 2>nul || "%PY%" -m pip install -q -U yt-dlp certifi
"%PY%" -c "import onnxruntime, pretty_midi, mir_eval, resampy" 2>nul || "%PY%" -m pip install -q onnxruntime pretty_midi mir_eval resampy scipy
"%PY%" -c "import basic_pitch" 2>nul || "%PY%" -m pip install -q --no-deps basic-pitch==0.4.0
where ffmpeg >nul 2>nul || echo ATTENTION : ffmpeg introuvable. Installe-le avec : winget install Gyan.FFmpeg  puis rouvre cette fenetre. Sans lui, pas de versions par ton.
:boucle
"%PY%" agent.py %*
rem Code 75 : le programme a ete mis a jour sur le disque, on le relance.
if errorlevel 75 if not errorlevel 76 goto :boucle
pause
exit /b
:erreur
echo Installation impossible. Verifie que Python 3.10 a 3.13 est installe et la connexion internet.
pause
