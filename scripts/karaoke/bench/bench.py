#!/usr/bin/env python3
"""Banc d'essai « phase 0 » : qualité du ton, pistes séparées, notes, compression.

Étapes (chacune peut être lancée seule) :

  separer  MIX.wav            pistes avec plusieurs modèles + présence + voix lead / chœurs
  ton      --pistes DOSSIER   le même morceau décalé de plusieurs demi-tons, 3 méthodes, test à l'aveugle
  notes    --pistes DOSSIER   contour et notes de la voix, de la basse, des autres + visionneuse piano-roll
  codec    --pistes DOSSIER   MP3 / AAC / Opus : poids et distorsion ; poids total des pistes
  tout     MIX.wav            enchaîne séparer → ton → notes → codec avec le modèle choisi

Un dossier de pistes contient drums.wav, bass.wav, other.wav, vocals.wav (et éventuellement
guitar.wav, piano.wav, lead.wav, choeurs.wav). Voir README.md.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
ICI = Path(__file__).resolve().parent
RACINE_SITE = ICI.parents[2]


# ───────────────────────────── outils ─────────────────────────────
def _ffmpeg_avec(filtre: str | None = None) -> str:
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
    raise SystemExit(
        f"Aucun ffmpeg avec le filtre « {filtre} ». Sous Windows, installer la version « full » "
        "(gyan.dev / winget install Gyan.FFmpeg) puis rouvrir le terminal."
    )


def _run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(map(str, cmd[:3]))}… a échoué :\n{r.stderr[-800:]}")
    return r


def lire(chemin: Path, sr: int = SR) -> np.ndarray:
    """(échantillons, 2) float32 à sr Hz."""
    y, s = sf.read(str(chemin), dtype="float32", always_2d=True)
    if y.shape[1] == 1:
        y = np.repeat(y, 2, axis=1)
    y = y[:, :2]
    if s != sr:
        import librosa
        y = np.stack([librosa.resample(y[:, i], orig_sr=s, target_sr=sr) for i in range(2)], 1)
    return y.astype(np.float32)


def ecrire(chemin: Path, y: np.ndarray, sr: int = SR) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(chemin), np.clip(y, -1, 1), sr, subtype="PCM_24" if chemin.suffix == ".wav" else None)


def db(x: float) -> float:
    return 20 * np.log10(max(float(x), 1e-9))


def rms(y: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(y)))) if y.size else 0.0


def pistes_du_dossier(dossier: Path) -> dict[str, Path]:
    noms = ("drums", "bass", "other", "vocals", "guitar", "piano", "lead", "choeurs")
    trouvees = {}
    for n in noms:
        for ext in (".wav", ".flac"):
            if (dossier / (n + ext)).exists():
                trouvees[n] = dossier / (n + ext)
                break
    for n in ("drums", "bass", "other"):
        if n not in trouvees:
            raise SystemExit(f"Il manque {n}.wav dans {dossier}")
    return trouvees


# ───────────────────── 1. séparation ─────────────────────
MODELES_DEMUCS = {"htdemucs": "htdemucs", "htdemucs_ft": "htdemucs_ft", "htdemucs_6s": "htdemucs_6s"}
MODELE_KARAOKE = "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt"


def cmd_separer(a) -> None:
    mix = Path(a.mix)
    sortie = Path(a.sortie) / mix.stem / "separation"
    sortie.mkdir(parents=True, exist_ok=True)
    rapport: dict = {"mix": mix.name, "modeles": {}}
    ref = lire(mix)
    rapport["niveau_mix_db"] = round(db(rms(ref)), 1)

    for nom in [m.strip() for m in a.modeles.split(",") if m.strip()]:
        if nom not in MODELES_DEMUCS:
            print(f"(modèle inconnu ignoré : {nom})")
            continue
        dossier = sortie / nom
        t0 = time.time()
        if not dossier.exists():
            tmp = Path(tempfile.mkdtemp(prefix="demucs_"))
            cmd = [sys.executable, "-m", "demucs", "-n", MODELES_DEMUCS[nom], "-o", str(tmp), "-d", a.appareil, str(mix)]
            print(f"→ {nom} (peut durer plusieurs minutes sur processeur)…")
            _run(cmd)
            produit = next((tmp / MODELES_DEMUCS[nom]).iterdir())
            shutil.move(str(produit), str(dossier))
            shutil.rmtree(tmp, ignore_errors=True)
        duree = time.time() - t0
        info = analyser_pistes(dossier, ref)
        info["secondes"] = round(duree, 1)
        rapport["modeles"][nom] = info

    # voix lead / chœurs, appliqué à la piste voix du premier modèle
    if a.karaoke:
        premier = next(iter(rapport["modeles"]), None)
        if premier is None:
            print("Pas de piste voix pour le modèle karaoké.")
        else:
            voix = sortie / premier / "vocals.wav"
            dest = sortie / "lead_choeurs"
            dest.mkdir(exist_ok=True)
            if not any(dest.glob("*.wav")):
                print("→ séparation voix lead / chœurs (audio-separator)…")
                _run(["audio-separator", str(voix), "-m", MODELE_KARAOKE, "--output_dir", str(dest), "--output_format", "WAV"])
            lead = next((p for p in dest.glob("*.wav") if "(vocals)" in p.name.lower()), None)
            choeurs = next((p for p in dest.glob("*.wav") if "(instrumental)" in p.name.lower()), None)
            if lead and choeurs:
                shutil.copy(lead, sortie / premier / "lead.wav")
                shutil.copy(choeurs, sortie / premier / "choeurs.wav")
                rapport["lead_choeurs"] = {
                    "lead_db": round(db(rms(lire(lead))), 1),
                    "choeurs_db": round(db(rms(lire(choeurs))), 1),
                    "remarque": "à vérifier à l'oreille : le modèle peut garder des chœurs dans la lead ou l'inverse",
                }
    (sortie / "separation.json").write_text(json.dumps(rapport, indent=2, ensure_ascii=False), encoding="utf-8")
    afficher_separation(rapport)
    print(f"\nPistes dans : {sortie}\nÉcoute chaque dossier, puis passe à l'étape « ton » avec --pistes <dossier>.")


def recaler(ref: np.ndarray, test: np.ndarray, max_decal: int = 6000) -> np.ndarray:
    """Retourne `ref` décalé pour qu'il coïncide avec `test` (retard mesuré sur 8 s, ±max_decal échantillons)."""
    n = len(test) // 3
    seg = test[n:n + SR * 8, 0].astype(np.float64)
    cible = ref[max(0, n - max_decal): n + SR * 8 + max_decal, 0].astype(np.float64)
    if len(seg) < SR or len(cible) < len(seg):
        return ref
    taille = 1 << (len(seg) + len(cible) - 1).bit_length()
    c = np.fft.irfft(np.fft.rfft(cible, taille) * np.conj(np.fft.rfft(seg, taille)), taille)[: len(cible) - len(seg) + 1]
    decal = int(np.argmax(c)) - (n - max(0, n - max_decal))
    if decal > 0:
        return ref[decal:]
    return np.pad(ref, ((-decal, 0), (0, 0)))


