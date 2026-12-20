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

## Durée et qualité

Environ 4 minutes par chanson sur un ordinateur sans carte graphique (2 cœurs), quelques
dizaines de secondes avec une carte NVIDIA.

Comparé aux fichiers music.ai déjà dans le bucket, sur deux chansons : 83 à 85 % des mots
démarrent à moins de 0,3 s de la référence, et les accords concordent 70 % et 92 % du temps.
Les lignes de `karaoke.json` → `lignes_a_verifier` sont celles où le calage est le moins sûr.
