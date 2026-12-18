"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Icon } from "@/components/ui/Icon";
import { APP_BUILD, CURRENT_VERSION, type VersionInfo } from "@/lib/version";

/**
 * Mises à jour de l'application (PWA et navigateur).
 *
 *  - Le service worker d'une nouvelle version s'installe en arrière-plan puis ATTEND :
 *    rien ne change tant que l'utilisateur n'a pas accepté (ou fermé toutes les fenêtres).
 *  - On propose alors « Mettre à jour » ; l'app ne recharge qu'une fois la nouvelle version
 *    active, donc jamais sur un mélange d'ancien et de nouveau code.
 *  - Les titres téléchargés (cache "mkaraks-media" + IndexedDB) ne sont pas touchés.
 */
type Status = "idle" | "checking" | "uptodate" | "available" | "updating" | "offline";

type Ctx = {
  current: VersionInfo;
  /** Version en ligne, quand elle est connue et différente. */
  latest: VersionInfo | null;
  status: Status;
  check: () => Promise<void>;
  apply: () => void;
};

const UpdateCtx = createContext<Ctx>({
  current: CURRENT_VERSION,
  latest: null,
  status: "idle",
  check: async () => {},
  apply: () => {},
});
export const useAppUpdate = () => useContext(UpdateCtx);

const CHECK_EVERY = 30 * 60 * 1000;
const MIN_GAP = 60 * 1000;
const DISMISS_KEY = "mk-update-dismissed";
const ENABLED = process.env.NODE_ENV === "production";

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("idle");
  const [latest, setLatest] = useState<VersionInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const reg = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheck = useRef(0);
  const asked = useRef(false); // cette fenêtre a demandé la mise à jour
  const { status: playerStatus } = usePlayer();

  const markAvailable = useCallback(() => setStatus((s) => (s === "updating" ? s : "available")), []);

  /** Compare avec la version en ligne et demande au navigateur de revérifier le service worker. */
  const check = useCallback(async (manual = false) => {
    if (!ENABLED) return;
    const now = Date.now();
    if (!manual && now - lastCheck.current < MIN_GAP) return;
    lastCheck.current = now;
    if (manual) setStatus((s) => (s === "available" || s === "updating" ? s : "checking"));
    let found = false;
    let reached = false;
    try {
      const r = await fetch("/api/version", { cache: "no-store" });
      if (r.ok) {
        const online = (await r.json()) as VersionInfo;
        reached = true;
        if (online.build && online.build !== APP_BUILD) {
          setLatest(online);
          found = true;
        }
      }
    } catch {
      /* hors ligne : on garde la version installée */
    }
    try {
      await reg.current?.update();
      if (reg.current?.waiting && navigator.serviceWorker.controller) found = true;
    } catch {
      /* sw.js injoignable */
    }
    if (found) markAvailable();
    else if (manual) setStatus((s) => (s === "available" || s === "updating" ? s : reached ? "uptodate" : "offline"));
  }, [markAvailable]);

  useEffect(() => {
    if (!ENABLED) return;
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {}
    const sw = "serviceWorker" in navigator ? navigator.serviceWorker : null;
    const hadController = !!sw?.controller;

    const watch = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const onState = () => {
        // "installed" avec un contrôleur déjà en place = nouvelle version prête, en attente.
        if (worker.state === "installed" && sw?.controller) markAvailable();
      };
      worker.addEventListener("statechange", onState);
      onState();
    };

    const onControllerChange = () => {
      if (!hadController) return; // première installation : rien à recharger
      if (asked.current) window.location.reload();
      else markAvailable(); // mise à jour lancée depuis une autre fenêtre : on propose, on ne coupe rien
    };

    if (sw) {
      sw.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((r) => {
          reg.current = r;
          if (r.waiting && sw.controller) markAvailable();
          watch(r.installing);
          r.addEventListener("updatefound", () => watch(r.installing));
          void check();
        })
        .catch(() => void check());
      sw.addEventListener("controllerchange", onControllerChange);
    } else {
      void check();
    }

    const onVisible = () => document.visibilityState === "visible" && void check();
    const onOnline = () => void check();
    const timer = window.setInterval(() => document.visibilityState === "visible" && void check(), CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      sw?.removeEventListener("controllerchange", onControllerChange);
    };
  }, [check, markAvailable]);

  const apply = useCallback(() => {
    asked.current = true;
    setStatus("updating");
    const waiting = reg.current?.waiting;
    if (waiting) {
      waiting.postMessage({ type: "SKIP_WAITING" }); // le rechargement suit "controllerchange"
      window.setTimeout(() => window.location.reload(), 8000); // filet de sécurité
    } else {
      window.location.reload();
    }
  }, []);

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  };

  const singing = playerStatus === "playing" || playerStatus === "loading";
  const show = (status === "available" && !dismissed) || status === "updating";

  return (
    <UpdateCtx.Provider value={{ current: CURRENT_VERSION, latest, status, check: () => check(true), apply }}>
      {children}
      {show && (
        <div
          role="status"
          aria-live="polite"
          className="anim-rise fixed inset-x-3 top-[calc(12px+env(safe-area-inset-top))] z-[55] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-xl"
        >
          <Icon name="system_update" filled size={26} className="shrink-0 text-yellow" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">
              {status === "updating" ? "Mise à jour en cours…" : "Nouvelle version disponible"}
              {latest && status !== "updating" ? ` · v${latest.version}` : ""}
            </p>
            <p className="text-xs text-white/70">
              {singing ? "Termine ta chanson, puis mets à jour." : "Tes titres téléchargés sont conservés."}
            </p>
          </div>
          {status === "available" && (
            <>
              <button type="button" onClick={dismiss} className="shrink-0 rounded-full px-2 py-2 text-xs font-bold text-white/70 hover:text-white">
                Plus tard
              </button>
              <button type="button" onClick={apply} className="shrink-0 rounded-full bg-pink px-4 py-2 text-sm font-bold text-white">
                Mettre à jour
              </button>
            </>
          )}
        </div>
      )}
    </UpdateCtx.Provider>
  );
}