def analyser_pistes(dossier: Path, ref: np.ndarray) -> dict:
    """Niveau de chaque piste, présence, et fidélité de la somme au mix d'origine."""
    info: dict = {"pistes": {}}
    somme = None
    for p in sorted(dossier.glob("*.wav")):
        y = lire(p)
        n = min(len(y), len(ref))
        niveau = db(rms(y))
        info["pistes"][p.stem] = {"niveau_db": round(niveau, 1), "presente": bool(niveau > db(rms(ref)) - 38)}
        if p.stem in ("drums", "bass", "other", "vocals", "guitar", "piano"):
            somme = y[:n] if somme is None else somme[:n] + y[:n]
    if somme is not None:
        # Le MP3 d'origine peut être lu avec un petit retard (délai de l'encodeur, ~1100 échantillons)
        # selon le lecteur : sans recalage, la fidélité affichée serait fausse (≈ −3 dB).
        ref = recaler(ref, somme)
        n = min(len(somme), len(ref))
        err = ref[:n] - somme[:n]
        info["fidelite_somme_db"] = round(db(rms(ref[:n])) - db(rms(err)), 1)  # SNR : plus haut = mieux
    return info


def afficher_separation(rapport: dict) -> None:
    print("\n=== Séparation ===")
    for nom, info in rapport["modeles"].items():
        print(f"{nom} ({info['secondes']} s) — somme des pistes ≈ mix : {info.get('fidelite_somme_db')} dB de rapport signal/erreur")
        for p, v in info["pistes"].items():
            print(f"   {p:8s} {v['niveau_db']:6.1f} dB  {'présente' if v['presente'] else 'ABSENTE (pas de bouton à afficher)'}")
    lc = rapport.get("lead_choeurs")
    if lc:
        print(f"voix lead {lc['lead_db']} dB · chœurs {lc['choeurs_db']} dB — {lc['remarque']}")


