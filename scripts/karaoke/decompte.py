"""
Décompte de batteur, aux baguettes, juste AVANT le début de la musique et exactement sur la pulsation de la chanson,
pour que le chanteur sache quand partir. C'est le décompte habituel sur deux mesures à quatre temps, six coups :

    mesure 1 :  coup . coup .        (un temps sur deux : « un … deux … »)
    mesure 2 :  coup coup coup coup  (chaque temps : « un, deux, trois, quatre »)   puis la musique démarre

Le son est celui de deux baguettes frappées l'une contre l'autre (fabriqué ici, voir `_claquement`). Il n'est jamais
transposé : il est ajouté APRÈS la fabrication de chaque ton, et la piste « clic » du lecteur n'est jamais décalée.

Calage : sur les 20 premières secondes de musique, on cherche le tempo (±5 % autour de celui déjà détecté) et la
phase qui font tomber le plus d'attaques sur la grille ; on prolonge cette grille vers l'arrière. Le dernier
claquement tombe un temps avant le premier temps de la grille situé au début de la musique.

Le « début de la musique » est le premier son du morceau COMPLET (voix comprise : une chanson qui démarre a cappella
doit aussi avoir son décompte avant la voix). Si le fichier commence par un silence, les claquements sont posés DANS
ce silence ; on n'ajoute devant que la durée qui manque. Tout le reste (paroles, accords, notes) est reculé de cette
durée ajoutée (`decaler_paroles`, `decaler_accords`).

Si la pulsation n'est pas nette (tempo libre, intro sans rythme), le rapport le dit et les coups, au tempo
détecté, s'arrêtent un temps avant le premier son.
"""
from __future__ import annotations

import numpy as np

SR = 44100
# Coups du décompte, en temps AVANT le premier temps de la musique : mesure 1 (temps 1 et 3), mesure 2 (temps 1 à 4).
MOTIF = (8, 6, 4, 3, 2, 1)
SEUIL_NETTETE = 2.5  # mesuré : ≈ 1,5 pour du bruit sans rythme, 7 et plus pour une batterie marquée


def _enveloppe(y: np.ndarray, sr: int):
    import librosa

    m = librosa.resample(y.mean(0), orig_sr=sr, target_sr=22050)
    saut = 256
    env = librosa.onset.onset_strength(y=m, sr=22050, hop_length=saut)
    return np.convolve(env, np.ones(3) / 3, mode="same"), 22050 / saut


def debut_musique(mix: np.ndarray, sr: int) -> float:
    """Instant (s) du premier son du morceau : niveau à moins de 35 dB sous le niveau fort du morceau."""
    m = np.abs(mix).max(0)
    pas = int(0.02 * sr)
    n = len(m) // pas
    if n < 5:
        return 0.0
    niveaux = m[: n * pas].reshape(n, pas).max(1)
    seuil = np.percentile(niveaux, 95) * 10 ** (-35 / 20)
    return float(np.argmax(niveaux > seuil) * pas / sr)


def pulsation(instrumental: np.ndarray, sr: int, bpm: float) -> dict:
    """Grille de pulsation : {periode_s, phase_s, nettete}. Les temps tombent à phase_s + k·periode_s."""
    env, fps = _enveloppe(instrumental, sr)
    if env.size < 50 or float(np.max(env)) <= 0:
        return {"periode_s": 60.0 / bpm, "phase_s": 0.0, "nettete": 0.0}
    seuil = 0.2 * np.percentile(env, 95)
    debut = int(np.argmax(env > seuil))  # début de la musique jouée
    fen = env[debut:min(env.size, debut + int(20 * fps))]
    t_fen = (np.arange(fen.size) + debut) / fps

    meilleur = (-1.0, 60.0 / bpm, 0.0)
    tous = []
    for facteur in np.arange(0.95, 1.0501, 0.002):  # le tempo entier détecté peut être faux de quelques %
        T = 60.0 / (bpm * facteur)
        for phi in np.arange(0, T, 0.01):
            dents = np.arange(phi + np.ceil((t_fen[0] - phi) / T) * T, t_fen[-1], T)
            if dents.size < 8:
                continue
            idx = np.clip(((dents - t_fen[0]) * fps).round().astype(int), 0, fen.size - 1)
            score = float(np.mean(fen[idx]))
            tous.append(score)
            if score > meilleur[0]:
                meilleur = (score, T, phi)
    score, T, phi = meilleur
    # netteté : la meilleure grille comparée à une grille quelconque (1 = aucune ne ressort ; du bruit donne ≈ 1,5)
    nettete = score / (float(np.median(tous)) + 1e-9) if tous else 0.0
    phase = (phi - 0.02) % T  # l'enveloppe d'attaques est en retard d'environ 20 ms sur l'attaque réelle (mesuré)
    return {"periode_s": float(T), "phase_s": float(phase), "nettete": float(nettete)}


