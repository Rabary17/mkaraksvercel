"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CONSENT_EVENT, type Consent, GA_ID, getConsent, setConsent, track } from "@/lib/client/analytics";

let loaded = false;

/** Charge gtag.js (une seule fois) ; n'est appelé qu'après accord. */
function loadGa() {
  if (loaded || !GA_ID) return;
  loaded = true;
  window.dataLayer = window.dataLayer ?? [];
  // gtag attend l'objet `arguments` tel quel dans la file.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID);
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
  document.head.appendChild(s);
}

/** Tout bouton ou lien cliqué → `ui_click`, rattaché à la chanson la plus proche (attribut data-song-id). */
function onClick(e: MouseEvent) {
  const el = (e.target as Element | null)?.closest?.("button, a, [role=button]");
  if (!el || location.pathname.startsWith("/admin")) return;
  // Libellé lisible : sans le nom des icônes (« search », « favorite »…) que contient le texte brut.
  const text = () => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll(".material-symbols-rounded, svg").forEach((i) => i.remove());
    return copy.textContent ?? "";
  };
  const label = (el.getAttribute("data-track") || el.getAttribute("aria-label") || text()).replace(/\s+/g, " ").trim().slice(0, 80);
  if (!label) return;
  const song = el.closest<HTMLElement>("[data-song-id]");
  const href = el instanceof HTMLAnchorElement ? el.getAttribute("href") ?? undefined : undefined;
  track("ui_click", {
    label,
    link_url: href?.slice(0, 200),
    page: location.pathname,
    ...(song ? { content_type: "song", content_id: song.dataset.songId, song_id: song.dataset.songId, song_title: song.dataset.songTitle } : {}),
  });
}

export function Analytics() {
  const [consent, setLocal] = useState<Consent | "unknown">("unknown");

  useEffect(() => {
    if (!GA_ID) return;
    const sync = () => {
      const c = getConsent();
      setLocal(c);
      if (c === "granted") {
        loadGa();
        window.gtag?.("consent", "update", { analytics_storage: "granted" });
      } else if (loaded) {
        window.gtag?.("consent", "update", { analytics_storage: "denied" });
      }
    };
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    document.addEventListener("click", onClick, { capture: true, passive: true });
    return () => {
      window.removeEventListener(CONSENT_EVENT, sync);
      document.removeEventListener("click", onClick, { capture: true });
    };
  }, []);

  if (!GA_ID || consent !== null) return null;
  return (
    <div role="dialog" aria-label="Mesure d’audience" className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] mx-auto max-w-xl rounded-2xl bg-white p-4 shadow-xl ring-1 ring-sand md:bottom-6">
      <p className="text-sm">
        <strong>Peut-on compter les visites ?</strong> Avec ton accord, Google Analytics nous aide à savoir quelles chansons plaisent le plus.{" "}
        <Link href="/confidentialite#audience" className="font-bold text-pink">En savoir plus</Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => setConsent("denied")} className="h-11 flex-1 rounded-full bg-sand font-bold">Refuser</button>
        <button type="button" onClick={() => setConsent("granted")} className="h-11 flex-1 rounded-full bg-ink font-bold text-white">Accepter</button>
      </div>
    </div>
  );
}