# ───────────────────── 2. changement de ton ─────────────────────
PROFILS_RB = {
    # réglages de Rubber Band (filtre ffmpeg) adaptés à chaque famille de sons
    "melange": "transients=mixed:detector=compound:phase=laminar:window=standard:pitchq=quality",
    "tonal": "transients=smooth:detector=soft:phase=laminar:window=long:pitchq=quality",
    "basse": "transients=smooth:detector=soft:phase=laminar:window=long:pitchq=quality",
}


def decaler_rubberband(y: np.ndarray, demi_tons: float, profil: str = "melange") -> np.ndarray:
    if abs(demi_tons) < 1e-6:
        return y
    ff = _ffmpeg_avec("rubberband")
    with tempfile.TemporaryDirectory() as t:
        e, s = Path(t) / "e.wav", Path(t) / "s.wav"
        sf.write(str(e), y, SR, subtype="FLOAT")
        _run([ff, "-v", "error", "-y", "-i", str(e), "-af", f"rubberband=pitch={2 ** (demi_tons / 12):.6f}:{PROFILS_RB[profil]}",
              "-c:a", "pcm_f32le", str(s)])
        z, _ = sf.read(str(s), dtype="float32", always_2d=True)
    n = len(y)
    return np.pad(z, ((0, max(0, n - len(z))), (0, 0)))[:n]


def decaler_actuel(y: np.ndarray, demi_tons: float) -> np.ndarray:
    """Le moteur du site (soundtouchjs), via Node, depuis le dossier du projet."""
    if abs(demi_tons) < 1e-6:
        return y
    node = shutil.which("node")
    if not node:
        raise SystemExit("Node.js est nécessaire pour reproduire le moteur actuel (node introuvable).")
    with tempfile.TemporaryDirectory() as t:
        e, s = Path(t) / "e.f32", Path(t) / "s.f32"
        y.astype(np.float32).tofile(e)
        env = dict(os.environ, MKARAKS_ROOT=str(RACINE_SITE))
        _run([node, str(ICI / "soundtouch_actuel.mjs"), str(e), str(s), str(demi_tons)], env=env, cwd=str(RACINE_SITE))
        z = np.fromfile(s, dtype=np.float32).reshape(-1, 2)
    n = len(y)
    return np.pad(z, ((0, max(0, n - len(z))), (0, 0)))[:n]


def hauteur_mediane(y: np.ndarray) -> float | None:
    """Fréquence fondamentale médiane (Hz) d'une piste monophonique (la basse)."""
    import librosa
    m = librosa.resample(y.mean(1), orig_sr=SR, target_sr=11025)
    f0, voise, _ = librosa.pyin(m, fmin=30, fmax=400, sr=11025, frame_length=2048)
    f = f0[voise & ~np.isnan(f0)]
    return float(np.median(f)) if len(f) > 20 else None


def decalage_basse(f0: float | None, n: int, bas: float = 41.0, haut: float = 165.0) -> int:
    """Décalage réel à appliquer à la basse : suit la tonalité (n demi-tons, à une octave près),
    reste dans la plage où une basse est audible, et préfère le plus petit déplacement."""
    if f0 is None:
        return n
    candidats = []
    for k in (-2, -1, 0, 1, 2):
        d = n + 12 * k
        f = f0 * 2 ** (d / 12)
        distance = 0 if bas <= f <= haut else min(abs(np.log2(f / bas)), abs(np.log2(f / haut)))
        candidats.append((distance, abs(d), d))
    return min(candidats)[2]


