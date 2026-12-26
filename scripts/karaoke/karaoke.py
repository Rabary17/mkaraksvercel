#!/usr/bin/env python3
"""
MP3 -> karaoké Mkaraks, sans service payant.

À partir de la chanson complète (et, si possible, du texte des paroles), produit
dans un dossier les fichiers attendus par le back-office :

    instrument.mp3   la musique sans la voix
    vocal.mp3        la voix seule (contrôle, non publiée)
    lyrics.json      paroles synchronisées mot à mot
    chord.json       accords
    karaoke.json     tonalité, tempo et rapport de qualité

Étapes : séparation voix/musique (Demucs) -> calage des paroles sur la voix
(alignement forcé MMS, multilingue donc valable pour le malgache) -> accords,
tonalité et tempo (librosa).

Usage :
    python karaoke.py "chanson.mp3" --paroles parole.txt
    python karaoke.py dossier/            # un MP3 + parole.txt par sous-dossier

Depuis Python :
    from karaoke import mp3_vers_karaoke
    resultat = mp3_vers_karaoke("chanson.mp3", paroles="parole.txt")
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import warnings
from pathlib import Path

import numpy as np

warnings.filterwarnings("ignore", category=UserWarning)
warnings.filterwarnings("ignore", category=FutureWarning)

SR_SEP = 44100  # Demucs
SR_ALI = 16000  # alignement
FPS = 50  # trames par seconde du modèle d'alignement (pas de 20 ms)
NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
AUDIO_EXT = (".mp3", ".m4a", ".wav", ".flac", ".ogg", ".opus", ".aac")
DEJA_PRODUIT = re.compile(r"^(instrument|instrumental|vocal|vocals|music)\b", re.I)


# ───────────────────────────── audio ─────────────────────────────

def _ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raise RuntimeError("ffmpeg introuvable : installez-le ou faites `pip install imageio-ffmpeg`.")


def lire_audio(chemin: Path, sr: int, canaux: int) -> np.ndarray:
    """Décode n'importe quel format en float32, forme (canaux, échantillons)."""
    cmd = [_ffmpeg(), "-v", "error", "-i", str(chemin), "-vn", "-f", "f32le", "-ac", str(canaux), "-ar", str(sr), "-"]
    brut = subprocess.run(cmd, capture_output=True)
    if brut.returncode != 0 or not brut.stdout:
        raise RuntimeError(f"Lecture impossible de {chemin.name} : {brut.stderr.decode(errors='ignore').strip()}")
    return np.frombuffer(brut.stdout, dtype=np.float32).reshape(-1, canaux).T.copy()


def ecrire_mp3(chemin: Path, audio: np.ndarray, sr: int, debit: str = "192k") -> None:
    """audio : (canaux, échantillons) en float32."""
    audio = np.clip(audio, -1.0, 1.0).astype(np.float32)
    # ffmpeg rend le MP3 par son tuyau de sortie et c'est Python qui écrit le fichier : sous Windows, ffmpeg n'a pas
    # toujours pu écrire lui-même dans le dossier temporaire de Python (« No such file or directory »).
    cmd = [_ffmpeg(), "-v", "error", "-f", "f32le", "-ac", str(audio.shape[0]), "-ar", str(sr), "-i", "-",
           "-c:a", "libmp3lame", "-b:a", debit, "-f", "mp3", "-"]
    r = subprocess.run(cmd, input=audio.T.tobytes(), capture_output=True)
    if r.returncode != 0 or not r.stdout:
        raise RuntimeError(f"Encodage impossible de {chemin.name} : {r.stderr.decode(errors='ignore').strip()}")
    ecrire_fichier(chemin, r.stdout)


def ecrire_fichier(chemin: Path, donnees: bytes) -> None:
    """Écrit un fichier en recréant son dossier s'il a disparu (dossiers temporaires vides parfois nettoyés sous Windows)."""
    if not chemin.parent.exists():
        print(f"   (dossier {chemin.parent} absent : recréé)", flush=True)
        chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_bytes(donnees)


# ───────────────────── 1. séparation voix / musique ─────────────────────

