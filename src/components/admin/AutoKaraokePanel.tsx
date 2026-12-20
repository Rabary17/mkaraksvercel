"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice, Spinner, api, fmtDate } from "@/components/admin/ui";

interface Job {
  id: string;
  status: "queued" | "processing" | "done" | "failed";
  step?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  report?: { key?: string; bpm?: string; mots?: number; confiance?: number; aVerifier?: { ligne: number; debut: number; texte: string }[]; dureeS?: number };
}

function put(url: string, file: File, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    let sent = 0;
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((sent = e.loaded / e.total));
    xhr.upload.onload = () => (sent = 1);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Dépôt refusé par le bucket (${xhr.status}).`)));
    xhr.onerror = () => (sent >= 0.999 ? resolve() : reject(new Error("Dépôt interrompu (connexion ?). Réessaie.")));
    xhr.send(file);
  });
}

/** Paroles de la fiche (HTML) → texte, une ligne chantée par ligne. */
function htmlToText(html: string) {
  const el = document.createElement("div");
  el.innerHTML = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n\n");
  return (el.textContent ?? "").trim();
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Création automatique : on dépose la chanson complète et le texte, le traitement (voix retirée,
 * paroles calées, accords) tourne sur GitHub Actions et revient tout seul sur la fiche.
 */
export function AutoKaraokePanel({ songId, lyricsHtml, onFinished }: { songId: number; lyricsHtml?: string; onFinished: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [paroles, setParoles] = useState("");
  const [chords, setChords] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [configured, setConfigured] = useState(true);
  const seenDone = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ configured: boolean; job: Job | null }>(`/api/admin/karaoke?songId=${songId}`);
      setConfigured(r.configured);
      setJob(r.job);
      return r.job;
    } catch {
      return null;
    }
  }, [songId]);

  useEffect(() => {
    void refresh().then((j) => (seenDone.current = j?.status === "done" ? j.id : null));
  }, [refresh]);

  const running = job?.status === "queued" || job?.status === "processing";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [running, refresh]);

  // À la fin d'un traitement suivi ici, on recharge la fiche (fichiers, tonalité, BPM).
  useEffect(() => {
    if (job?.status === "done" && seenDone.current !== job.id) {
      seenDone.current = job.id;
      onFinished();
    }
  }, [job, onFinished]);

  async function start() {
    if (!file) return;
    setError(null);
    try {
      setBusy("Envoi de la chanson… 0 %");
      const { uploadUrl, path } = await api<{ uploadUrl: string; path: string }>("/api/admin/karaoke", {
        method: "POST",
        json: { action: "upload", songId, filename: file.name, contentType: file.type || "application/octet-stream" },
      });
      await put(uploadUrl, file, (p) => setBusy(`Envoi de la chanson… ${Math.round(p * 100)} %`));
      setBusy("Lancement du traitement…");
      const r = await api<{ job: Job }>("/api/admin/karaoke", { method: "POST", json: { action: "start", songId, sourcePath: path, paroles, chords } });
      setJob(r.job);
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(null);
    }
  }

  const stuck = running && Date.now() - (job?.updatedAt ?? 0) > 45 * 60_000;
  const lines = paroles.split("\n").filter((l) => l.trim()).length;

  return (
    <section className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="h-section">Créer le karaoké automatiquement</h2>
        {job && (
          <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${job.status === "done" ? "bg-teal text-white" : job.status === "failed" ? "bg-pink/15 text-pink-deep" : "bg-sand"}`}>
            {job.status === "done" ? "Terminé" : job.status === "failed" ? "Échec" : job.status === "queued" ? "En attente" : "En cours"}
          </span>
        )}
      </div>
      <p className="text-sm text-muted">
        Dépose la chanson complète et colle ses paroles : la voix est retirée, les paroles sont calées mot à mot, les accords, la tonalité et le tempo sont détectés.
        Compte une dizaine de minutes ; tu peux fermer cette page.
      </p>
      {!configured && <Notice>Traitement automatique pas encore configuré : voir « Karaoké automatique » dans MISE-EN-PROD.md.</Notice>}

      {running && (
        <Notice>
          <span className="flex items-center gap-3">
            <Spinner /> {job?.step ?? "En attente du démarrage sur GitHub…"} · lancé le {fmtDate(job?.createdAt)}
          </span>
          {stuck && <span className="mt-1 block text-sm">Aucune nouvelle depuis 45 min : le traitement a sans doute échoué. Tu peux le relancer.</span>}
        </Notice>
      )}
      {job?.status === "failed" && <Notice kind="error">Le traitement du {fmtDate(job.createdAt)} a échoué : {job.error || "raison inconnue"}</Notice>}
      {job?.status === "done" && job.report && (
        <Notice kind="ok">
          Karaoké créé le {fmtDate(job.updatedAt)} : {job.report.key}, {job.report.bpm} BPM, {job.report.mots} mots calés.
          {job.report.aVerifier?.length ? (
            <span className="mt-1 block text-sm font-normal">
              À écouter en priorité : {job.report.aVerifier.slice(0, 8).map((l) => `${mmss(l.debut)} « ${l.texte.slice(0, 30)} »`).join(" · ")}
            </span>
          ) : null}
        </Notice>
      )}

      {(!running || stuck) && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => fileInput.current?.click()} className="btn-outline h-11 px-5 text-sm">
              <Icon name="upload_file" size={20} /> {file ? "Changer de fichier" : "Choisir la chanson (MP3…)"}
            </button>
            {file && <span className="text-sm font-semibold break-all">{file.name} · {(file.size / 1e6).toFixed(1)} Mo</span>}
            <input ref={fileInput} type="file" accept=".mp3,.m4a,.aac,.wav,.ogg,.flac,.opus,audio/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div>
            <label className="field-label" htmlFor="auto-paroles">Paroles à caler</label>
            <textarea id="auto-paroles" rows={10} value={paroles} onChange={(e) => setParoles(e.target.value)} className="field h-auto py-3 font-mono text-sm"
              placeholder={"Une ligne chantée par ligne.\nUn refrain chanté trois fois doit être écrit trois fois."} />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">{lines} ligne{lines > 1 ? "s" : ""}. Les titres « Refrain », « Couplet 1 », « (x2) » sont ignorés.</p>
              {lyricsHtml && (
                <button type="button" onClick={() => setParoles(htmlToText(lyricsHtml))} className="rounded-full bg-sand px-3 py-1.5 text-xs font-bold hover:bg-line">
                  Reprendre les paroles de la fiche
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="auto-chords">Accords (JSON, facultatif)</label>
            <textarea id="auto-chords" rows={3} value={chords} onChange={(e) => setChords(e.target.value)} className="field h-auto py-3 font-mono text-xs"
              placeholder={'[{"start": 0.73, "end": 2.25, "chord_majmin": "D:maj"}, …]  — vide : accords détectés automatiquement'} />
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          <button type="button" disabled={!file || lines < 2 || Boolean(busy)} onClick={start} className="btn-primary disabled:opacity-50">
            {busy ?? "Créer le karaoké"}
          </button>
        </div>
      )}
    </section>
  );
}
