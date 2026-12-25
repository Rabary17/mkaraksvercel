"""
Notes jouées par chaque instrument, pour le « mode musicien » du lecteur.

Le procédé dépend de l'instrument, et un instrument absent de la chanson n'est pas traité :

  voix      une seule note à la fois → suivi de hauteur (pYIN, do1–do5) puis découpage en notes
  basse     une seule note à la fois → suivi de hauteur (pYIN, 30–400 Hz)
  guitare   plusieurs notes à la fois → transcription polyphonique (Basic Pitch) ; sans Basic Pitch : ligne principale
  piano     idem
  autres    idem (claviers, cordes, cuivres… : tout ce qui n'est ni guitare ni piano)
  batterie  pas de hauteur → frappes classées grosse caisse / caisse claire / charleston selon la bande de fréquences

« Présent » : niveau de la piste à moins de 38 dB sous celui du morceau (32 dB pour guitare et piano, pistes où le
modèle de séparation laisse le plus de résidus) ET assez de notes trouvées.

Sortie (notes.json) : {"v": 1, "instruments": {"voice": {"mode": "mono", "notes": [[début s, durée s, note MIDI], …]},
"drums": {"mode": "drums", "hits": [[instant s, "k" | "s" | "h"], …]}, …}}. Les pistes à hauteur (guitare, clavier,
basse, autres) portent aussi "chords": [[début s, fin s, "C:maj"], …], les accords de cette piste (karaoke.py). Les notes sont celles du ton d'origine :
le lecteur ajoute lui-même le décalage de ton choisi.
"""
from __future__ import annotations

import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
ORDRE = ("voice", "guitar", "piano", "bass", "drums", "other")
SOURCE = {"voice": "vocals", "guitar": "guitar", "piano": "piano", "bass": "bass", "drums": "drums", "other": "other"}
SEUIL_DB = {"guitar": 32.0, "piano": 32.0}
# nombre minimal de notes par minute pour juger l'instrument vraiment présent
MIN_PAR_MIN = {"voice": 8, "bass": 8, "guitar": 10, "piano": 10, "other": 10, "drums": 20}


def _db(y: np.ndarray) -> float:
    return 20 * np.log10(max(float(np.sqrt(np.mean(np.square(y)))) if y.size else 0.0, 1e-9))


def _mono(y: np.ndarray, fmin: float, fmax: float, attaques: bool = False) -> list[list[float]]:
    """Piste à une note à la fois : contour de hauteur toutes les 20 ms puis notes [début, durée, MIDI].
    attaques : recoupe une note tenue à chaque nouvelle attaque (basse : la même note rejouée plusieurs fois)."""
    import librosa
    from scipy.ndimage import median_filter

    sr = 22050
    m = librosa.resample(y.mean(0), orig_sr=SR, target_sr=sr)
    hop = 441
    f0, voise, _ = librosa.pyin(m, fmin=fmin, fmax=fmax, sr=sr, frame_length=4096 if fmin < 60 else 2048, hop_length=hop)
    midi = librosa.hz_to_midi(f0)
    midi[~voise] = np.nan
    pas = hop / sr
    arrondi = np.where(np.isnan(midi), -1, np.round(midi))
    lisse = median_filter(arrondi, size=5, mode="nearest")
    notes, debut, hauteur = [], None, None
    for i, v in enumerate(list(lisse) + [-1]):
        if hauteur is None and v >= 0:
            debut, hauteur = i, v
        elif hauteur is not None and v != hauteur:
            if (i - debut) * pas >= 0.08:
                notes.append([round(debut * pas, 2), round((i - debut) * pas, 2), int(hauteur)])
            debut, hauteur = (i, v) if v >= 0 else (None, None)
    if attaques and notes:
        t_att = librosa.onset.onset_detect(y=m, sr=sr, hop_length=256, units="time", backtrack=False)
        recoupees = []
        for d, duree, h in notes:
            bords = [d] + [float(t) for t in t_att if d + 0.1 < t < d + duree - 0.1] + [d + duree]
            recoupees += [[round(a, 2), round(b - a, 2), h] for a, b in zip(bords[:-1], bords[1:])]
        notes = recoupees
    return notes


def basic_pitch_disponible() -> bool:
    import logging

    logging.getLogger().setLevel(logging.ERROR)  # Basic Pitch signale à l'import les moteurs facultatifs absents : sans intérêt ici
    try:
        import basic_pitch.inference  # noqa: F401

        return True
    except Exception:
        return False