def separer_pistes(mix: np.ndarray, modele: str = "htdemucs", device: str | None = None) -> dict[str, np.ndarray]:
    """mix : (2, n) à 44,1 kHz. Renvoie une piste par source : drums, bass, other, vocals (mêmes formes)."""
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    net = get_model(modele)
    net.eval()
    x = torch.from_numpy(mix)
    ref = x.mean(0)
    moy, ect = ref.mean(), ref.std() + 1e-8
    with torch.no_grad():
        pistes = apply_model(net, ((x - moy) / ect)[None], device=device, split=True, overlap=0.25, shifts=0, progress=sys.stderr.isatty())[0]
    pistes = pistes * ect + moy
    return {nom: pistes[i].cpu().numpy() for i, nom in enumerate(net.sources)}


def separer(mix: np.ndarray, modele: str = "htdemucs", device: str | None = None) -> tuple[np.ndarray, np.ndarray]:
    """mix : (2, n) à 44,1 kHz. Renvoie (instrumental, voix), mêmes formes."""
    pistes = separer_pistes(mix, modele, device)
    voix = pistes["vocals"]
    return sum(v for k, v in pistes.items() if k != "vocals"), voix


def _pistes(sources: dict, instrumental: np.ndarray, presents: dict, dossier: Path, clics, d_decompte: float, archiver: bool, journal) -> tuple[dict, dict]:
    """Pistes du lecteur (mode musicien) : UN fichier par instrument, que l'appli mélange elle-même.

    drums, bass, guitar, piano : la piste de chaque instrument présent ; other : tout le reste de l'instrumental
    (vents, cordes, synthés, et les instruments absents ou non séparés), calculé par différence, de sorte que la somme
    des pistes redonne exactement l'instrumental ; voice : la voix d'origine (coupée par défaut dans l'appli) ;
    clic : les claquements du décompte, seuls (fichier court). Opus 48 kbit/s, reculées de la durée du décompte.

    Avec `archiver` : la piste de chaque source telle que séparée, en FLAC (qualité d'origine), même calage."""
    import soundfile as sf

    import decompte as dc
    import notes as nt
    import tonalite as tl

    def caler(y: np.ndarray) -> np.ndarray:
        return dc.appliquer(np.zeros((2, 1), dtype=np.float32), d_decompte, y, SR_SEP, avec_clics=False) if d_decompte else y

    lecteur: dict[str, Path] = {}
    ok, raison = tl.disponible()
    if not ok:
        journal(f"   pistes du lecteur ignorées : {raison}")
    else:
        (dossier / "lecteur").mkdir(parents=True, exist_ok=True)
        n = instrumental.shape[1]
        reste = instrumental.copy()
        for inst in ("drums", "bass", "guitar", "piano"):
            y = sources.get(nt.SOURCE[inst])
            if inst not in presents or y is None:
                continue  # absent ou non séparé : il reste dans « other »
            y = y[:, :n]
            reste[:, : y.shape[1]] -= y
            tl.encoder_opus(caler(y), dossier / "lecteur" / f"{inst}.ogg")
            lecteur[inst] = dossier / "lecteur" / f"{inst}.ogg"
        if float(np.max(np.abs(reste))) > 10 ** (-50 / 20) * float(np.max(np.abs(instrumental)) or 1.0):
            tl.encoder_opus(caler(reste), dossier / "lecteur" / "other.ogg")
            lecteur["other"] = dossier / "lecteur" / "other.ogg"
        if "vocals" in sources:
            tl.encoder_opus(caler(sources["vocals"][:, :n]), dossier / "lecteur" / "voice.ogg")
            lecteur["voice"] = dossier / "lecteur" / "voice.ogg"
        if clics is not None and clics.shape[1] > 1:
            tl.encoder_opus(clics, dossier / "lecteur" / "clic.ogg")
            lecteur["clic"] = dossier / "lecteur" / "clic.ogg"
        journal(f"   pistes du lecteur : {', '.join(lecteur)}")

    archive: dict[str, Path] = {}
    if archiver:
        (dossier / "pistes").mkdir(parents=True, exist_ok=True)
        niveau_fort = max(float(np.max(np.abs(v))) for v in sources.values())
        for nom, y in sources.items():
            if float(np.max(np.abs(y))) < niveau_fort * 10 ** (-50 / 20):  # source vide : rien à garder
                continue
            chemin = dossier / "pistes" / f"{nom}.flac"
            sf.write(str(chemin), np.clip(caler(y), -1.0, 1.0).T, SR_SEP, format="FLAC", subtype="PCM_16")
            archive[nom] = chemin
        journal(f"   pistes d'origine gardées : {', '.join(archive)}")
    return lecteur, archive