def somme_pistes(pistes: list[np.ndarray], reference: np.ndarray) -> np.ndarray:
    n = min(len(p) for p in pistes)
    s = sum(p[:n] for p in pistes)
    # même niveau moyen que le morceau d'origine, sans écrêtage
    r = rms(reference[:n])
    if rms(s) > 0 and r > 0:
        s = s * (r / rms(s))
    crete = float(np.max(np.abs(s))) if s.size else 0.0
    return s / crete * 0.98 if crete > 0.98 else s


def cmd_ton(a) -> None:
    dossier = Path(a.pistes)
    pistes = pistes_du_dossier(dossier)
    sortie = Path(a.sortie) if a.sortie else dossier.parent / "ton"
    sortie.mkdir(parents=True, exist_ok=True)
    y = {k: lire(v) for k, v in pistes.items() if k in ("drums", "bass", "other", "guitar", "piano")}
    instrumental = sum(y.values())
    f0 = hauteur_mediane(y["bass"])
    print(f"Basse : hauteur médiane ≈ {f0:.1f} Hz" if f0 else "Basse : hauteur non mesurable")
    decalages = [int(x) for x in a.decalages.split(",")]
    essais: dict[int, list[tuple[str, Path]]] = {}
    infos = {"basse_hz": f0, "decalages": {}}
    for n in decalages:
        d_basse = decalage_basse(f0, n)
        infos["decalages"][n] = {"basse_reelle": d_basse}
        variantes = {
            # même niveau sonore pour les trois (sinon le test à l'aveugle est faussé : le plus fort paraît meilleur)
            "actuel": somme_pistes([decaler_actuel(instrumental, n)], instrumental),
            "rubberband": somme_pistes([decaler_rubberband(instrumental, n, "melange")], instrumental),
            # témoin : batterie fixe, tout le reste décalé ensemble avec le même réglage que « rubberband »
            "batterie_fixe": somme_pistes(
                [y["drums"], decaler_rubberband(sum(v for k, v in y.items() if k != "drums"), n, "melange")],
                instrumental,
            ),
            # batterie fixe + basse replacée à la bonne octave + le reste décalé (même réglage que « rubberband »)
            "hybride": somme_pistes(
                [y["drums"]]
                + [decaler_rubberband(y["bass"], d_basse, "basse")]
                + [decaler_rubberband(v, n, "melange") for k, v in y.items() if k not in ("drums", "bass")],
                instrumental,
            ),
        }
        # niveau identique pour les trois : on aligne sur la plus faible (jamais d'écrêtage)
        cible = min(rms(v) for v in variantes.values())
        variantes = {k: v * (cible / rms(v)) for k, v in variantes.items()}
        essais[n] = []
        for nom, audio in variantes.items():
            p = sortie / f"ton{n:+d}_{nom}.flac"
            ecrire(p, audio)
            essais[n].append((nom, p))
        print(f"{n:+d} demi-tons : basse déplacée de {d_basse:+d} (équiv. {d_basse - n:+d} d'écart d'octave)")
    page_aveugle(sortie, essais, f0)
    (sortie / "ton.json").write_text(json.dumps(infos, indent=2), encoding="utf-8")
    print(f"\nOuvre {sortie / 'test_aveugle.html'} : écoute sans savoir quelle méthode est laquelle, note de 1 à 5, puis « Révéler ».")