def _poly(y: np.ndarray, fmin: float, fmax: float) -> list[list[float]]:
    """Piste à plusieurs notes à la fois (Basic Pitch). Les notes très faibles ou très brèves sont écartées."""
    import contextlib
    import io
    import logging

    logging.getLogger().setLevel(logging.ERROR)
    from basic_pitch.inference import predict

    with tempfile.TemporaryDirectory() as t:
        f = Path(t) / "piste.wav"
        sf.write(str(f), y.T, SR, subtype="PCM_16")
        with contextlib.redirect_stdout(io.StringIO()):
            _, _, ev = predict(str(f), minimum_frequency=fmin, maximum_frequency=fmax, minimum_note_length=90,
                               onset_threshold=0.55, frame_threshold=0.35)
    notes = [[round(float(d), 2), round(float(fin - d), 2), int(p)] for d, fin, p, a, *_ in ev if a >= 0.25]
    return sorted(notes)


def _batterie(y: np.ndarray) -> list[list]:
    """Frappes, une étiquette chacune : k = grosse caisse (< 150 Hz), s = caisse claire (150 Hz – 4 kHz),
    h = charleston / cymbales. Chaque attaque reçoit une étiquette selon la répartition de son énergie."""
    import librosa

    sr = 22050
    m = librosa.resample(y.mean(0), orig_sr=SR, target_sr=sr)
    hop = 256
    S = np.abs(librosa.stft(m, n_fft=1024, hop_length=hop)) ** 2
    f = librosa.fft_frequencies(sr=sr, n_fft=1024)
    attaques = librosa.onset.onset_detect(y=m, sr=sr, hop_length=hop, backtrack=False, delta=0.1, wait=4)
    def part(a: int, bas: float, haut: float) -> float:
        return float(S[(f >= bas) & (f < haut), a:a + 4].sum())  # ≈ 45 ms après l'attaque

    frappes = []
    for a in attaques:
        total = part(a, 30, 11025) + 1e-12
        if part(a, 30, 200) / total > 0.4:
            nom = "k"  # l'énergie est surtout dans le grave
        elif part(a, 150, 1000) / total > 0.15:
            nom = "s"  # corps de la caisse claire (ou tom)
        else:
            nom = "h"  # presque tout dans l'aigu : charleston, cymbale
        frappes.append([round(float(a * hop / sr), 2), nom])
    return frappes


def transcrire(pistes: dict[str, np.ndarray], mix: np.ndarray, journal=print) -> dict:
    """pistes : sources séparées (vocals, bass, drums, other, et si possible guitar, piano), formes (2, n)."""
    niveau_mix = _db(mix)
    poly_ok = basic_pitch_disponible()
    sortie, rapport = {}, {}
    for inst in ORDRE:
        y = pistes.get(SOURCE[inst])
        if y is None:
            continue
        niveau = _db(y)
        if niveau < niveau_mix - SEUIL_DB.get(inst, 38.0):
            rapport[inst] = "absent"
            continue
        try:
            if inst == "drums":
                donnees = {"mode": "drums", "hits": _batterie(y)}
                n = len(donnees["hits"])
            elif inst == "voice":
                donnees = {"mode": "mono", "notes": _mono(y, 65.0, 1050.0)}
                n = len(donnees["notes"])
            elif inst == "bass":
                donnees = {"mode": "mono", "notes": _mono(y, 30.0, 400.0, attaques=True)}
                n = len(donnees["notes"])
            elif poly_ok:
                bornes = {"guitar": (75.0, 1400.0), "piano": (30.0, 4200.0), "other": (50.0, 2500.0)}[inst]
                donnees = {"mode": "poly", "notes": _poly(y, *bornes)}
                n = len(donnees["notes"])
            else:  # sans Basic Pitch : seulement la ligne principale
                donnees = {"mode": "mono", "notes": _mono(y, 65.0, 1400.0)}
                n = len(donnees["notes"])
        except Exception as e:  # un instrument en échec n'empêche pas les autres
            rapport[inst] = f"échec : {e}"
            continue
        if n < max(4, MIN_PAR_MIN[inst] * mix.shape[1] / SR / 60):
            rapport[inst] = f"absent ({n} notes seulement)"
            continue
        sortie[inst] = donnees
        rapport[inst] = f"{n} {'frappes' if inst == 'drums' else 'notes'} ({donnees['mode']})"
        journal(f"   {inst} : {rapport[inst]}")
    return {"v": 1, "instruments": sortie, "_rapport": rapport}


def decaler(notes: dict, d: float) -> dict:
    """Recule toutes les notes de d secondes (décompte collé devant la musique)."""
    for inst in notes["instruments"].values():
        for cle in ("notes", "hits"):
            for n in inst.get(cle, []):
                n[0] = round(n[0] + d, 2)
        for c in inst.get("chords", []):  # [début, fin, accord]
            c[0], c[1] = round(c[0] + d, 2), round(c[1] + d, 2)
    return notes