# ───────────────────── 2. paroles : nettoyage ─────────────────────

ETIQUETTE = re.compile(
    r"^\s*[\[(]?\s*(couplet|refrain|ref|intro|outro|pont|bridge|chorus|verse|andininy|fiverenana|isan'?andininy|solo|instrumental)"
    r"\s*\d*\s*[\])]?\s*[:.\-]?\s*$",
    re.I,
)


def lignes_paroles(texte: str) -> list[str]:
    """Garde les lignes chantées : retire titres de section, numéros, (x2), accolades…"""
    lignes = []
    for brute in texte.replace("\ufeff", "").splitlines():
        l = re.sub(r"\[[^\]]*\]", " ", brute)  # [Refrain]
        l = re.sub(r"[(]?\b[x×]\s*\d+\b[)]?|[(]\s*bis\s*[)]", " ", l, flags=re.I)  # (x2), bis
        l = re.sub(r"^\s*(\d+\s*[).:\-]|(ref|refrain|r)\s*[:.\-])\s*", "", l, flags=re.I)  # "1)", "Ref :"
        l = re.sub(r"\s+", " ", l).strip()
        if l and not ETIQUETTE.match(l) and re.search(r"[^\W\d_]", l):
            lignes.append(l)
    return lignes


def _phonetique(mot: str) -> str:
    """Forme lue par le modèle : a-z et apostrophe seulement."""
    s = unicodedata.normalize("NFKD", mot.lower().replace("’", "'").replace("`", "'"))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z']", "", s).strip("'")


# ───────────────────── 3. calage des paroles ─────────────────────

def _activite_voix(voix16: np.ndarray, n_trames: int) -> tuple[np.ndarray, np.ndarray]:
    """Niveau de la voix par trame (dB) et masque « ça chante »."""
    pas = len(voix16) / n_trames
    bords = (np.arange(n_trames + 1) * pas).astype(int)
    energie = np.array([np.sqrt(np.mean(voix16[a:b] ** 2) + 1e-12) if b > a else 1e-6 for a, b in zip(bords[:-1], bords[1:])])
    db = 20 * np.log10(energie + 1e-9)
    seuil = np.percentile(db, 95) - 32
    lisse = np.convolve(db, np.ones(5) / 5, mode="same")
    return db, lisse > seuil


def _emissions(voix16: np.ndarray, device: str):
    """Probabilités par trame, calculées par tranches (un morceau entier ne tient pas en mémoire)."""
    import torch
    from torchaudio.pipelines import MMS_FA as bundle

    net = bundle.get_model(with_star=False).to(device).eval()
    dico = bundle.get_dict(star=None)
    tranche, marge = 20 * SR_ALI, 2 * SR_ALI
    morceaux = []
    x = torch.from_numpy(voix16)
    with torch.inference_mode():
        for debut in range(0, len(x), tranche):
            a, b = max(0, debut - marge), min(len(x), debut + tranche + marge)
            em, _ = net(x[a:b][None].to(device))
            em = em[0].cpu()
            saut = round((debut - a) / SR_ALI * FPS)
            garde = round((min(len(x), debut + tranche) - debut) / SR_ALI * FPS)
            morceaux.append(em[saut:saut + garde])
    return torch.cat(morceaux), dico


