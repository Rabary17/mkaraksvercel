#!/usr/bin/env python3
"""
À lancer sur TON PC. Récupère les demandes « lien YouTube » du back-office, télécharge l'audio
de chaque vidéo, le dépose sur le site, puis le traitement du karaoké part tout seul sur GitHub.

    python youtube_agent.py --once      traite les demandes en attente puis s'arrête
    python youtube_agent.py             reste ouvert et vérifie toutes les 20 secondes (Ctrl+C pour arrêter)

Réglages (variables d'environnement, ou fichier « .agent.env » à côté de ce programme) :
    KARAOKE_WORKER_TOKEN   le même secret que sur Vercel et GitHub
    SITE_URL               https://mkaraks.com (par défaut)

Pourquoi sur un PC : YouTube refuse les téléchargements faits depuis un serveur (« confirmez que
vous n'êtes pas un robot »). Depuis une connexion personnelle, c'est normalement accepté. Si YouTube
redemande une vérification, la demande échoue avec un message clair : dépose alors le fichier audio
à la main depuis la fiche. Ce programme ne contourne aucune protection.
Utilise seulement des chansons dont tu as le droit de te servir.
"""
from __future__ import annotations

import argparse
import json
import os
import ssl
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

DUREE_MAX_S = 20 * 60  # une chanson, pas un concert
TAILLE_MAX = 250_000_000


def charger_reglages() -> None:
    f = Path(__file__).with_name(".agent.env")
    if not f.exists():
        return
    for ligne in f.read_text(encoding="utf-8").splitlines():
        ligne = ligne.strip()
        if ligne and not ligne.startswith("#") and "=" in ligne:
            k, v = ligne.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


charger_reglages()
SITE = os.environ.get("SITE_URL", "https://mkaraks.com").rstrip("/")
TOKEN = os.environ.get("KARAOKE_WORKER_TOKEN", "")


def contexte_ssl() -> ssl.SSLContext:
    """Certificats de confiance : ceux de `certifi` s'il est installé, sinon ceux de Windows.

    Sous Windows, Python lit le magasin du système ; s'il contient un vieux certificat racine expiré
    (typique : ancien « ISRG Root X1 » croisé), la connexion échoue avec « certificate has expired »
    alors que le site est valide. `certifi` évite ce piège. La vérification n'est jamais désactivée.
    """
    try:
        import certifi  # type: ignore

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:  # noqa: BLE001
        return ssl.create_default_context()


SSL_CTX = contexte_ssl()


def appel(chemin: str, corps: dict | None = None, delai: int = 60) -> dict:
    req = urllib.request.Request(
        f"{SITE}/api/worker/karaoke{chemin}",
        data=json.dumps(corps).encode() if corps is not None else None,
        method="POST" if corps is not None else "GET",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json", "User-Agent": "mkaraks-youtube-agent"},
    )
    try:
        with urllib.request.urlopen(req, timeout=delai, context=SSL_CTX) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="ignore")[:300]
        raise RuntimeError(f"Le site a répondu {e.code} : {detail}") from None


def message_clair(erreur: Exception) -> str:
    texte = str(erreur)
    bas = texte.lower()
    if "sign in" in bas or "not a bot" in bas or "confirm you" in bas:
        return ("YouTube refuse le téléchargement automatique de cette vidéo (vérification « êtes-vous un robot ? »). "
                "Ce programme ne contourne pas cette protection : dépose le fichier audio de la chanson depuis la fiche, onglet « Fichier audio ».")
    if "private" in bas or "unavailable" in bas or "not available" in bas:
        return "Vidéo privée ou indisponible."
    if "copyright" in bas or "blocked" in bas:
        return "Vidéo bloquée (droits d'auteur ou pays)."
    if "ffmpeg" in bas:
        return "Conversion impossible sur ce PC (ffmpeg manquant). Réessaie ou dépose le fichier à la main."
    return texte[:400]


