#!/usr/bin/env python3
"""Fabrique un petit morceau SYNTHÉTIQUE avec ses vraies pistes, pour vérifier que le banc d'essai fonctionne
(aucun droit en jeu). Ne sert pas à juger la qualité : pour cela, utiliser de vraies chansons.
    python make_synth.py DOSSIER_SORTIE [secondes]"""
import sys
from pathlib import Path
import numpy as np, soundfile as sf

sr = 44100
sortie = Path(sys.argv[1]); sortie.mkdir(parents=True, exist_ok=True)
dur = float(sys.argv[2]) if len(sys.argv) > 2 else 24.0
n = int(sr * dur); t = np.arange(n) / sr
rng = np.random.default_rng(1)
bpm = 100; temps = 60 / bpm

# batterie : grosse caisse, caisse claire (bruit), charleston
drums = np.zeros(n)
def coup(debut, longueur, f):
    i = int(debut * sr); m = min(int(longueur * sr), n - i)
    if m <= 0: return
    tt = np.arange(m) / sr
    drums[i:i + m] += f(tt)
for b in np.arange(0, dur, temps):
    k = int(round(b / temps)) % 4
    if k in (0, 2): coup(b, 0.25, lambda x: np.sin(2 * np.pi * (110 * np.exp(-x * 18) + 45) * x) * np.exp(-x * 14) * 0.9)
    if k in (1, 3): coup(b, 0.2, lambda x: rng.standard_normal(len(x)) * np.exp(-x * 25) * 0.5)
    coup(b + temps / 2, 0.05, lambda x: rng.standard_normal(len(x)) * np.exp(-x * 90) * 0.15)

# progression Do – La mineur – Fa – Sol (une mesure chacun)
racines = [48, 45, 41, 43]; accords = [[0, 4, 7], [0, 3, 7], [0, 4, 7], [0, 4, 7]]
mesure = temps * 4
bass = np.zeros(n); other = np.zeros(n)
for i in range(int(dur / mesure) + 1):
    c = i % 4; d = i * mesure
    for b in range(4):
        s, e = int((d + b * temps) * sr), int((d + (b + 1) * temps) * sr)
        s, e = min(s, n), min(e, n)
        if e <= s: continue
        tt = t[s:e] - t[s]
        f = 440 * 2 ** ((racines[c] - 12 - 69) / 12)
        bass[s:e] += 0.5 * np.sin(2 * np.pi * f * tt) * np.minimum(1, (1 - tt / temps) * 3)
    s, e = min(int(d * sr), n), min(int((d + mesure) * sr), n)
    if e <= s: continue
    tt = t[s:e] - t[s]
    for iv in accords[c]:
        f = 440 * 2 ** ((racines[c] + 12 + iv - 69) / 12)
        other[s:e] += 0.12 * (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(4 * np.pi * f * tt)) * np.minimum(1, tt * 20) * np.minimum(1, (mesure - tt) * 20)

# voix : mélodie avec vibrato
mel = [72, 74, 76, 72, 71, 72, 69, 67] * 8
vocals = np.zeros(n); ph = 0.0
for i, p in enumerate(mel):
    s, e = int(i * temps * 2 * sr), int((i + 1) * temps * 2 * sr)
    if s >= n: break
    e = min(e, n); tt = np.arange(e - s) / sr
    f = 440 * 2 ** ((p - 69) / 12) * (1 + 0.004 * np.sin(2 * np.pi * 5.5 * tt))
    ph_arr = 2 * np.pi * np.cumsum(f) / sr
    vocals[s:e] = 0.25 * (np.sin(ph_arr) + 0.3 * np.sin(2 * ph_arr)) * np.minimum(1, tt * 30) * np.minimum(1, (e - s) / sr - tt) ** 0 * 1
for nom, y in (("drums", drums), ("bass", bass), ("other", other), ("vocals", vocals)):
    sf.write(str(sortie / f"{nom}.wav"), np.stack([y, y], 1).astype(np.float32), sr, subtype="PCM_24")
mix = drums + bass + other + vocals
mix = mix / max(1e-9, np.abs(mix).max()) * 0.9
sf.write(str(sortie / "mix.wav"), np.stack([mix, mix], 1).astype(np.float32), sr, subtype="PCM_24")
print("écrit dans", sortie)