def _claquement(accent: bool, sr: int = SR) -> np.ndarray:
    """Deux baguettes de batterie frappées l'une contre l'autre : un « clac » sec de bois, très bref.
    Une baguette vibre comme une barre : ses partiels ne sont pas harmoniques (≈ 1 ; 2,76 ; 5,4 fois la note de base)
    et s'éteignent en quelques centièmes de seconde, les aigus d'abord. Les deux baguettes n'ont jamais tout à fait la
    même note : c'est ce léger écart qui donne l'épaisseur du son. S'y ajoute le choc lui-même, un souffle de 3 ms.
    accent : premier coup de chaque mesure, un peu plus fort (même son : une baguette ne change pas de note)."""
    n = int(0.085 * sr)
    t = np.arange(n) / sr
    c = np.zeros(n)
    for base, poids in ((1750.0, 1.0), (1880.0, 0.7)):  # les deux baguettes
        for rapport, ampli, extinction in ((1.0, 1.0, 0.018), (2.76, 0.55, 0.010), (5.40, 0.25, 0.006)):
            c += poids * ampli * np.sin(2 * np.pi * base * rapport * t) * np.exp(-t / extinction)
    rng = np.random.default_rng(7)
    choc = np.diff(rng.standard_normal(n + 1)) * np.exp(-t / 0.003)  # souffle aigu du choc (bruit dérivé = surtout de l'aigu)
    c += 0.5 * choc / (np.max(np.abs(choc)) + 1e-9)
    c[: int(0.0005 * sr)] *= np.linspace(0, 1, int(0.0005 * sr))  # pas de saut au tout premier échantillon
    return (c / np.max(np.abs(c)) * (1.0 if accent else 0.85)).astype(np.float32)


def fabriquer(instrumental: np.ndarray, mix: np.ndarray, sr: int, bpm: float, motif: tuple = MOTIF) -> tuple[np.ndarray, float, dict]:
    """Renvoie (piste des coups (2, m), durée D à ajouter devant la musique en secondes, rapport).
    La piste des coups commence D secondes avant le début du fichier d'origine : voir `appliquer`."""
    p = pulsation(instrumental, sr, bpm)
    T, phi = p["periode_s"], p["phase_s"]
    sur = p["nettete"] >= SEUIL_NETTETE
    t0 = debut_musique(mix, sr)  # premier son (voix comprise)
    if sur:
        # premier temps de la grille au début de la musique (un son qui démarre jusqu'à 60 ms avant compte pour ce temps)
        premier = phi + np.ceil((t0 - 0.06 - phi) / T) * T
        if premier - t0 > 0.6 * T:  # la musique démarre nettement avant ce temps (levée) : on vise le temps d'avant
            premier -= T
    else:
        premier = t0  # pas de grille fiable : le dernier coup précède le premier son d'un temps
    premier = float(premier)
    premier_clic = premier - max(motif) * T
    duree = max(0.0, 0.05 - premier_clic)  # ce qui manque devant le fichier (0 si le silence du début suffit)
    ajout = int(round(duree * sr))
    duree = ajout / sr
    rms = float(np.sqrt(np.mean(instrumental ** 2))) or 0.05
    niveau = float(np.clip(3.0 * rms, 0.15, 0.7))
    fin = int(round((duree + premier - min(motif) * T) * sr)) + int(0.1 * sr)
    piste = np.zeros((2, max(fin, 1)), dtype=np.float32)
    instants = []
    for temps in sorted(motif, reverse=True):
        instant = duree + premier - temps * T
        i = max(0, int(round(instant * sr)))
        c = _claquement(temps % 4 == 0) * niveau  # 8 et 4 temps avant : premier temps de chaque mesure
        c = c[: piste.shape[1] - i]
        piste[:, i:i + c.size] += c
        instants.append(round(instant, 3))
    rapport = {"duree_s": round(duree, 3), "periode_s": round(T, 4), "bpm_mesure": round(60.0 / T, 1),
               "nettete": round(p["nettete"], 2), "pulsation_sure": bool(sur), "debut_musique_s": round(duree + t0, 2),
               "premier_temps_s": round(duree + premier, 2), "claquements_s": instants, "motif": "2 + 4"}
    return piste, duree, rapport


def appliquer(clics: np.ndarray, duree: float, audio: np.ndarray, sr: int = SR, avec_clics: bool = True) -> np.ndarray:
    """Ajoute `duree` secondes de silence devant `audio` et y mêle les claquements (qui peuvent déborder sur le début)."""
    ajout = int(round(duree * sr))
    sortie = np.concatenate([np.zeros((audio.shape[0], ajout), dtype=audio.dtype), audio], axis=1)
    if avec_clics:
        n = min(clics.shape[1], sortie.shape[1])
        sortie[:, :n] = sortie[:, :n] + clics[: sortie.shape[0], :n]
    return sortie


def decaler_paroles(synchro: list[dict], d: float) -> list[dict]:
    for l in synchro:
        l["start"], l["end"] = round(l["start"] + d, 2), round(l["end"] + d, 2)
        for w in l["words"]:
            w["start"], w["end"] = round(w["start"] + d, 2), round(w["end"] + d, 2)
    return synchro


def decaler_accords(segments: list[dict], d: float) -> list[dict]:
    if d <= 0:
        return segments
    sortie = [{"start": 0.0, "end": round(d, 2), "chord_majmin": "N", "chord_simple_pop": "N"}]
    for s in segments:
        sortie.append({**s, "start": round(s["start"] + d, 2), "end": round(s["end"] + d, 2)})
    return sortie
