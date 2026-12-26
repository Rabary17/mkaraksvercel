#!/usr/bin/env python3
"""
Traite UNE demande de karaoké créée dans le back-office (lancé par GitHub Actions, ou par agent.py sur un PC).

    python worker.py <identifiant de la demande>

Variables d'environnement : SITE_URL (https://mkaraks.com) et KARAOKE_WORKER_TOKEN.
Le site fournit la chanson et le texte ; ce programme renvoie instrumental, paroles
synchronisées et accords, que le site convertit, chiffre et rattache à la fiche.
"""
from __future__ import annotations

import json
import os
import ssl
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from karaoke import mp3_vers_karaoke  # noqa: E402
from progression import Progression  # noqa: E402
from tonalite import cle_ton  # noqa: E402

SITE = os.environ.get("SITE_URL", "https://mkaraks.com").rstrip("/")
TOKEN = os.environ.get("KARAOKE_WORKER_TOKEN", "")


def _ssl() -> ssl.SSLContext:
    """Certificats de `certifi` s'il est installé (magasin de Windows parfois périmé). Vérification jamais désactivée."""
    try:
        import certifi  # type: ignore

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:  # noqa: BLE001
        return ssl.create_default_context()


SSL_CTX = _ssl()


def _essais(fonction, essais: int = 4):
    """Rejoue une requête après une coupure de réseau ou une erreur passagère du serveur (5xx), pas après un refus (4xx)."""
    for n in range(essais):
        try:
            return fonction()
        except urllib.error.HTTPError as e:
            if e.code < 500 or n == essais - 1:
                detail = e.read().decode(errors="ignore")[:300]
                raise RuntimeError(f"Le site a répondu {e.code} : {detail}") from None
        except (urllib.error.URLError, TimeoutError, ConnectionError, ssl.SSLError):
            if n == essais - 1:
                raise
        time.sleep(5 * (n + 1))


def appel(job: str, corps: dict | None = None, delai: int = 120) -> dict:
    """GET (sans corps) ou POST JSON sur l'API du site réservée au traitement."""
    return _essais(lambda: _appel(job, corps, delai))


def _appel(job: str, corps: dict | None, delai: int) -> dict:
    req = urllib.request.Request(
        f"{SITE}/api/worker/karaoke/{job}",
        data=json.dumps(corps).encode() if corps is not None else None,
        method="POST" if corps is not None else "GET",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json", "User-Agent": "mkaraks-worker"},
    )
    with urllib.request.urlopen(req, timeout=delai, context=SSL_CTX) as r:
        return json.loads(r.read() or b"{}")


def envoyer(job: str, kind: str, fichier: Path, delai: int = 300) -> None:
    """Dépose un fichier dans le bucket puis demande au site de le publier sur la fiche."""
    type_mime = {".json": "application/json", ".ogg": "audio/ogg", ".flac": "audio/flac"}.get(fichier.suffix, "audio/mpeg")
    donnees = fichier.read_bytes()

    def deposer() -> str:  # une nouvelle session à chaque essai : une session interrompue ne se rejoue pas telle quelle
        session = appel(job, {"action": "upload", "kind": kind})
        req = urllib.request.Request(session["uploadUrl"], data=donnees, method="PUT", headers={"Content-Type": type_mime})
        with urllib.request.urlopen(req, timeout=delai, context=SSL_CTX) as r:
            if r.status >= 300:
                raise RuntimeError(f"Dépôt refusé par le bucket ({r.status}).")
        return session["path"]

    appel(job, {"action": "attach", "kind": kind, "path": _essais(deposer)})


