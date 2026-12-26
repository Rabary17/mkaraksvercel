# MP3 → karaoké

Ce traitement est lancé automatiquement par le back-office (« Créer le karaoké automatiquement », via
`worker.py` sur GitHub Actions). `karaoke.py` peut aussi s'utiliser seul, sur un ordinateur. Il remplace le traitement fait jusqu'ici à la main dans music.ai : à partir de la
chanson complète et du texte des paroles, il produit les fichiers que le back-office attend.

| Fichier | Contenu | Où le déposer dans /admin |
| --- | --- | --- |
| `instrument.mp3` | la musique sans la voix | Instrumental |
| `lyrics.json` | paroles synchronisées mot à mot | Paroles synchronisées |
| `chord.json` | accords | Accords |
| `karaoke.json` | tonalité, tempo, lignes à vérifier | (à recopier : tonalité, BPM) |
| `vocal.mp3` | la voix seule, pour contrôle | ne pas publier |

## Installation (une fois)

```
python -m venv .venv
.venv\Scripts\activate            (Windows)   |   source .venv/bin/activate   (Mac, Linux)
pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchaudio==2.8.0
pip install -r scripts/karaoke/requirements.txt
```

Au premier lancement, deux modèles sont téléchargés (environ 1,3 Go au total).

## Utilisation

```
python scripts/karaoke/karaoke.py "Aloma - Eto ambaravarankely.mp3" --paroles parole.txt
python scripts/karaoke/karaoke.py "D:\karaokes"      # un sous-dossier par chanson : le MP3 + parole.txt
```

Depuis Python :

```python
from karaoke import mp3_vers_karaoke
r = mp3_vers_karaoke("chanson.mp3", paroles="parole.txt", sortie="resultat/")
print(r["key"], r["bpm"], r["paroles"]["lignes_a_verifier"])
```

Le texte des paroles : une ligne chantée par ligne, répétitions écrites en entier (un refrain
chanté trois fois doit apparaître trois fois). Les titres de section (« Refrain », « Couplet 1 »,
« (x2) ») sont ignorés. Sans texte, le script tente une transcription automatique
(`pip install faster-whisper`), mais en malgache le résultat est inutilisable : fournissez le texte.

## Traitement sur l'ordinateur de l'administrateur

`agent.bat` (double-clic) installe la première fois les outils dans `.venv` puis lance `agent.py`, qui reste ouvert :
il télécharge les liens YouTube demandés et, si le back-office est réglé sur « Mon ordinateur », fabrique les karaokés
ici et les publie. Réglages dans `.agent.env` (`KARAOKE_WORKER_TOKEN=…`). `python agent.py --verifier` liste ce qui manque.
Avec une carte NVIDIA, réinstaller torch en version CUDA dans `.venv` accélère beaucoup la séparation.

## Décompte de batteur

Le décompte habituel aux baguettes est ajouté devant l'instrumental, sur deux mesures à quatre temps : deux coups
lents (un temps sur deux) puis quatre coups (un par temps), et la musique démarre. Il est calé sur la pulsation mesurée
de la chanson (`decompte.py`), juste avant le premier son du morceau (dans le silence du début s'il y en a un). Le son
est celui de deux baguettes frappées l'une contre l'autre ; il n'est jamais transposé. Paroles, accords et notes sont
reculés de la durée ajoutée devant (jusqu'à huit temps, soit 4 s à 120 à la noire). `--sans-decompte` (ou
`KARAOKE_DECOMPTE=0` pour le programme de GitHub) ne l'ajoute pas. La ligne `decompte` de `karaoke.json` donne la durée,
la période, et la « netteté » de la pulsation ; sous 2,5 la pulsation est jugée incertaine et le dernier claquement
précède simplement le premier son d'un temps (à écouter).

## Notes des instruments (mode musicien)

`notes.py` écrit `notes.json` : les notes de chaque instrument présent (voix, guitare, piano, basse, batterie, autres).
Le procédé dépend de l'instrument (voir l'en-tête du fichier). Guitare et piano demandent une seconde séparation
(`htdemucs_6s`) et, pour les accords plaqués, Basic Pitch :
`pip install onnxruntime pretty_midi mir_eval resampy` puis `pip install --no-deps basic-pitch==0.4.0`.
Sans Basic Pitch, seule la ligne principale de ces instruments est notée. `--sans-notes` saute l'étape.

## Pistes du lecteur et archive

Avec les notes, le programme écrit `lecteur/<piste>.ogg` : une piste par instrument (drums, bass, guitar, piano, other,
voice, clic), que l'appli mélange elle-même. `other` est l'instrumental moins les autres pistes : la somme redonne
exactement l'instrumental. Avec `--archiver` (case « Tout enregistrer » du back-office), il garde aussi
`pistes/<source>.flac` : la piste de chaque source en qualité d'origine, reculée de la durée du décompte.

## Versions dans chaque ton

Après les accords, le programme fabrique l'instrumental dans les 16 tons (−8 … +8) : `tons/instrument-tm3.ogg` (−3),
`instrument-tp2.ogg` (+2)… en Opus 48 kbit/s (`tonalite.py`). Méthode « hybride » : batterie jamais décalée, basse décalée
de ce qui ramène sa note de base dans 41–165 Hz (à l'octave près), autres instruments décalés avec Rubber Band (filtre
`rubberband` de ffmpeg). Il faut un ffmpeg qui contient ce filtre et l'encodeur Opus (sous Ubuntu : `apt-get install ffmpeg` ;
sous Windows : `winget install Gyan.FFmpeg`) ; sinon l'étape est ignorée avec un message et le karaoké est produit sans.
`--sans-tons` saute l'étape. Compter environ 6 à 7 minutes de plus par chanson sur un ordinateur à 2 cœurs sans carte graphique, et environ 1,5 à 2 Mo par ton (≈ 25 à 30 Mo par chanson pour les 16).
Rubber Band est sous licence GPL : il ne sert que sur la machine de fabrication, jamais dans le navigateur.

## Durée et qualité

Environ 4 minutes par chanson sur un ordinateur sans carte graphique (2 cœurs), quelques
dizaines de secondes avec une carte NVIDIA.

Comparé aux fichiers music.ai déjà dans le bucket, sur deux chansons : 83 à 85 % des mots
démarrent à moins de 0,3 s de la référence, et les accords concordent 70 % et 92 % du temps.
Les lignes de `karaoke.json` → `lignes_a_verifier` sont celles où le calage est le moins sûr.