def page_aveugle(sortie: Path, essais: dict[int, list[tuple[str, Path]]], f0) -> None:
    rnd = random.Random(7)
    cle: dict[str, str] = {}
    blocs = []
    for n, items in essais.items():
        items = items[:]
        rnd.shuffle(items)
        lignes = []
        for i, (nom, p) in enumerate(items):
            etiq = f"{n:+d}-{'ABCD'[i]}"
            cle[etiq] = nom
            lignes.append(
                f'<div class="v"><b>{etiq}</b> <audio controls preload="none" src="{html.escape(p.name)}"></audio> '
                f'<select data-e="{etiq}"><option value="">note…</option>' + "".join(f"<option>{k}</option>" for k in range(1, 6)) + "</select></div>"
            )
        blocs.append(f"<h3>{n:+d} demi-tons</h3>" + "".join(lignes))
    page = f"""<!doctype html><meta charset="utf-8"><title>Test à l'aveugle — ton</title>
<style>body{{font:15px system-ui;max-width:760px;margin:2rem auto;padding:0 1rem}}.v{{margin:.4rem 0}}button{{padding:.5rem 1rem;margin-top:1rem}}</style>
<h1>Test à l'aveugle : qualité du ton</h1>
<p>Écoute les trois versions de chaque décalage (casque conseillé). Note 1 (mauvais) à 5 (excellent). Les méthodes sont mélangées.</p>
{''.join(blocs)}
<button onclick="reveler()">Révéler</button><pre id="res"></pre>
<script>const CLE={json.dumps(cle)};
function reveler(){{const s={{}},c={{}};document.querySelectorAll('select').forEach(x=>{{if(!x.value)return;const m=CLE[x.dataset.e];(s[m]=s[m]||[]).push(+x.value);}});
let t='';for(const m in s){{t+=m+' : moyenne '+(s[m].reduce((a,b)=>a+b,0)/s[m].length).toFixed(2)+' sur '+s[m].length+' notes\\n';}}
t+='\\nDétail :\\n';document.querySelectorAll('select').forEach(x=>{{t+=x.dataset.e+' = '+CLE[x.dataset.e]+' → '+(x.value||'—')+'\\n';}});document.getElementById('res').textContent=t;}}</script>"""
    (sortie / "test_aveugle.html").write_text(page, encoding="utf-8")


# ───────────────────── 3. notes ─────────────────────
def contour_voix(y: np.ndarray) -> tuple[np.ndarray, float]:
    """Hauteur chantée toutes les 20 ms (note MIDI décimale, NaN si pas de voix)."""
    import librosa
    sr = 22050
    m = librosa.resample(y.mean(1), orig_sr=SR, target_sr=sr)
    hop = 441  # 20 ms
    f0, voise, _ = librosa.pyin(m, fmin=librosa.note_to_hz("C2"), fmax=librosa.note_to_hz("C6"), sr=sr, frame_length=2048, hop_length=hop)
    midi = librosa.hz_to_midi(f0)
    midi[~voise] = np.nan
    return midi, hop / sr


def segmenter(midi: np.ndarray, pas: float) -> list[list[float]]:
    """Contour → notes [début s, durée s, note MIDI entière, vélocité]."""
    from scipy.ndimage import median_filter
    arrondi = np.where(np.isnan(midi), -1, np.round(midi))
    lisse = median_filter(arrondi, size=5, mode="nearest")
    notes, debut, hauteur = [], None, None
    for i, v in enumerate(list(lisse) + [-1]):
        if hauteur is None and v >= 0:
            debut, hauteur = i, v
        elif hauteur is not None and v != hauteur:
            if (i - debut) * pas >= 0.06:
                notes.append([round(debut * pas, 3), round((i - debut) * pas, 3), int(hauteur), 100])
            debut, hauteur = (i, v) if v >= 0 else (None, None)
    return notes


def notes_basic_pitch(chemin: Path, fmin: float | None, fmax: float | None) -> list[list[float]] | None:
    try:
        from basic_pitch.inference import predict
    except Exception:
        return None
    kw = {}
    if fmin:
        kw["minimum_frequency"] = fmin
    if fmax:
        kw["maximum_frequency"] = fmax
    _, _, evenements = predict(str(chemin), **kw)
    return [[round(float(d), 3), round(float(f - d), 3), int(p), int(min(127, a * 127))] for d, f, p, a, *_ in evenements]


