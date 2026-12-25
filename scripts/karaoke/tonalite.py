"""
Versions du karaoké dans chaque ton (−8 … +8 demi-tons), fabriquées à l'avance.

Pourquoi : décaler le ton en direct dans le navigateur (SoundTouch) abîme le son dès que l'écart dépasse deux ou
trois demi-tons (batterie qui flotte, basse qui devient grave ou aiguë, guitare saturée qui « mâche »). La méthode
« hybride » a gagné les essais à l'aveugle (4,6/5 contre 2,0/5 pour l'ancienne ; voir CHANTIERS.md) :

  • la batterie n'est JAMAIS décalée (elle n'a pas de hauteur) ;
  • la basse est décalée de la valeur qui ramène sa note fondamentale dans la plage 41–165 Hz (à l'octave près), en
    préférant le plus petit déplacement ;
  • les autres instruments sont décalés de n demi-tons avec Rubber Band (réglages « mélange ») ;
  • la somme est remise au niveau sonore de l'instrumental d'origine, sans écrêtage.

Chaque version est encodée en Opus 48 kbit/s : le site la chiffre telle quelle (il ne ré-encode pas un fichier déjà
en Opus) et le lecteur la joue sans aucun traitement en direct.

Rubber Band est sous licence GPL : il n'est utilisé que sur le serveur de fabrication (GitHub Actions) ; rien de
Rubber Band n'est livré dans le navigateur.
"""
from __future__ import annotations

import functools
import subprocess
import shutil
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
TONS = tuple(n for n in range(-8, 9) if n != 0)
DEBIT_OPUS = "48k"

PROFILS = {
    "melange": "transients=mixed:detector=compound:phase=laminar:window=standard:pitchq=quality",
    "basse": "transients=smooth:detector=soft:phase=laminar:window=long:pitchq=quality",
}


def cle_ton(n: int) -> str:
    """Nom de fichier et de fiche d'un ton : tm3 (−3), tp2 (+2)."""
    return f"tm{-n}" if n < 0 else f"tp{n}"


@functools.lru_cache(maxsize=None)
def _ffmpeg(filtre: str | None = None) -> str:
    """Un ffmpeg qui contient (si demandé) le filtre voulu."""
    candidats = [shutil.which("ffmpeg")]
    try:
        import imageio_ffmpeg

        candidats.append(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:
        pass
    for c in filter(None, candidats):
        if filtre is None:
            return c
        r = subprocess.run([c, "-hide_banner", "-filters"], capture_output=True, text=True)
        if filtre in r.stdout:
            return c
    raise RuntimeError(f"Aucun ffmpeg avec le filtre « {filtre} » (sous Ubuntu : apt-get install ffmpeg).")


def disponible() -> tuple[bool, str]:
    """Les versions par ton sont-elles réalisables sur cette machine ? (ok, raison si non)"""
    try:
        _ffmpeg("rubberband")
    except RuntimeError as e:
        return False, str(e)
    r = subprocess.run([_ffmpeg(), "-hide_banner", "-encoders"], capture_output=True, text=True)
    if "libopus" not in r.stdout:
        return False, "ffmpeg sans encodeur Opus (libopus)."
    return True, ""


def _run(cmd: list[str], entree: bytes | None = None) -> subprocess.CompletedProcess:
    r = subprocess.run(cmd, input=entree, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"{Path(cmd[0]).name} a échoué : {r.stderr.decode(errors='ignore')[-600:]}")
    return r


def decaler(y: np.ndarray, demi_tons: int, profil: str = "melange") -> np.ndarray:
    """y : (2, n) float32. Décale la hauteur (durée inchangée) avec Rubber Band."""
    if demi_tons == 0:
        return y
    n = y.shape[1]
    # Tout passe par les tuyaux d'entrée et de sortie de ffmpeg : aucun fichier temporaire partagé avec lui.
    r = _run([_ffmpeg("rubberband"), "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-",
              "-af", f"rubberband=pitch={2 ** (demi_tons / 12):.6f}:{PROFILS[profil]}", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
             np.ascontiguousarray(y.T, dtype=np.float32).tobytes())
    z = np.frombuffer(r.stdout, dtype=np.float32).reshape(-1, 2).T
    return np.pad(z, ((0, 0), (0, max(0, n - z.shape[1]))))[:, :n]


def hauteur_mediane(basse: np.ndarray) -> float | None:
    """Fréquence fondamentale médiane (Hz) de la basse ; None si elle est absente ou illisible."""
    import librosa

    m = librosa.resample(basse.mean(0), orig_sr=SR, target_sr=11025)
    if float(np.sqrt(np.mean(m ** 2))) < 1e-4:  # basse absente (≈ −80 dB)
        return None
    f0, voise, _ = librosa.pyin(m, fmin=30, fmax=400, sr=11025, frame_length=2048)
    f = f0[voise & ~np.isnan(f0)]
    return float(np.median(f)) if len(f) > 20 else None


def decalage_basse(f0: float | None, n: int, bas: float = 41.0, haut: float = 165.0) -> int:
    """Décalage réel de la basse : suit la tonalité (n demi-tons, à l'octave près), reste dans la plage où une
    basse s'entend, et préfère le plus petit déplacement."""
    if f0 is None:
        return n
    candidats = []
    for k in (-2, -1, 0, 1, 2):
        d = n + 12 * k
        f = f0 * 2 ** (d / 12)
        distance = 0 if bas <= f <= haut else min(abs(np.log2(f / bas)), abs(np.log2(f / haut)))
        candidats.append((distance, abs(d), d))
    return min(candidats)[2]


def _rms(y: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(y)))) if y.size else 0.0