def aligner(voix16: np.ndarray, lignes: list[str], device: str | None = None) -> tuple[list[dict], dict]:
    """Cale chaque mot des paroles sur la voix. Renvoie (lignes synchronisées, rapport)."""
    import torch
    import torchaudio.functional as F

    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    emission, dico = _emissions(voix16, device)
    n = emission.shape[0]
    par_trame = len(voix16) / SR_ALI / n  # secondes par trame
    db, actif = _activite_voix(voix16, n)

    # Dans les silences nets de la voix (>= 0,5 s), on interdit de poser un mot.
    emission = emission.clone()
    debut_silence = None
    for i in range(n + 1):
        muet = i < n and not actif[i]
        if muet and debut_silence is None:
            debut_silence = i
        elif not muet and debut_silence is not None:
            if i - debut_silence >= 25:
                a, b = debut_silence + 5, i - 5
                emission[a:b, :] = -30.0
                emission[a:b, 0] = 0.0
            debut_silence = None

    # Mots à caler (ceux sans lettre, « 2 » par exemple, sont replacés ensuite).
    mots = [(li, m, _phonetique(m)) for li, l in enumerate(lignes) for m in l.split()]
    cales = [k for k, (_, _, p) in enumerate(mots) if p and all(c in dico for c in p)]
    jetons, proprietaire = [], []
    for k in cales:
        for c in mots[k][2]:
            jetons.append(dico[c])
            proprietaire.append(k)
    if not jetons:
        raise RuntimeError("Aucune parole exploitable.")
    if len(jetons) > n:
        raise RuntimeError("Paroles trop longues pour cet audio : est-ce bien la bonne chanson ?")

    chemin, scores = F.forced_align(emission[None], torch.tensor([jetons], dtype=torch.int32), blank=0)
    chemin, scores = chemin[0].numpy(), scores[0].exp().numpy()

    # Trames -> (début, fin, confiance) de chaque mot.
    temps: dict[int, list[float]] = {}
    j, precedent = -1, 0
    for t, jeton in enumerate(chemin):
        if jeton != 0 and jeton != precedent:
            j += 1
        if jeton != 0:
            k = proprietaire[j]
            d = temps.setdefault(k, [t, t + 1, 0.0, 0])
            d[1] = t + 1
            d[2] += float(scores[t])
            d[3] += 1
        precedent = jeton
    # Une lettre doublée est séparée par un blanc dans le chemin : le compteur ci-dessus reste juste.

    ordre = sorted(temps)
    resultat_mots: dict[int, dict] = {}
    for rang, k in enumerate(ordre):
        t0, t1, somme, nb = temps[k]
        suivant = temps[ordre[rang + 1]][0] if rang + 1 < len(ordre) else n
        # Note tenue : on prolonge le mot tant que la voix continue, sans mordre sur le suivant.
        fin, limite = t1, min(suivant - 1, t1 + 6 * FPS, n)
        while fin < limite and actif[fin]:
            fin += 1
        resultat_mots[k] = {
            "word": mots[k][1],
            "start": round(t0 * par_trame, 2),
            "end": round(max(fin, t1) * par_trame, 2),
            "score": round(somme / max(nb, 1), 3),
        }

    # Mots non calés : placés juste après le mot précédent.
    for k, (_, m, _) in enumerate(mots):
        if k not in resultat_mots:
            avant = next((resultat_mots[q] for q in range(k - 1, -1, -1) if q in resultat_mots), None)
            t = avant["end"] if avant else 0.0
            resultat_mots[k] = {"word": m, "start": t, "end": t, "score": 0.0}

    sortie, douteuses = [], []
    for li, texte in enumerate(lignes):
        ws = [resultat_mots[k] for k in range(len(mots)) if mots[k][0] == li]
        if not ws:
            continue
        confiance = float(np.mean([w["score"] for w in ws]))
        ligne = {"start": ws[0]["start"], "end": ws[-1]["end"], "text": texte, "language": None, "words": ws,
                 "score": round(confiance, 3)}
        sortie.append(ligne)
        duree = ligne["end"] - ligne["start"]
        if confiance < 0.2 or duree < 0.12 * len(ws) or duree > 25:
            douteuses.append({"ligne": li + 1, "debut": ligne["start"], "texte": texte, "confiance": round(confiance, 2)})

    tous = [w["score"] for l in sortie for w in l["words"]]
    rapport = {
        "lignes": len(sortie),
        "mots": len(tous),
        "confiance_moyenne": round(float(np.mean(tous)), 3),
        "lignes_a_verifier": douteuses,
    }
    return sortie, rapport


def format_lyrics(synchro: list[dict]) -> list[dict]:
    """Même forme que les lyrics.json déjà présents dans le stockage : par ligne exactement
    start/end/text/language/words, par mot word/start/end/score, et le score vaut "N/A"."""
    return [
        {
            "start": l["start"],
            "end": l["end"],
            "text": l["text"],
            "language": None,
            "words": [{"word": w["word"], "start": w["start"], "end": w["end"], "score": "N/A"} for w in l["words"]],
        }
        for l in synchro
    ]


def transcrire(voix16: np.ndarray, langue: str | None = "mg", taille: str = "small") -> list[str]:
    """Sans texte fourni : transcription automatique. Inutilisable en malgache (testé) ; correct en français ou anglais."""
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise RuntimeError("Pas de paroles fournies : donnez --paroles, ou installez faster-whisper pour une transcription automatique.")
    modele = WhisperModel(taille, device="auto", compute_type="int8")
    segments, _ = modele.transcribe(voix16, language=langue, vad_filter=True, condition_on_previous_text=False)
    return [s.text.strip() for s in segments if s.text.strip()]


