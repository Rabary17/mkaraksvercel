"""
Décompte de batteur : quatre claquements de baguettes (« 1, 2, 3, 4 ») posés AVANT le début de la musique,
exactement sur la pulsation de la chanson, pour que le chanteur sache quand partir.

Le décompte est ajouté à l'instrumental (toutes ses versions par ton). Il décale donc tout le reste d'autant :
les paroles et les accords sont reculés de la durée du décompte (voir `decaler_paroles` et `decaler_accords`).

Calage : on cherche, sur les 20 premières secondes de musique, le tempo (autour de celui déjà détecté) et la phase
qui font tomber le plus d'attaques sur la grille ; on prolonge cette grille vers l'arrière, jusqu'avant l'instant 0.
Si la pulsation n'est pas nette (rubato, intro sans rythme), on le dit dans le rapport et le décompte part de l'instant 0.
"""
from __future__ import annotations

import numpy as np

SR = 44100
NB_CLICS = 4


def pulsation(instrumental: np.ndarray, sr: int, bpm: float) -> dict:
    """Grille de pulsation : {periode_s, phase_s, nettete}. phase_s ∈ [0, période[ : instant du premier temps ≥ 0."""
    import librosa

    y = librosa.resample(instrumental.mean(0), orig_sr=sr, target_sr=22050)
    saut = 256
    env = librosa.onset.onset_strength(y=y, sr=22050, hop_length=saut)
    fps = 22050 / saut
    if env.size < 50 or float(np.max(env)) <= 0:
        return {"periode_s": 60.0 / bpm, "phase_s": 0.0, "nettete": 0.0}
    env = np.convolve(env, np.ones(3) / 3, mode="same")
    seuil = 0.2 * np.percentile(env, 95)
    debut = int(np.argmax(env > seuil))  # début réel de la musique
    fin = min(env.size, debut + int(20 * fps))
    fen = env[debut:fin]
    t_fen = (np.arange(fen.size) + debut) / fps

    meilleur = (-1.0, 60.0 / bpm, 0.0)
    for facteur in np.arange(0.97, 1.0301, 0.002):  # le tempo entier détecté peut être faux de ±1 %
        T = 60.0 / (bpm * facteur)
        for phi in np.arange(0, T, 0.01):
            dents = np.arange(phi + np.ceil((t_fen[0] - phi) / T) * T, t_fen[-1], T)
            if dents.size < 8:
                continue
            idx = np.clip(((dents - t_fen[0]) * fps).round().astype(int), 0, fen.size - 1)
            score = float(np.mean(fen[idx]))
            if score > meilleur[0]:
                meilleur = (score, T, phi)
    score, T, phi = meilleur
    nettete = score / (float(np.mean(fen)) + 1e-9)  # 1 = aucune grille ne ressort
    phase = (phi - 0.02) % T  # l'enveloppe d'attaques est en retard d'environ 20 ms sur l'attaque réelle (mesuré)
    return {"periode_s": float(T), "phase_s": float(phase), "nettete": float(nettete)}


def _claquement(accent: bool, sr: int = SR) -> np.ndarray:
    """Petit claquement de baguettes (bois) : onde courte et bruit bref, plus aigu sur le « 1 »."""
    n = int(0.09 * sr)
    t = np.arange(n) / sr
    f = 1900.0 if accent else 1350.0
    rng = np.random.default_rng(7)
    bois = np.sin(2 * np.pi * f * t) * np.exp(-t * 60) + 0.5 * np.sin(2 * np.pi * f * 2.3 * t) * np.exp(-t * 90)
    souffle = rng.standard_normal(n) * np.exp(-t * 220) * 0.6
    c = bois + souffle
    return (c / np.max(np.abs(c)) * (1.0 if accent else 0.8)).astype(np.float32)


def fabriquer(instrumental: np.ndarray, sr: int, bpm: float, nb: int = NB_CLICS) -> tuple[np.ndarray, float, dict]:
    """Renvoie (début à coller devant la musique (2, m), durée D en secondes, rapport)."""
    p = pulsation(instrumental, sr, bpm)
    T, phi = p["periode_s"], p["phase_s"]
    sur = p["nettete"] >= 1.25
    if not sur:
        phi = 0.0  # pulsation incertaine : les claquements précèdent simplement l'instant 0
    # claquements aux temps phi − nb·T … phi − T (le dernier précède d'un temps le premier temps de la musique)
    duree = nb * T - phi + 0.05  # petite marge de silence avant le premier claquement
    m = int(round(duree * sr))
    duree = m / sr
    sortie = np.zeros((2, m), dtype=np.float32)
    rms = float(np.sqrt(np.mean(instrumental ** 2))) or 0.05
    niveau = float(np.clip(3.0 * rms, 0.15, 0.7))
    for k in range(nb):
        instant = duree + phi - (nb - k) * T  # temps absolu dans le début collé (la musique commence à `duree`)
        i = int(round(instant * sr))
        c = _claquement(k == 0) * niveau
        sortie[:, i:i + c.size] += c[: m - i]
    rapport = {"duree_s": round(duree, 3), "periode_s": round(T, 4), "phase_s": round(phi, 3),
               "bpm_mesure": round(60.0 / T, 1), "nettete": round(p["nettete"], 2), "pulsation_sure": bool(sur)}
    return sortie, duree, rapport


def coller(preroll: np.ndarray, audio: np.ndarray) -> np.ndarray:
    return np.concatenate([preroll, audio], axis=1)


def decaler_paroles(synchro: list[dict], d: float) -> list[dict]:
    for l in synchro:
        l["start"], l["end"] = round(l["start"] + d, 2), round(l["end"] + d, 2)
        for w in l["words"]:
            w["start"], w["end"] = round(w["start"] + d, 2), round(w["end"] + d, 2)
    return synchro


def decaler_accords(segments: list[dict], d: float) -> list[dict]:
    sortie = [{"start": 0.0, "end": round(d, 2), "chord_majmin": "N", "chord_simple_pop": "N"}]
    for s in segments:
        sortie.append({**s, "start": round(s["start"] + d, 2), "end": round(s["end"] + d, 2)})
    return sortie
