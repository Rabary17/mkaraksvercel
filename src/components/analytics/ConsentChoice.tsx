"use client";
import { useEffect, useState } from "react";
import { CONSENT_EVENT, type Consent, GA_ID, getConsent, setConsent } from "@/lib/client/analytics";

/** Réglages : revenir sur son choix de mesure d'audience. Masqué tant qu'Analytics n'est pas configuré. */
export function ConsentChoice() {
  const [c, setC] = useState<Consent>(null);
  useEffect(() => {
    const sync = () => setC(getConsent());
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);
  if (!GA_ID) return null;
  const chip = (on: boolean) => `h-11 rounded-full px-5 font-bold ${on ? "bg-ink text-white" : "border border-ink"}`;
  return (
    <div className="space-y-3">
      <p className="font-bold">Mesure d’audience (Google Analytics)</p>
      <div className="flex gap-2">
        <button type="button" className={chip(c === "granted")} aria-pressed={c === "granted"} onClick={() => setConsent("granted")}>Acceptée</button>
        <button type="button" className={chip(c === "denied")} aria-pressed={c === "denied"} onClick={() => setConsent("denied")}>Refusée</button>
      </div>
    </div>
  );
}