# ───────────────────── 4. accords, tonalité, tempo ─────────────────────

def _gabarits() -> np.ndarray:
    g = np.zeros((24, 12))
    for r in range(12):
        for decalage, poids in ((0, 1.0), (4, 0.9), (7, 0.9)):
            g[r, (r + decalage) % 12] = poids
        for decalage, poids in ((0, 1.0), (3, 0.9), (7, 0.9)):
            g[12 + r, (r + decalage) % 12] = poids
    return g / np.linalg.norm(g, axis=1, keepdims=True)


def accords(instrumental: np.ndarray, sr: int, grille: np.ndarray | None = None) -> tuple[list[dict], str, int]:
    """Renvoie (segments d'accords, tonalité « D Major », tempo en BPM).
    grille : temps forts déjà trouvés sur le morceau entier (trames), à réutiliser pour une piste seule dont la
    pulsation ne ressort pas ; la grille calculée ici est gardée dans `accords.grille`."""
    import librosa

    y = librosa.resample(instrumental.mean(0), orig_sr=sr, target_sr=22050)
    sr = 22050
    saut = 512
    harmonique = librosa.effects.harmonic(y, margin=3)
    accordage = librosa.estimate_tuning(y=harmonique, sr=sr)
    chroma = librosa.feature.chroma_cqt(y=harmonique, sr=sr, hop_length=saut, tuning=accordage, bins_per_octave=36, n_octaves=6)
    enveloppe = librosa.onset.onset_strength(y=y, sr=sr, hop_length=saut)
    tempo, temps_forts = librosa.beat.beat_track(onset_envelope=enveloppe, sr=sr, hop_length=saut)
    tempo = float(np.atleast_1d(tempo)[0])
    n = chroma.shape[1]
    if grille is not None and len(grille) >= 16:
        temps_forts = grille[grille < n]
    accords.grille = temps_forts
    if len(temps_forts) < 16:  # pas de pulsation nette : pas fixe d'une demi-seconde
        temps_forts = np.arange(0, n, int(0.5 * sr / saut))
    bornes = np.unique(np.concatenate([[0], temps_forts, [n]])).astype(int)
    bornes = bornes[np.concatenate([[True], np.diff(bornes) > 2])]
    if bornes[-1] != n:
        bornes = np.append(bornes, n)
    blocs = np.stack([np.median(chroma[:, a:b], axis=1) for a, b in zip(bornes[:-1], bornes[1:])], axis=1)
    force = np.array([np.sqrt(np.mean(y[a * saut:b * saut] ** 2) + 1e-12) for a, b in zip(bornes[:-1], bornes[1:])])
    silence = force < 0.03 * np.percentile(force, 95)

    norme = blocs / (np.linalg.norm(blocs, axis=0, keepdims=True) + 1e-9)
    ressemblance = _gabarits() @ norme  # (24, blocs)
    vraisemblance = np.vstack([ressemblance, np.where(silence, 1.0, 0.45)[None]])  # 25e état : pas d'accord
    proba = np.exp(12 * vraisemblance)
    proba /= proba.sum(0, keepdims=True)
    rester = 0.82
    transition = np.full((25, 25), (1 - rester) / 24)
    np.fill_diagonal(transition, rester)
    etats = librosa.sequence.viterbi(proba, transition)

    def nom(e: int) -> tuple[str, str]:
        if e == 24:
            return "N", "N"
        return (f"{NOTES[e % 12]}:{'maj' if e < 12 else 'min'}", NOTES[e % 12] + ("" if e < 12 else "m"))

    t = lambda trame: round(float(trame * saut / sr), 2)  # noqa: E731
    segments = []
    for i, e in enumerate(etats):
        if segments and segments[-1]["_e"] == e:
            segments[-1]["end"] = t(bornes[i + 1])
        else:
            mm, pop = nom(int(e))
            segments.append({"start": t(bornes[i]), "end": t(bornes[i + 1]), "chord_majmin": mm, "chord_simple_pop": pop, "_e": int(e)})
    for s in segments:
        del s["_e"]

    # Tonalité : profils de Krumhansl sur le chroma moyen.
    majeur = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    mineur = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    moyen = blocs[:, ~silence].mean(1) if (~silence).any() else blocs.mean(1)
    notes = [(np.corrcoef(np.roll(p, r), moyen)[0, 1], f"{NOTES[r]} {m}") for r in range(12) for p, m in ((majeur, "Major"), (mineur, "Minor"))]
    tonalite = max(notes)[1]
    while tempo >= 140:  # la pulsation détectée est souvent le double du tempo ressenti
        tempo /= 2
    while 0 < tempo < 70:
        tempo *= 2
    return segments, tonalite, int(round(tempo))