def executer(job: str, prise_par: str = "") -> int:
    """Traite la demande `job` de bout en bout. 0 = publié, 1 = échec (signalé au site), 3 = déjà prise ailleurs.
    prise_par : nom de l'ordinateur (agent.py) ; le site refuse alors une demande qu'un autre a déjà prise."""
    try:
        demande = appel(job + (f"?claim={urllib.parse.quote(prise_par)}" if prise_par else ""))
    except RuntimeError as e:
        if prise_par and "409" in str(e):
            print("  demande déjà prise ou annulée :", e)
            return 3
        traceback.print_exc()
        return 1
    affichage = Progression()
    try:

        def etape(texte: str) -> None:
            """Avancement affiché sur la fiche. Un envoi raté ne doit jamais faire échouer un traitement de 40 minutes."""
            affichage.message(texte)
            try:
                _appel(job, {"action": "step", "step": texte.strip()}, 30)
            except Exception:  # noqa: BLE001
                pass

        with tempfile.TemporaryDirectory() as tmp:
            dossier = Path(tmp)
            source = dossier / ("source" + Path(demande["sourceName"]).suffix)
            def telecharger() -> None:
                with urllib.request.urlopen(demande["sourceUrl"], timeout=600, context=SSL_CTX) as r:
                    source.write_bytes(r.read())

            _essais(telecharger)
            (dossier / "parole.txt").write_text(demande["paroles"], encoding="utf-8")
            r = mp3_vers_karaoke(source, dossier / "parole.txt", dossier / "sortie", accords_fournis=demande.get("chords"),
                                 decompte=os.environ.get("KARAOKE_DECOMPTE", "1") != "0", archiver=bool(demande.get("archive")),
                                 journal=etape)
            etape("Publication sur la fiche…")
            sortie = dossier / "sortie"
            for kind, nom in (("lyrics", "lyrics.json"), ("chord", "chord.json"), ("audio", "instrument.mp3")):
                envoyer(job, kind, sortie / nom)
            if r.get("notes"):  # notes des instruments (mode musicien) : facultatives elles aussi
                try:
                    envoyer(job, "notes", Path(r["notes"]))
                except Exception as e:  # noqa: BLE001
                    r["instruments"] = {"erreur": f"non publiées : {e}"}
                    print(f"   !! notes non publiées : {e}", flush=True)
            # Versions par ton : facultatives. Une version qui échoue n'empêche pas le karaoké d'être publié
            # (le lecteur retombe alors sur l'ancien décalage en direct pour ce ton).
            echecs_tons = []
            for i, (n, fichier) in enumerate(sorted(r.get("tons", {}).items(), key=lambda kv: int(kv[0])), 1):
                etape(f"Publication des tons ({i}/{len(r['tons'])})…")
                try:
                    envoyer(job, cle_ton(int(n)), Path(fichier))
                except Exception as e:  # noqa: BLE001
                    echecs_tons.append(int(n))
                    print(f"   !! ton {n} non publié : {e}", flush=True)
            # Pistes du lecteur (une par instrument, mode musicien), puis archive si « tout enregistrer » : facultatifs.
            # Tout ou rien pour les pistes du lecteur : il en manquerait une, le mélange serait faux.
            lecteur_ok, pistes_ok = [], []
            try:
                for nom, fichier in r.get("lecteur", {}).items():
                    etape(f"Publication des pistes du lecteur ({nom})…")
                    envoyer(job, f"s-{nom}", Path(fichier))
                    lecteur_ok.append(nom)
                if lecteur_ok:
                    appel(job, {"action": "tracks-ready", "names": lecteur_ok})
            except Exception as e:  # noqa: BLE001
                lecteur_ok = []
                print(f"   !! pistes du lecteur non publiées : {e}", flush=True)
            for nom, fichier in r.get("pistes", {}).items():
                etape(f"Enregistrement des pistes séparées ({nom}, {Path(fichier).stat().st_size // 1_000_000} Mo)…")
                try:
                    envoyer(job, f"p-{nom}", Path(fichier), delai=1800)
                    pistes_ok.append(nom)
                except Exception as e:  # noqa: BLE001
                    print(f"   !! piste {nom} non enregistrée : {e}", flush=True)
        p = r["paroles"]
        appel(job, {
            "action": "done",
            "key": r["key"],
            "bpm": r["bpm"],
            "report": {
                "key": r["key"], "bpm": r["bpm"], "mots": p["mots"], "confiance": p["confiance_moyenne"],
                "aVerifier": [{"ligne": l["ligne"], "debut": l["debut"], "texte": l["texte"]} for l in p["lignes_a_verifier"][:20]],
                "dureeS": r["traitement_s"],
                "tons": len(r.get("tons", {})) - len(echecs_tons),
                "tonsAbsents": echecs_tons,
                "instruments": r.get("instruments", {}),
                "lecteur": lecteur_ok,
                "pistes": pistes_ok,
            },
        })
        affichage.terminer(True, "karaoké publié")
        return 0
    except Exception as e:
        affichage.terminer(False, str(e)[:200])
        traceback.print_exc()
        try:
            appel(job, {"action": "fail", "error": str(e)})
        except Exception:
            pass
        return 1


def main() -> int:
    if len(sys.argv) not in (2, 3) or not TOKEN:
        print("Usage : KARAOKE_WORKER_TOKEN=… python worker.py <demande> [nom de l'ordinateur qui la prend]")
        return 2
    return executer(sys.argv[1], prise_par=sys.argv[2] if len(sys.argv) == 3 else "")


if __name__ == "__main__":
    sys.exit(main())
