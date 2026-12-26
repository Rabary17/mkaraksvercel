"""
Affichage de l'avancement dans la console du programme (agent.bat) : une ligne par étape, avec une barre globale,
une barre pour les étapes qui comptent leurs éléments (« ton +3 prêt (5/16) ») et le temps écoulé, rafraîchi chaque
seconde. Hors console (GitHub Actions, sortie redirigée), on se contente d'une ligne par message.
"""
from __future__ import annotations

import re
import sys
import threading
import time

ETAPES = 7  # 6 étapes de fabrication + la publication
LARGEUR = 24


def _barre(part: float, largeur: int = LARGEUR) -> str:
    plein = max(0, min(largeur, round(part * largeur)))
    return "█" * plein + "░" * (largeur - plein)


def _duree(s: float) -> str:
    return f"{int(s) // 60:02d}:{int(s) % 60:02d}"


class Progression:
    def __init__(self) -> None:
        self.console = sys.stdout.isatty()
        self.debut = time.time()
        self.etape = 0
        self.titre = ""
        self.debut_etape = time.time()
        self.sous: tuple[int, int] | None = None
        self.silence = False  # une autre barre (celle de la séparation) occupe la ligne : on ne la réécrit pas
        self._verrou = threading.Lock()
        self._fin = threading.Event()
        if self.console:
            threading.Thread(target=self._tic, daemon=True).start()

    def _ligne(self) -> str:
        part = (self.etape - 1 + (self.sous[0] / self.sous[1] if self.sous and self.sous[1] else 0)) / ETAPES if self.etape else 0
        detail = f" {_barre(self.sous[0] / self.sous[1], 12)} {self.sous[0]}/{self.sous[1]}" if self.sous and self.sous[1] else ""
        return f"{_barre(part)} {round(part * 100):3d} %  étape {self.etape}/{ETAPES}  {self.titre}{detail}  {_duree(time.time() - self.debut_etape)} (total {_duree(time.time() - self.debut)})"

    def _ecrire(self, fin: str = "") -> None:
        ligne = self._ligne()
        sys.stdout.write("\r" + ligne[:118].ljust(118) + fin)
        sys.stdout.flush()

    def _tic(self) -> None:
        while not self._fin.wait(1):
            with self._verrou:
                if self.etape and not self.silence:
                    self._ecrire()

    def message(self, texte: str) -> None:
        """Reçoit chaque message du traitement : « [3/6] Calage… », « ton +3 prêt (5/16) », « Publication (2/16)… »."""
        if not self.console:
            print(texte, flush=True)
            return
        with self._verrou:
            propre = texte.strip()
            m = re.match(r"\[(\d+)/\d+\]\s*(.*)", propre)
            publication = propre.startswith(("Publication", "Enregistrement"))
            sous = re.search(r"\((\d+)/(\d+)\)", propre)
            if m or (publication and self.etape != ETAPES):
                if self.etape:
                    self.sous = None if not self.sous else (self.sous[1], self.sous[1])
                    self._ecrire("\n")  # l'étape précédente reste affichée, terminée
                self.etape = int(m.group(1)) if m else ETAPES
                self.titre = (m.group(2) if m else "Publication sur le site").rstrip("…. ")[:46]
                self.debut_etape = time.time()
                self.sous = None
                self.silence = "Séparation" in self.titre
                if self.silence:
                    sys.stdout.write(self._ligne()[:118] + "\n")  # la barre de la séparation s'écrit dessous
                    sys.stdout.flush()
            elif self.silence and "séparation" not in propre.lower():
                self.silence = False
            if sous and not m:
                self.sous = (int(sous.group(1)), int(sous.group(2)))
            elif not m and not publication and propre:
                # information ponctuelle (décompte, basse, instruments trouvés…) : sur sa propre ligne
                sys.stdout.write("\r" + " " * 118 + "\r    " + propre[:112] + "\n")
            if "séparation guitare" in propre.lower():
                self.silence = True
            if not self.silence:
                self._ecrire()

    def terminer(self, ok: bool, detail: str = "") -> None:
        self._fin.set()
        if not self.console:
            return
        with self._verrou:
            if ok:
                self.etape, self.sous = ETAPES, (1, 1)
                self._ecrire("\n")
            else:
                sys.stdout.write("\n")
            print(("✔ Terminé" if ok else "✘ Échec") + f" en {_duree(time.time() - self.debut)}" + (f" — {detail}" if detail else ""), flush=True)