def cmd_notes(a) -> None:
    dossier = Path(a.pistes)
    pistes = pistes_du_dossier(dossier)
    sortie = Path(a.sortie) if a.sortie else dossier.parent / "notes"
    sortie.mkdir(parents=True, exist_ok=True)
    resultats: dict[str, list] = {}
    source_voix = pistes.get("lead") or pistes.get("vocals")
    if source_voix:
        midi, pas = contour_voix(lire(source_voix))
        contour = [None if np.isnan(v) else round(float(v), 2) for v in midi]
        (sortie / "voix_contour.json").write_text(json.dumps({"pas_s": pas, "midi": contour}), encoding="utf-8")
        resultats["voix"] = segmenter(midi, pas)
    manquant = []
    for nom, fmin, fmax in (("bass", 30.0, 400.0), ("other", None, None), ("guitar", None, None), ("piano", None, None)):
        if nom in pistes:
            n = notes_basic_pitch(pistes[nom], fmin, fmax)
            if n is None:
                manquant.append(nom)
            else:
                resultats[nom] = n
    if manquant:
        print("(basic-pitch absent : pas de notes pour", ", ".join(manquant), "— pip install basic-pitch)")
    for k, v in resultats.items():
        (sortie / f"{k}.json").write_text(json.dumps({"notes": v, "format": "[debut_s, duree_s, midi, velocite]"}), encoding="utf-8")
        print(f"{k:8s} {len(v):5d} notes")
    visionneuse(sortie, dossier, pistes, resultats)
    print(f"\nOuvre {sortie / 'visionneuse.html'} : piano-roll + clavier virtuel synchronisés avec la piste choisie.")


def visionneuse(sortie: Path, dossier: Path, pistes: dict[str, Path], resultats: dict) -> None:
    audio = {k: os.path.relpath(pistes[k if k != "voix" else ("lead" if "lead" in pistes else "vocals")], sortie).replace("\\", "/") for k in resultats}
    page = (ICI / "visionneuse.tpl.html").read_text(encoding="utf-8")
    page = page.replace("__NOTES__", json.dumps(resultats)).replace("__AUDIO__", json.dumps(audio))
    (sortie / "visionneuse.html").write_text(page, encoding="utf-8")


# ───────────────────── 4. compression ─────────────────────
def encoder(src: Path, dest: Path, codec: str, debit: int, mono: bool = False) -> None:
    ff = _ffmpeg_avec()
    c = {
        "mp3": ["-c:a", "libmp3lame", "-b:a", f"{debit}k"],
        "aac": ["-c:a", "aac", "-b:a", f"{debit}k"],
        "opus": ["-c:a", "libopus", "-b:a", f"{debit}k", "-vbr", "on", "-application", "audio"],
    }[codec]
    _run([ff, "-v", "error", "-y", "-i", str(src)] + (["-ac", "1"] if mono else []) + c + [str(dest)])