def _somme(pistes: list[np.ndarray], reference: np.ndarray) -> np.ndarray:
    n = min(p.shape[1] for p in pistes)
    s = sum(p[:, :n] for p in pistes)
    r, c = _rms(reference[:, :n]), _rms(s)
    if c > 0 and r > 0:
        s = s * (r / c)  # même niveau moyen que l'instrumental d'origine
    crete = float(np.max(np.abs(s))) if s.size else 0.0
    return s / crete * 0.98 if crete > 0.98 else s


def encoder_opus(audio: np.ndarray, chemin: Path, debit: str = DEBIT_OPUS) -> None:
    """audio : (2, n) float32 à 44,1 kHz → ogg/opus."""
    pcm = np.clip(audio, -1.0, 1.0).astype(np.float32).T.tobytes()
    r = _run([_ffmpeg(), "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-", "-vn", "-map_metadata", "-1",
              "-c:a", "libopus", "-b:a", debit, "-vbr", "on", "-application", "audio", "-ac", "2", "-f", "ogg", "-"], pcm)
    if not r.stdout:
        raise RuntimeError(f"Encodage Opus vide pour {chemin.name}.")
    chemin.parent.mkdir(parents=True, exist_ok=True)  # Python écrit lui-même (voir ecrire_mp3 dans karaoke.py)
    chemin.write_bytes(r.stdout)


def rendre_ton(pistes: dict[str, np.ndarray], n: int, f0: float | None) -> np.ndarray:
    """L'instrumental (batterie + basse + autres, sans la voix) dans le ton n."""
    instrumental = sum(v for k, v in pistes.items() if k != "vocals")
    morceaux = []
    for nom, y in pistes.items():
        if nom == "vocals":
            continue
        if nom == "drums":
            morceaux.append(y)
        elif nom == "bass":
            morceaux.append(decaler(y, decalage_basse(f0, n), "basse"))
        else:
            morceaux.append(decaler(y, n, "melange"))
    return _somme(morceaux, instrumental)


def rendre_tons(pistes: dict[str, np.ndarray], dossier: Path, *, tons=TONS, journal=print, ouvriers: int = 2,
                finition=None) -> dict[int, Path]:
    """Fabrique et écrit `dossier/instrument-<ton>.ogg` pour chaque ton. pistes : drums, bass, other, (vocals).
    finition : fonction appliquée à chaque version avant l'encodage (le décompte, le même pour tous les tons)."""
    dossier.mkdir(parents=True, exist_ok=True)
    f0 = hauteur_mediane(pistes["bass"]) if "bass" in pistes else None
    journal(f"   basse : {f'{f0:.0f} Hz' if f0 else 'non mesurable'}")
    sortie: dict[int, Path] = {}

    def un(n: int) -> tuple[int, Path]:
        chemin = dossier / f"instrument-{cle_ton(n)}.ogg"
        audio = rendre_ton(pistes, n, f0)
        encoder_opus(finition(audio) if finition else audio, chemin)
        return n, chemin

    with ThreadPoolExecutor(max_workers=ouvriers) as pool:
        for i, (n, chemin) in enumerate(pool.map(un, tons), 1):
            sortie[n] = chemin
            journal(f"   ton {n:+d} prêt ({i}/{len(tons)})")
    return sortie