# ───────────────────── assemblage ─────────────────────

def mp3_vers_karaoke(
    mp3: str | Path,
    paroles: str | Path | None = None,
    sortie: str | Path | None = None,
    *,
    modele: str = "htdemucs",
    langue: str | None = "mg",
    device: str | None = None,
    accords_fournis: list[dict] | None = None,
    tons: bool = True,
    decompte: bool = True,
    notes: bool = True,
    archiver: bool = False,
    journal=print,
) -> dict:
    """
    Transforme une chanson en karaoké.

    mp3      : la chanson complète (mp3, m4a, wav, flac…).
    paroles  : fichier texte des paroles, une ligne chantée par ligne (fortement conseillé).
               Absent : `parole.txt` à côté du MP3, sinon transcription automatique.
    sortie   : dossier de résultat (par défaut : celui du MP3).
    accords_fournis : accords saisis à la main (liste de {start, end, chord_majmin}) ; ils remplacent
               la détection automatique. La tonalité et le tempo restent calculés.
    decompte : ajoute au début de l'instrumental un décompte de batteur (6 coups de baguettes sur deux mesures, calés sur la pulsation) ; paroles et
               accords sont reculés d'autant (decompte.py).
    notes    : enregistre les notes de chaque instrument présent (notes.py), pour le mode musicien du lecteur.
               Fabrique aussi les pistes du lecteur : un fichier par instrument, que l'appli mélange (voir _pistes).
    archiver : garde en plus la piste séparée de chaque instrument (FLAC, calée comme le reste), pour plus tard.
    tons     : fabrique aussi l'instrumental dans les 16 tons (−8 … +8), méthode « hybride » (tonalite.py), Opus 48 kbit/s.
    Renvoie un dictionnaire : chemins des fichiers, tonalité, tempo, rapport de qualité.
    """
    mp3 = Path(mp3)
    dossier = Path(sortie) if sortie else mp3.parent
    dossier.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    journal(f"[1/6] Séparation voix / musique ({modele})…")
    mix = lire_audio(mp3, SR_SEP, 2)
    duree = mix.shape[1] / SR_SEP
    pistes = separer_pistes(mix, modele, device)
    voix = pistes["vocals"]
    instrumental = sum(v for k, v in pistes.items() if k != "vocals")

    journal("[2/6] Paroles…")
    import librosa

    voix16 = librosa.resample(voix.mean(0), orig_sr=SR_SEP, target_sr=SR_ALI).astype(np.float32)
    if paroles is None:
        for nom in ("parole.txt", "Parole.txt", "paroles.txt", "lyrics.txt"):
            if (mp3.parent / nom).exists():
                paroles = mp3.parent / nom
                break
    if paroles is not None:
        lignes, source = lignes_paroles(Path(paroles).read_text(encoding="utf-8", errors="replace")), "texte fourni"
    else:
        lignes, source = transcrire(voix16, langue), "transcription automatique (à relire)"
    if not lignes:
        raise RuntimeError("Les paroles sont vides.")

    journal(f"[3/6] Calage de {len(lignes)} lignes sur la voix…")
    synchro, rapport = aligner(voix16, lignes, device)
    rapport["source_paroles"] = source

    journal("[4/6] Accords, tonalité, tempo…")
    segs, tonalite, bpm = accords(instrumental, SR_SEP)
    grille_morceau = getattr(accords, "grille", None)
    source_accords = "détection automatique"
    if accords_fournis:
        segs, source_accords = accords_fournis, "fournis"

    # Décompte de batteur : devant l'instrumental, donc tout le reste est reculé de sa durée.
    finition, d_decompte, infos_decompte = None, 0.0, {"actif": False}
    mp3_instru, mp3_voix = instrumental, voix
    if decompte:
        import decompte as dc

        clics, d_decompte, infos_decompte = dc.fabriquer(instrumental, mix, SR_SEP, float(bpm))
        finition = lambda audio: dc.appliquer(clics, d_decompte, audio, SR_SEP)  # noqa: E731
        mp3_instru = finition(instrumental)
        mp3_voix = dc.appliquer(clics, d_decompte, voix, SR_SEP, avec_clics=False)
        infos_decompte["actif"] = True
        synchro = dc.decaler_paroles(synchro, d_decompte)
        segs = dc.decaler_accords(segs, d_decompte)
        for l in rapport["lignes_a_verifier"]:
            l["debut"] = round(l["debut"] + d_decompte, 2)
        journal(f"   décompte : {d_decompte:.1f} s ajoutées devant (pulsation {'sûre' if infos_decompte['pulsation_sure'] else 'incertaine'})")
    ecrire_mp3(dossier / "instrument.mp3", mp3_instru, SR_SEP)
    ecrire_mp3(dossier / "vocal.mp3", mp3_voix, SR_SEP)

    ecrire_fichier(dossier / "lyrics.json", json.dumps(format_lyrics(synchro)).encode("utf-8"))  # JSON compact, comme les fichiers du stockage
    ecrire_fichier(dossier / "chord.json", json.dumps(segs, ensure_ascii=False).encode("utf-8"))
    fichiers_tons: dict[int, Path] = {}
    etat_tons = "désactivés"
    if tons:
        import tonalite as tl  # (pas « tonalite » : ce nom est déjà la tonalité du morceau, « D Major »)

        ok, raison = tl.disponible()
        if ok:
            journal("[5/6] Versions dans chaque ton (−8 … +8)…")
            try:
                fichiers_tons = tl.rendre_tons(pistes, dossier / "tons", journal=journal, finition=finition)
                etat_tons = f"{len(fichiers_tons)} tons"
            except Exception as e:  # le karaoké reste publiable sans : le lecteur retombe sur l'ancien décalage
                etat_tons = f"échec : {e}"
                journal(f"   !! versions par ton abandonnées : {e}")
        else:
            etat_tons = f"indisponibles : {raison}"
            journal(f"[5/6] Versions par ton ignorées : {raison}")

    instruments: dict = {}
    fichiers_lecteur: dict[str, Path] = {}
    fichiers_pistes: dict[str, Path] = {}
    if notes:
        import notes as nt

        journal("[6/6] Notes de chaque instrument…")
        try:
            sources = dict(pistes)
            try:  # guitare et piano séparés : modèle à 6 sources (plus long). En cas d'échec : 4 sources, sans ces deux-là.
                journal("   séparation guitare / clavier (modèle à 6 sources)…")
                six = separer_pistes(mix, "htdemucs_6s", device)
                sources.update({k: six[k] for k in ("guitar", "piano", "other")})
                del six
            except Exception as e:
                journal(f"   guitare et piano non séparés ({e}) : ils restent dans « autres »")
            transcription = nt.transcrire(sources, mix, journal)
            instruments = transcription.pop("_rapport")
            # Accords de chaque piste présente (guitare, clavier, basse, autres), sur la pulsation du morceau entier.
            for inst, donnees in transcription["instruments"].items():
                if inst in ("voice", "drums") or nt.SOURCE[inst] not in sources:
                    continue
                try:
                    segs_piste, _, _ = accords(sources[nt.SOURCE[inst]], SR_SEP, grille=grille_morceau)
                    donnees["chords"] = [[s["start"], s["end"], s["chord_majmin"]] for s in segs_piste if s["chord_majmin"] != "N"]
                    journal(f"   accords {inst} : {len(donnees['chords'])} segments")
                except Exception as e:
                    journal(f"   accords {inst} non calculés : {e}")
            try:
                fichiers_lecteur, fichiers_pistes = _pistes(sources, instrumental, transcription["instruments"], dossier, clics if decompte else None, d_decompte, archiver, journal)
            except Exception as e:  # facultatif : le karaoké et ses notes restent publiables
                journal(f"   !! pistes du lecteur abandonnées : {e}")
            del sources
            if d_decompte:
                nt.decaler(transcription, d_decompte)
            if transcription["instruments"]:
                ecrire_fichier(dossier / "notes.json", json.dumps(transcription, separators=(",", ":")).encode("utf-8"))
        except Exception as e:  # le karaoké reste publiable sans les notes
            instruments = {"erreur": str(e)}
            journal(f"   !! notes abandonnées : {e}")

    resultat = {
        "source": mp3.name,
        "duree_s": round(duree, 1),
        "key": tonalite,
        "bpm": str(bpm),
        "fichiers": {k: str(dossier / v) for k, v in
                     (("audio", "instrument.mp3"), ("voix", "vocal.mp3"), ("lyrics", "lyrics.json"), ("chord", "chord.json"))},
        "tons": {str(n): str(c) for n, c in fichiers_tons.items()},
        "etat_tons": etat_tons,
        "decompte": infos_decompte,
        "lecteur": {k: str(v) for k, v in fichiers_lecteur.items()},
        "pistes": {k: str(v) for k, v in fichiers_pistes.items()},
        "instruments": instruments,
        "notes": str(dossier / "notes.json") if (dossier / "notes.json").exists() else None,
        "paroles": rapport,
        "accords": len(segs),
        "source_accords": source_accords,
        "traitement_s": round(time.time() - t0),
    }
    (dossier / "karaoke.json").write_text(json.dumps(resultat, ensure_ascii=False, indent=1), encoding="utf-8")
    journal(f"Terminé en {resultat['traitement_s']} s : {tonalite}, {bpm} BPM, {rapport['mots']} mots, "
            f"confiance {rapport['confiance_moyenne']}, {len(rapport['lignes_a_verifier'])} ligne(s) à vérifier.")
    return resultat


