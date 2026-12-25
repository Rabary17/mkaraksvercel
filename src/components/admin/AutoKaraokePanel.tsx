"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice, Spinner, api, fmtDate } from "@/components/admin/ui";

type Runner = "pc" | "github";
interface Agent {
  seenAt: number;
  name: string;
  busy: boolean;
  capable: boolean;
  online: boolean;
}

interface Job {
  id: string;
  status: "to_download" | "downloading" | "queued" | "processing" | "done" | "failed";
  youtubeUrl?: string;
  runner?: "pc" | "github";
  step?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  report?: { key?: string; bpm?: string; mots?: number; confiance?: number; aVerifier?: { ligne: number; debut: number; texte: string }[]; dureeS?: number; tons?: number; tonsAbsents?: number[]; instruments?: Record<string, string>; lecteur?: string[]; pistes?: string[] };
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

const INSTRUMENTS_FR: Record<string, string> = { voice: "voix", guitar: "guitare", piano: "piano", bass: "basse", drums: "batterie", other: "autres", erreur: "erreur" };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Création automatique : on dépose la chanson complète et le texte, le traitement (voix retirée, paroles calées,
 * accords, tons, notes) tourne sur l'ordinateur de l'administrateur (programme agent.py) ou sur GitHub Actions,
 * au choix, et revient tout seul sur la fiche.
 */
export function AutoKaraokePanel({ songId, lyricsHtml, onFinished }: { songId: number; lyricsHtml?: string; onFinished: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"youtube" | "fichier">("youtube");
  const [youtube, setYoutube] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [paroles, setParoles] = useState("");
  const [chords, setChords] = useState("");
  const [archive, setArchive] = useState(true); // « tout enregistrer » : garder aussi la piste de chaque instrument
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [configured, setConfigured] = useState(true);
  const [missing, setMissing] = useState<string[]>([]);
  const [runner, setRunnerState] = useState<Runner>("github");
  const [githubReady, setGithubReady] = useState(true);
  const [agent, setAgent] = useState<Agent | null>(null);
  const seenDone = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ configured: boolean; missing?: string[]; runner?: Runner; githubReady?: boolean; agent?: Agent | null; job: Job | null }>(`/api/admin/karaoke?songId=${songId}`);
      setConfigured(r.configured);
      setRunnerState(r.runner ?? "github");
      setGithubReady(r.githubReady ?? true);
      setAgent(r.agent ?? null);
      setMissing(r.missing ?? []);
      setJob(r.job);
      return r.job;
    } catch {
      return null;
    }
  }, [songId]);

  useEffect(() => {
    void refresh().then((j) => (seenDone.current = j?.status === "done" ? j.id : null));
  }, [refresh]);

  const waitingPc = job?.status === "to_download" || job?.status === "downloading";
  const waitingLocal = job?.status === "queued" && job.runner === "pc"; // prête, attend le programme de l'ordinateur
  const running = waitingPc || job?.status === "queued" || job?.status === "processing";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [running, refresh]);

  // Réglé sur « Mon ordinateur » : on surveille l'arrivée du programme (pastille en ligne / hors ligne).
  useEffect(() => {
    if (runner !== "pc" || running) return;
    const t = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(t);
  }, [runner, running, refresh]);

  // À la fin d'un traitement suivi ici, on recharge la fiche (fichiers, tonalité, BPM).
  useEffect(() => {
    if (job?.status === "done" && seenDone.current !== job.id) {
      seenDone.current = job.id;
      onFinished();
    }
  }, [job, onFinished]);

  async function start() {
    setError(null);
    if (mode === "youtube") {
      try {
        setBusy("Enregistrement de la demande…");
        const r = await api<{ job: Job }>("/api/admin/karaoke", { method: "POST", json: { action: "start", songId, youtubeUrl: youtube, paroles, chords, archive } });
        setJob(r.job);
        setYoutube("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erreur");
      } finally {
        setBusy(null);
      }
      return;
    }
    if (!file) return;
    try {
      setBusy("Envoi de la chanson… 0 %");
      const { uploadUrl, path } = await api<{ uploadUrl: string; path: string }>("/api/admin/karaoke", {
        method: "POST",
        json: { action: "upload", songId, filename: file.name, contentType: file.type || "application/octet-stream" },
      });
      await put(uploadUrl, file, (p) => setBusy(`Envoi de la chanson… ${Math.round(p * 100)} %`));
      setBusy("Lancement du traitement…");
      const r = await api<{ job: Job }>("/api/admin/karaoke", { method: "POST", json: { action: "start", songId, sourcePath: path, paroles, chords, archive } });
      setJob(r.job);
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(null);
    }
  }

  async function chooseRunner(v: Runner) {
    setError(null);
    setRunnerState(v);
    try {
      await api("/api/admin/karaoke", { method: "POST", json: { action: "runner", runner: v } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
    void refresh();
  }

  async function moveToGithub() {
    if (!job) return;
    try {
      await api("/api/admin/karaoke", { method: "POST", json: { action: "move", jobId: job.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
    void refresh();
  }

  async function cancel() {
    if (!job) return;
    try {
      await api("/api/admin/karaoke", { method: "POST", json: { action: "cancel", jobId: job.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
    void refresh();
  }

  const stuck = running && !waitingPc && !waitingLocal && Date.now() - (job?.updatedAt ?? 0) > 45 * 60_000;
  const ready = mode === "youtube" ? youtube.trim().length > 10 : Boolean(file);
  const lines = paroles.split("\n").filter((l) => l.trim()).length;

  return (
    <section className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="h-section">Créer le karaoké automatiquement</h2>
        {job && (
          <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${job.status === "done" ? "bg-teal text-white" : job.status === "failed" ? "bg-pink/15 text-pink-deep" : "bg-sand"}`}>
            {job.status === "done" ? "Terminé" : job.status === "failed" ? "Échec" : job.status === "queued" || job.status === "to_download" ? "En attente" : "En cours"}
          </span>
        )}
      </div>
      <p className="text-sm text-muted">
        Donne le lien YouTube de la chanson (ou dépose son fichier) et colle ses paroles : la voix est retirée, les paroles sont calées mot à mot, les accords, la tonalité et le tempo sont détectés,
        puis le décompte, les 16 tons et les notes des instruments sont fabriqués. Compte 30 à 60 minutes selon la machine ; tu peux fermer cette page.
      </p>
      {/* Où se fait le traitement */}
      <div className="rounded-2xl bg-sand/60 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-bold">Traitement sur</span>
          <div className="flex rounded-full bg-white p-1" role="radiogroup" aria-label="Lieu du traitement">
            {(
              [
                ["pc", "Mon ordinateur", "computer"],
                ["github", "GitHub", "cloud"],
              ] as const
            ).map(([v, label, icon]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={runner === v}
                onClick={() => runner !== v && void chooseRunner(v)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold ${runner === v ? "bg-ink text-white" : "text-muted"}`}
              >
                <Icon name={icon} size={18} /> {label}
              </button>
            ))}
          </div>
          <span className="flex items-center gap-1.5 text-sm">
            <span className={`inline-block size-2.5 rounded-full ${agent?.online ? "bg-teal" : "bg-line"}`} />
            {agent?.online
              ? `Programme de l’ordinateur en ligne (${agent.name})${agent.busy ? ", occupé" : ""}${agent.capable ? "" : " — YouTube seulement : outils de traitement manquants"}`
              : agent
                ? `Programme de l’ordinateur hors ligne (vu le ${fmtDate(agent.seenAt)})`
                : "Programme de l’ordinateur jamais vu"}
          </span>
        </div>
        {runner === "pc" && !agent?.online && (
          <p className="mt-2 text-sm text-muted">
            Sur l’ordinateur, lance <code className="rounded bg-white px-1.5 py-0.5">scripts/karaoke/agent.bat</code> (double-clic) et laisse la fenêtre ouverte : les demandes
            attendent tant qu’il n’est pas lancé.
          </p>
        )}
        {runner === "pc" && agent?.online && !agent.capable && (
          <p className="mt-2 text-sm text-pink-deep">Ce programme ne peut pas traiter : relance-le avec agent.bat, qui installe les outils nécessaires.</p>
        )}
      </div>
      {!configured && <Notice>
          Le site ne voit pas encore {missing.length > 1 ? "ces variables" : "cette variable"} : <strong>{missing.join(", ") || "configuration du traitement"}</strong>. Ajoute-{missing.length > 1 ? "les" : "la"} dans Vercel (Settings → Environment Variables, en Production), puis <strong>redéploie</strong> : un déploiement déjà en ligne ne lit pas les variables ajoutées après coup.
        </Notice>}

      {running && (
        <Notice>
          <span className="flex items-center gap-3">
            <Spinner />{" "}
            {job?.status === "to_download"
              ? "En attente du programme YouTube sur ton PC…"
              : (job?.step ?? (job?.runner === "pc" ? "En attente du programme sur l’ordinateur…" : "En attente du démarrage sur GitHub…"))}{" "}
            · lancé le {fmtDate(job?.createdAt)}
          </span>
          {job?.status === "to_download" && (
            <span className="mt-2 block text-sm font-normal">
              Sur ton PC, lance <code className="rounded bg-sand px-1.5 py-0.5">scripts/karaoke/agent.bat</code> (voir « Karaoké automatique » dans MISE-EN-PROD.md). Le lien est :{" "}
              <span className="break-all">{job.youtubeUrl}</span>
            </span>
          )}
          {waitingLocal && (
            <span className="mt-2 block text-sm font-normal">
              {agent?.online ? "Le programme de l’ordinateur va la prendre dans quelques secondes." : "Le programme de l’ordinateur n’est pas lancé : la demande attend."}{" "}
              {githubReady && (
                <button type="button" onClick={moveToGithub} className="ml-1 rounded-full bg-sand px-3 py-1.5 text-xs font-bold hover:bg-line">
                  L’envoyer à GitHub à la place
                </button>
              )}
            </span>
          )}
          {(waitingPc || waitingLocal) && (
            <button type="button" onClick={cancel} className="mt-2 rounded-full bg-sand px-3 py-1.5 text-xs font-bold hover:bg-line">
              Annuler cette demande
            </button>
          )}
          {stuck && <span className="mt-1 block text-sm">Aucune nouvelle depuis 45 min : le traitement a sans doute échoué. Tu peux le relancer.</span>}
        </Notice>
      )}
      {job?.status === "failed" && <Notice kind="error">Le traitement du {fmtDate(job.createdAt)} a échoué : {job.error || "raison inconnue"}</Notice>}
      {job?.status === "done" && job.report && (
        <Notice kind="ok">
          Karaoké créé le {fmtDate(job.updatedAt)} : {job.report.key}, {job.report.bpm} BPM, {job.report.mots} mots calés.
          {job.report.tons !== undefined && (
            <span className="block text-sm font-normal">
              Versions par ton : {job.report.tons}/16
              {job.report.tonsAbsents?.length ? ` (manquent : ${job.report.tonsAbsents.map((n) => (n > 0 ? `+${n}` : n)).join(", ")})` : ""}.
            </span>
          )}
          {job.report.instruments && Object.keys(job.report.instruments).length > 0 && (
            <span className="block text-sm font-normal">
              Notes (mode musicien) : {Object.entries(job.report.instruments).map(([k, v]) => `${INSTRUMENTS_FR[k] ?? k} ${v}`).join(" · ")}.
            </span>
          )}
          {job.report.lecteur !== undefined && (
            <span className="block text-sm font-normal">
              Pistes du lecteur (mode musicien) : {job.report.lecteur.length ? job.report.lecteur.map((k) => INSTRUMENTS_FR[k] ?? k).join(", ") : "aucune"}.
              {job.report.pistes?.length ? ` Pistes d’origine archivées : ${job.report.pistes.length}.` : ""}
            </span>
          )}
          {job.report.aVerifier?.length ? (
            <span className="mt-1 block text-sm font-normal">
              À écouter en priorité : {job.report.aVerifier.slice(0, 8).map((l) => `${mmss(l.debut)} « ${l.texte.slice(0, 30)} »`).join(" · ")}
            </span>
          ) : null}
        </Notice>
      )}

      {(!running || stuck) && (
        <div className="space-y-4">
          <div className="flex rounded-[28px] bg-sand p-1" role="tablist">
            {(
              [
                ["youtube", "Lien YouTube"],
                ["fichier", "Fichier audio"],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => setMode(key)} className={`h-10 flex-1 rounded-3xl text-sm font-extrabold ${mode === key ? "bg-ink text-white" : ""}`}>
                {label}
              </button>
            ))}
          </div>
          {mode === "youtube" ? (
            <div>
              <label className="field-label" htmlFor="auto-youtube">Lien de la vidéo YouTube</label>
              <input id="auto-youtube" type="url" value={youtube} onChange={(e) => setYoutube(e.target.value)} className="field" placeholder="https://www.youtube.com/watch?v=…" />
              <p className="mt-1 text-xs text-muted">
                YouTube refuse les téléchargements faits depuis un serveur : l’audio est récupéré par le programme lancé sur ton PC (agent.bat), puis le traitement suit.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => fileInput.current?.click()} className="btn-outline h-11 px-5 text-sm">
                <Icon name="upload_file" size={20} /> {file ? "Changer de fichier" : "Choisir la chanson (MP3…)"}
              </button>
              {file && <span className="text-sm font-semibold break-all">{file.name} · {(file.size / 1e6).toFixed(1)} Mo</span>}
              <input ref={fileInput} type="file" accept=".mp3,.m4a,.aac,.wav,.ogg,.flac,.opus,audio/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          )}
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
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} className="mt-1 size-4" />
            <span>
              <strong>Tout enregistrer</strong> : garder aussi, en plus des pistes du lecteur, la piste de chaque instrument en qualité d’origine (FLAC) dans le
              stockage. Environ 150 à 250 Mo par chanson et un envoi plus long ; elles ne sont pas publiées sur le site.
            </span>
          </label>
          <button type="button" disabled={!ready || lines < 2 || Boolean(busy)} onClick={start} className="btn-primary disabled:opacity-50">
            {busy ?? (mode === "youtube" ? "Envoyer la demande" : "Créer le karaoké")}
          </button>
        </div>
      )}
    </section>
  );
}