def distorsion_spectrale(ref: np.ndarray, test: np.ndarray) -> float:
    """Écart spectral moyen (dB) entre l'original et la version compressée, 50 Hz–16 kHz. Repère, pas verdict."""
    import librosa
    from scipy.signal import fftconvolve
    a, b = ref.mean(1), test.mean(1)
    # recalage du retard d'encodeur (jusqu'à 4000 échantillons), mesuré sur 5 s
    debut = min(SR, max(0, len(a) // 4))
    seg = a[debut:debut + SR * 5]
    cible = b[debut:debut + SR * 5 + 4000]
    corr = fftconvolve(cible, seg[::-1], mode="valid")
    decal = int(np.argmax(corr)) if len(corr) else 0
    b = b[decal:]
    n = min(len(a), len(b))
    A = np.abs(librosa.stft(a[:n], n_fft=2048, hop_length=1024))
    B = np.abs(librosa.stft(b[:n], n_fft=2048, hop_length=1024))
    f = librosa.fft_frequencies(sr=SR, n_fft=2048)
    bande = (f > 50) & (f < 16000)
    la, lb = 20 * np.log10(A[bande] + 1e-6), 20 * np.log10(B[bande] + 1e-6)
    actif = la > (la.max() - 70)
    return float(np.mean(np.abs(la - lb)[actif]))


def cmd_codec(a) -> None:
    sortie = Path(a.sortie)
    sortie.mkdir(parents=True, exist_ok=True)
    if a.fichier:
        sources = {Path(a.fichier).stem: Path(a.fichier)}
    else:
        sources = {k: v for k, v in pistes_du_dossier(Path(a.pistes)).items()}
    reglages = [("mp3", 192), ("mp3", 128), ("aac", 128), ("aac", 96), ("opus", 160), ("opus", 128), ("opus", 96), ("opus", 64), ("opus", 48)]
    print(f"{'piste':10s} {'codec':10s} {'ko/min':>8s} {'écart dB':>9s}")
    totaux: dict[tuple, float] = {}
    for nom, src in sources.items():
        ref = lire(src)
        minutes = len(ref) / SR / 60
        for codec, debit in reglages:
            ext = {"mp3": "mp3", "aac": "m4a", "opus": "ogg"}[codec]
            dest = sortie / f"{nom}_{codec}{debit}.{ext}"
            mono = nom in ("vocals", "lead", "choeurs", "bass") and codec == "opus" and debit <= 64
            encoder(src, dest, codec, debit, mono)
            dec = dest.with_suffix(".dec.wav")
            _run([_ffmpeg_avec(), "-v", "error", "-y", "-i", str(dest), "-ar", str(SR), "-ac", "2", str(dec)])
            ecart = distorsion_spectrale(ref, lire(dec))
            dec.unlink(missing_ok=True)
            ko = dest.stat().st_size / 1024 / minutes
            totaux[(codec, debit)] = totaux.get((codec, debit), 0) + ko
            print(f"{nom:10s} {codec + str(debit):10s} {ko:8.0f} {ecart:9.2f}{'  (mono)' if mono else ''}")
    if len(sources) > 1:
        print("\nPoids total de TOUTES les pistes ensemble (ko par minute) :")
        for (codec, debit), ko in totaux.items():
            print(f"   {codec}{debit:<4d} → {ko:7.0f} ko/min  = {ko * 4 / 1024:5.1f} Mo pour 4 minutes")
    print("\nCes écarts sont un repère : le verdict se fait à l'écoute (fichiers dans " + str(sortie) + ").")


# ───────────────────── tout ─────────────────────
def cmd_tout(a) -> None:
    cmd_separer(a)
    mix = Path(a.mix)
    base = Path(a.sortie) / mix.stem
    dossier = base / "separation" / a.modeles.split(",")[0].strip()
    a.pistes, a.sortie = str(dossier), str(base / "ton")
    cmd_ton(a)
    a.sortie = str(base / "notes")
    cmd_notes(a)
    a.sortie, a.fichier = str(base / "codec"), None
    cmd_codec(a)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest="cmd", required=True)

    def commun(s, mix: bool):
        if mix:
            s.add_argument("mix")
            s.add_argument("--modeles", default="htdemucs,htdemucs_6s", help="séparés par des virgules : htdemucs, htdemucs_ft, htdemucs_6s")
            s.add_argument("--karaoke", action="store_true", help="sépare aussi voix lead / chœurs (audio-separator)")
            s.add_argument("--appareil", default="cpu", help="cpu ou cuda")
            s.add_argument("--sortie", default="resultats")
        else:
            s.add_argument("--pistes", required=True)
            s.add_argument("--sortie")

    s = sp.add_parser("separer"); commun(s, True); s.set_defaults(f=cmd_separer)
    s = sp.add_parser("ton"); commun(s, False); s.add_argument("--decalages", default="-6,-4,4,6,8"); s.set_defaults(f=cmd_ton)
    s = sp.add_parser("notes"); commun(s, False); s.set_defaults(f=cmd_notes)
    s = sp.add_parser("codec"); s.add_argument("--pistes"); s.add_argument("--fichier"); s.add_argument("--sortie", default="resultats/codec"); s.set_defaults(f=cmd_codec)
    s = sp.add_parser("tout"); commun(s, True); s.add_argument("--decalages", default="-6,-4,4,6,8"); s.set_defaults(f=cmd_tout)
    a = p.parse_args()
    if a.cmd == "codec" and not (a.pistes or a.fichier):
        p.error("codec : donner --pistes ou --fichier")
    a.f(a)


if __name__ == "__main__":
    main()
