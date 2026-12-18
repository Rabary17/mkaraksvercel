"use client";
import { useRef, useState } from "react";
import { Notice, PageTitle, api } from "@/components/admin/ui";

interface PageResult {
  page: number;
  totalPages: number;
  read: number;
  written: number;
}

/**
 * Import unique du catalogue WordPress → Firestore, page par page depuis le
 * navigateur (chaque appel reste sous la limite de durée d'une fonction Vercel).
 * Relançable sans risque : les fiches modifiées dans /admin ne sont pas écrasées.
 */
export default function ImportAdmin() {
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ what: string; page: number; total: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  async function runPhase(what: "artists" | "songs", from = 1) {
    let page = from;
    let total = Infinity;
    let written = 0;
    while (page <= total && !stop.current) {
      let r: PageResult | null = null;
      for (let attempt = 1; attempt <= 3 && !r; attempt++) {
        try {
          r = await api<PageResult>("/api/admin/import", { method: "POST", json: { what, page } });
        } catch (e) {
          if (attempt === 3) throw new Error(`${what} page ${page} : ${e instanceof Error ? e.message : e}`);
          await new Promise((res) => setTimeout(res, 1500 * attempt));
        }
      }
      total = r!.totalPages;
      written += r!.written;
      setProgress({ what, page, total });
      if (r!.read === 0) break;
      page++;
    }
    setLog((l) => [...l, `${what === "songs" ? "Chansons" : "Artistes"} : ${written.toLocaleString("fr-FR")} écrits.`]);
  }

  async function start() {
    stop.current = false;
    setRunning(true);
    setError(null);
    setLog([]);
    try {
      await runPhase("artists");
      await runPhase("songs");
      await api("/api/admin/import", { method: "POST", json: { what: "done" } });
      setLog((l) => [...l, stop.current ? "Interrompu." : "Terminé : le site lit maintenant Firestore."]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setRunning(false);
    }
  }

  const pct = progress ? Math.round((progress.page / Math.max(1, progress.total)) * 100) : 0;

  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title="Import WordPress" sub="À faire une fois, avant d’éteindre WordPress : copie les ~2 400 artistes et ~14 500 titres (paroles, chemins des fichiers) dans Firestore." />
      <Notice>
        Nécessite la variable <code>WP_URL</code> sur Vercel (ex. https://dev.mkaraks.com). Durée : 5 à 10 minutes, garde l’onglet ouvert. Relançable sans
        risque ; les fiches déjà modifiées ici ne sont pas écrasées.
      </Notice>
      <div className="flex gap-3">
        <button onClick={start} disabled={running} className="btn-primary">{running ? "Import en cours…" : "Lancer l’import"}</button>
        {running && (
          <button onClick={() => (stop.current = true)} className="btn-outline">Arrêter</button>
        )}
      </div>
      {progress && (
        <div className="space-y-2">
          <div className="h-3 overflow-hidden rounded-full bg-sand">
            <div className="h-full rounded-full bg-pink transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm font-bold">
            {progress.what === "songs" ? "Chansons" : "Artistes"} : page {progress.page} / {progress.total}
          </p>
        </div>
      )}
      {log.map((l) => (
        <Notice key={l} kind="ok">{l}</Notice>
      ))}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}