def _chansons(racine: Path) -> list[Path]:
    """Dans un dossier : la chanson d'origine de chaque sous-dossier (pas les pistes déjà produites)."""
    trouves = []
    for d in sorted({p.parent for p in racine.rglob("*") if p.suffix.lower() in AUDIO_EXT}):
        sources = [p for p in sorted(d.iterdir()) if p.suffix.lower() in AUDIO_EXT and not DEJA_PRODUIT.match(p.stem)]
        if sources:
            trouves.append(max(sources, key=lambda p: p.stat().st_size))
    return trouves


def main() -> int:
    ap = argparse.ArgumentParser(description="Transforme un MP3 en karaoké Mkaraks (instrumental, paroles synchronisées, accords).")
    ap.add_argument("entree", help="fichier audio, ou dossier contenant un sous-dossier par chanson")
    ap.add_argument("--paroles", help="fichier texte des paroles (sinon parole.txt à côté du MP3)")
    ap.add_argument("--sortie", help="dossier de résultat (par défaut : à côté du MP3)")
    ap.add_argument("--modele", default="htdemucs", help="modèle Demucs (htdemucs, htdemucs_ft plus fin mais 4x plus lent)")
    ap.add_argument("--langue", default="mg", help="langue pour la transcription automatique, si aucune parole n'est fournie")
    ap.add_argument("--sans-decompte", action="store_true", help="n'ajoute pas le décompte de batteur au début")
    ap.add_argument("--archiver", action="store_true", help="garde aussi la piste séparée de chaque instrument (FLAC)")
    ap.add_argument("--sans-notes", action="store_true", help="n'enregistre pas les notes des instruments (mode musicien)")
    ap.add_argument("--sans-tons", action="store_true", help="ne fabrique pas les versions dans chaque ton (plus rapide)")
    ap.add_argument("--refaire", action="store_true", help="retraiter même si lyrics.json existe déjà")
    a = ap.parse_args()

    entree = Path(a.entree)
    if entree.is_file():
        mp3_vers_karaoke(entree, a.paroles, a.sortie, modele=a.modele, langue=a.langue, tons=not a.sans_tons, decompte=not a.sans_decompte, notes=not a.sans_notes, archiver=a.archiver)
        return 0
    echecs = 0
    for mp3 in _chansons(entree):
        dossier = Path(a.sortie) / mp3.parent.relative_to(entree) if a.sortie else mp3.parent
        if (dossier / "lyrics.json").exists() and not a.refaire:
            print(f"— déjà fait : {mp3.parent.name}")
            continue
        print(f"\n=== {mp3.parent.name} / {mp3.name}")
        try:
            mp3_vers_karaoke(mp3, None, dossier, modele=a.modele, langue=a.langue, tons=not a.sans_tons, decompte=not a.sans_decompte, notes=not a.sans_notes, archiver=a.archiver)
        except Exception as e:  # une chanson en échec n'arrête pas le lot
            echecs += 1
            print(f"!! échec : {e}")
    return 1 if echecs else 0


if __name__ == "__main__":
    sys.exit(main())
