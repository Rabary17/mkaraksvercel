#!/usr/bin/env python3
"""
Programme de l'ordinateur de l'administrateur. À laisser ouvert : il fait TOUT le travail demandé dans le back-office.

  1. liens YouTube : télécharge l'audio et le dépose sur le site (comme youtube_agent.py) ;
  2. traitement : quand le back-office est réglé sur « Mon ordinateur », fabrique le karaoké ici (voix retirée,
     paroles calées, accords, décompte, 16 tons, notes des instruments) et publie le résultat sur la fiche.

    python agent.py            reste ouvert (Ctrl+C pour arrêter)
    python agent.py --once     traite ce qui attend puis s'arrête
    python agent.py --verifier affiche ce qui est installé et s'arrête

Le plus simple : double-clic sur agent.bat, qui installe ce qu'il faut puis lance ce programme.
Réglages : fichier « .agent.env » à côté (KARAOKE_WORKER_TOKEN=…, SITE_URL=https://mkaraks.com).
Le back-office affiche si ce programme est en ligne. Fermé en plein traitement, il reprend la demande depuis le début
à son prochain lancement (trois essais au plus). Ordinateur éteint : les demandes attendent, ou peuvent être
envoyées à GitHub depuis la fiche. Utilise seulement des chansons dont tu as le droit de te servir.
"""
from __future__ import annotations

import argparse
import os
import platform
import subprocess
import sys
import threading
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import youtube_agent as yt  # noqa: E402  (charge aussi .agent.env avant l'import de worker)

NOM = platform.node()[:40] or "ordinateur"


def capacites() -> dict[str, str]:
    """Ce qui est disponible ici. Clé « traitement » vide = cet ordinateur peut fabriquer un karaoké."""
    etat: dict[str, str] = {}
    manque = []
    for module in ("torch", "torchaudio", "demucs", "librosa", "soundfile"):
        try:
            __import__(module)
        except Exception:  # noqa: BLE001
            manque.append(module)
    etat["traitement"] = f"modules manquants : {', '.join(manque)}" if manque else ""
    try:
        import tonalite

        ok, raison = tonalite.disponible()
        etat["tons"] = "" if ok else raison
    except Exception as e:  # noqa: BLE001
        etat["tons"] = str(e)
    try:
        import notes

        etat["notes polyphoniques"] = "" if notes.basic_pitch_disponible() else "Basic Pitch absent : guitare, piano et autres en ligne principale seulement"
    except Exception as e:  # noqa: BLE001
        etat["notes polyphoniques"] = str(e)
    try:
        import torch

        etat["carte graphique"] = "" if torch.cuda.is_available() else "aucune carte NVIDIA utilisable : traitement sur le processeur (plus lent)"
    except Exception:  # noqa: BLE001
        pass
    return etat


def afficher(etat: dict[str, str]) -> None:
    for nom, probleme in etat.items():
        print(f"  {'✔' if not probleme else '✘'} {nom}" + (f" — {probleme}" if probleme else ""))


def liste(capable: bool, occupe: bool) -> dict:
    q = urllib.parse.urlencode({"agent": NOM, "capable": int(capable), "busy": int(occupe)})
    return yt.appel(f"?{q}")


def main() -> int:
    ap = argparse.ArgumentParser(description="Programme de l'ordinateur : liens YouTube et fabrication des karaokés demandés dans le back-office.")
    ap.add_argument("--once", action="store_true", help="traiter ce qui attend puis s'arrêter")
    ap.add_argument("--verifier", action="store_true", help="afficher ce qui est installé puis s'arrêter")
    ap.add_argument("--intervalle", type=int, default=20, help="secondes entre deux vérifications (par défaut 20)")
    a = ap.parse_args()

    etat = capacites()
    capable = not etat["traitement"]
    print(f"Ordinateur : {NOM}")
    afficher(etat)
    if a.verifier:
        return 0 if capable else 1
    if len(yt.TOKEN) < 24:
        print("KARAOKE_WORKER_TOKEN manquant : mets-le dans le fichier scripts/karaoke/.agent.env (KARAOKE_WORKER_TOKEN=…).")
        return 2
    if not capable:
        print("→ Cet ordinateur ne fera que les téléchargements YouTube. Lance agent.bat pour installer le traitement.")
    # Chaque fabrication tourne dans un programme à part (worker.py) : une mise à jour des fichiers du traitement
    # vaut dès la demande suivante, sans relancer cette fenêtre. Les réglages de .agent.env lui sont transmis.
    ici = Path(__file__).parent
    environnement = {**os.environ, "SITE_URL": yt.SITE, "KARAOKE_WORKER_TOKEN": yt.TOKEN, "PYTHONIOENCODING": "utf-8"}
    version = (ici / "agent.py").stat().st_mtime

    print(f"Site : {yt.SITE}" + ("" if a.once else " — en attente de demandes (Ctrl+C pour arrêter)"))
    occupe = threading.Event()
    arret = threading.Event()

    def signe_de_vie() -> None:  # pendant un traitement long, le back-office doit continuer à voir l'ordinateur
        while not arret.wait(60):
            if occupe.is_set():
                try:
                    liste(capable, True)
                except Exception:  # noqa: BLE001
                    pass

    threading.Thread(target=signe_de_vie, daemon=True).start()
    try:
        while True:
            try:
                r = liste(capable, False)
            except Exception as e:  # noqa: BLE001
                if a.once:
                    print("Impossible de joindre le site :", e)
                    return 1
                print("  site injoignable, nouvel essai :", e)
                r = {}
            rien = True
            for d in r.get("jobs", []):
                rien = False
                yt.traiter(d)
            if capable:
                # une demande à la fois, puis on relit la liste (les téléchargements YouTube passent entre deux traitements)
                for d in r.get("local", [])[:1]:
                    rien = False
                    print(f"\n● {d['id']} — fabrication du karaoké sur cet ordinateur")
                    occupe.set()
                    debut = time.time()
                    try:
                        code = subprocess.run([sys.executable, str(ici / "worker.py"), d["id"], NOM], env=environnement, cwd=str(ici)).returncode
                    finally:
                        occupe.clear()
                    if code != 3:
                        print(f"  {'✔ publié' if code == 0 else '✘ échec (détail sur la fiche)'} en {round((time.time() - debut) / 60)} min")
            if a.once and rien:
                print("Rien en attente.")
                return 0
            if rien:
                # Ce programme lui-même a été mis à jour sur le disque : il se relance tout seul, au repos.
                if (ici / "agent.py").stat().st_mtime != version:
                    print("\nMise à jour du programme : relance…", flush=True)
                    return 75  # agent.bat relance le programme quand il se termine avec ce code
                time.sleep(a.intervalle)
    finally:
        arret.set()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nArrêté.")
