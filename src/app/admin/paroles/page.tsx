"use client";
import { useRef, useState } from "react";
import { Notice, PageTitle, api } from "@/components/admin/ui";

interface Batch {
  scanned: number;
  changed: number;
  removedLines: number;
  cursor: string | null;
  examples: { id: string; title: string; before: string; after: string }[];
}

const strip = (h: string) =>
  h.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Nettoyage des paroles de tout le catalogue, par lots de 300.
 * « Aperçu » ne modifie rien ; « Nettoyer » écrit (l'original reste stocké).
 */
export default function LyricsCleanAdmin() {
  const [running, setRunning] = useState<"preview" | "apply" | null>(null);
  const [stats, setStats] = useState({ scanned: 0, changed: 0, removedLines: 0 });
  const [examples, setExamples] = useState<Batch["examples"]>([]);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  async function run(mode: "preview" | "apply", force = false) {
    stop.current = false;
    setRunning(mode);
    setError(null);
    setDone(null);
    setStats({ scanned: 0, changed: 0, removedLines: 0 });
    setExamples([]);
    let cursor: string | null | undefined = undefined;
    const acc = { scanned: 0, changed: 0, removedLines: 0 };
    try {
      do {
        const r: Batch = await api<Batch>("/api/admin/clean-lyrics", { method: "POST", json: { cursor, dryRun: mode === "preview", force } });
        acc.scanned += r.scanned;
        acc.changed += r.changed;
        acc.removedLines += r.removedLines;
        setStats({ ...acc });
        setExamples((e) => (e.length < 8 ? [...e, ...r.examples].slice(0, 8) : e));
        cursor = r.cursor;
        // L'aperçu s'arrête après 1 500 titres : assez pour juger.
        if (mode === "preview" && acc.scanned >= 1500) break;
      } while (cursor && !stop.current);
      setDone(mode === "preview" ? "Aperçu terminé : rien n'a été modifié." : stop.current ? "Interrompu." : "Nettoyage terminé : le site affiche les paroles propres.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title="Nettoyage des paroles"
        sub="Retire la source (serasera), les consignes d'IA, les crédits, les repères (Couplet 1, Refrain, Ref, Fiv, 1., 2)…) et les répétitions (x2, bis). Garde le texte en strophes."
      />
      <Notice>
        L’import WordPress nettoie déjà les paroles. Ce bouton sert à repasser le nettoyage sur tout le catalogue (par exemple après une amélioration des règles). L’original
        de chaque texte est conservé en base.
      </Notice>
      <div className="flex flex-wrap gap-3">
        <button disabled={!!running} onClick={() => run("preview", true)} className="btn-outline">
          {running === "preview" ? "Aperçu…" : "Aperçu (sans modifier)"}
        </button>
        <button
          disabled={!!running}
          onClick={() => confirm("Nettoyer les paroles de tout le catalogue ?") && run("apply", true)}
          className="btn-primary"
        >
          {running === "apply" ? "Nettoyage…" : "Nettoyer tout le catalogue"}
        </button>
        {running && (
          <button onClick={() => (stop.current = true)} className="btn-outline">
            Arrêter
          </button>
        )}
      </div>

      {stats.scanned > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            ["Titres lus", stats.scanned],
            ["Titres modifiés", stats.changed],
            ["Lignes retirées", stats.removedLines],
          ].map(([l, v]) => (
            <div key={l} className="card p-4">
              <p className="font-display text-2xl font-extrabold tabular-nums">{Number(v).toLocaleString("fr-FR")}</p>
              <p className="text-sm font-bold text-muted">{l}</p>
            </div>
          ))}
        </div>
      )}
      {done && <Notice kind="ok">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {examples.map((e) => (
        <section key={e.id} className="card overflow-hidden">
          <h3 className="border-b border-sand px-5 py-3 font-bold">
            {e.title} <span className="text-sm font-semibold text-muted">#{e.id}</span>
          </h3>
          <div className="grid md:grid-cols-2">
            <pre className="max-h-72 overflow-auto bg-pink/5 p-4 text-xs whitespace-pre-wrap">{strip(e.before)}</pre>
            <pre className="max-h-72 overflow-auto bg-teal/5 p-4 text-xs whitespace-pre-wrap">{e.after}</pre>
          </div>
        </section>
      ))}
    </div>
  );
}