def telecharger(url: str, dossier: Path, etape) -> tuple[Path, str]:
    """Audio seul, tel que YouTube le fournit (pas de conversion : ffmpeg n'est pas nécessaire sur ce PC)."""
    try:
        import yt_dlp
    except ImportError:
        raise RuntimeError("yt-dlp n'est pas installé : pip install -U yt-dlp") from None

    def au_fil_de_leau(d: dict) -> None:
        if d.get("status") == "downloading" and d.get("_percent_str"):
            print(f"\r  téléchargement {d['_percent_str'].strip()}   ", end="", flush=True)

    options = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "outtmpl": str(dossier / "video.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "max_filesize": TAILLE_MAX,
        "match_filter": yt_dlp.utils.match_filter_func(f"duration <= {DUREE_MAX_S} & !is_live"),
        "progress_hooks": [au_fil_de_leau],
    }
    with yt_dlp.YoutubeDL(options) as y:
        info = y.extract_info(url, download=True)
    print()
    fichiers = [f for f in dossier.glob("video.*") if f.suffix.lower() not in (".part", ".ytdl")]
    if not fichiers:
        raise RuntimeError(f"Vidéo ignorée : plus de {DUREE_MAX_S // 60} minutes, en direct ou trop volumineuse.")
    titre = (info or {}).get("title", "")
    etape(f"Audio récupéré : {titre[:80]}")
    return fichiers[0], titre


def traiter(demande: dict) -> bool:
    job, url = demande["id"], demande["youtubeUrl"]
    print(f"\n● {job} — {url}")
    try:
        appel(f"/{job}", {"action": "claim"})
    except RuntimeError as e:
        print("  déjà prise ou annulée :", e)
        return False
    etape = lambda texte: (print("  " + texte, flush=True), appel(f"/{job}", {"action": "step", "step": texte}))  # noqa: E731
    try:
        with tempfile.TemporaryDirectory() as tmp:
            fichier, _ = telecharger(url, Path(tmp), etape)
            etape("Envoi de l'audio au site…")
            session = appel(f"/{job}", {"action": "source-upload", "ext": fichier.suffix.lower()})
            req = urllib.request.Request(session["uploadUrl"], data=fichier.read_bytes(), method="PUT", headers={"Content-Type": "application/octet-stream"})
            with urllib.request.urlopen(req, timeout=600, context=SSL_CTX) as r:
                if r.status >= 300:
                    raise RuntimeError(f"Dépôt refusé par le bucket ({r.status}).")
            appel(f"/{job}", {"action": "source-ready", "path": session["path"]})
        print("  ✔ audio envoyé : le traitement suit (sur cet ordinateur ou sur GitHub, selon le réglage du back-office).")
        return True
    except Exception as e:  # noqa: BLE001
        message = message_clair(e)
        print("  ✘", message)
        try:
            appel(f"/{job}", {"action": "fail", "error": message})
        except Exception:  # noqa: BLE001
            pass
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description="Télécharge les liens YouTube demandés dans le back-office.")
    ap.add_argument("--once", action="store_true", help="traiter les demandes en attente puis s'arrêter")
    ap.add_argument("--intervalle", type=int, default=20, help="secondes entre deux vérifications (par défaut 20)")
    a = ap.parse_args()
    if len(TOKEN) < 24:
        print("KARAOKE_WORKER_TOKEN manquant : mets-le dans l'environnement ou dans le fichier scripts/karaoke/.agent.env (KARAOKE_WORKER_TOKEN=…).")
        return 2
    print(f"Site : {SITE}" + ("" if a.once else " — en attente de demandes (Ctrl+C pour arrêter)"))
    while True:
        try:
            demandes = appel("")["jobs"]
        except Exception as e:  # noqa: BLE001
            if a.once:
                print("Impossible de joindre le site :", e)
                if "CERTIFICATE" in str(e).upper():
                    print("→ Le certificat du site est valide ; c'est le magasin de certificats de ce PC qui est en cause.")
                    print("  Installe les certificats de référence puis relance :  pip install -U certifi")
                    print("  Vérifie aussi que la date et l'heure du PC sont exactes.")
                return 1
            print("  site injoignable, nouvel essai :", e)
            demandes = []
        for d in demandes:
            traiter(d)
        if a.once:
            if not demandes:
                print("Aucune demande en attente.")
            return 0
        time.sleep(a.intervalle)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nArrêté.")
