import "server-only";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase-admin";

/**
 * Création automatique d'un karaoké : le back-office dépose la chanson complète et le texte, le traitement
 * (scripts/karaoke) tourne soit sur l'ordinateur de l'administrateur (programme agent.py), soit sur GitHub Actions,
 * puis renvoie les fichiers sur la fiche. Le choix se fait au back-office (meta/karaoke).
 * Une demande = un document Firestore `karaokeJobs/{id}`.
 */
export type Runner = "pc" | "github";

export interface KaraokeSettings {
  runner: Runner;
  /** Dernier signe de vie du programme de l'ordinateur (agent.py). */
  agent?: { seenAt: number; name: string; busy: boolean; capable: boolean };
}
/** Le programme de l'ordinateur est « en ligne » s'il a donné signe de vie depuis moins de 3 minutes. */
export const AGENT_ONLINE_MS = 3 * 60_000;

export type JobStatus = "to_download" | "downloading" | "queued" | "processing" | "done" | "failed";

/** Lien YouTube accepté : une vidéo (pas une playlist), adresse normalisée. */
export function parseYoutubeUrl(raw: string): { id: string; url: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] || null;
  else if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (/^\/(shorts|embed|live)\//.test(u.pathname)) id = u.pathname.split("/")[2] || null;
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  return { id, url: `https://www.youtube.com/watch?v=${id}` };
}

export interface JobChord {
  start: number;
  end: number;
  chord_majmin: string;
}

export interface KaraokeJob {
  id: string;
  songId: number;
  sourcePath: string; // sans le préfixe file/ ; vide tant que la vidéo YouTube n'est pas téléchargée
  folder?: string; // dossier de la chanson dans le bucket (avec / final)
  youtubeUrl?: string; // si la chanson vient d'un lien YouTube
  paroles: string;
  chords: string | null; // JSON des accords fournis à la main, sinon détection automatique
  status: JobStatus;
  step?: string;
  error?: string;
  dispatched: boolean;
  /** Où le traitement se fait : sur l'ordinateur de l'administrateur ou sur GitHub (absent : GitHub). */
  runner?: Runner;
  /** Ordinateur qui a pris la demande (traitement local) et nombre de prises : sert à reprendre après une interruption. */
  /** « Tout enregistrer » : garder aussi la piste séparée de chaque instrument. */
  archive?: boolean;
  claimedBy?: string;
  attempts?: number;
  by: string;
  createdAt: number;
  updatedAt: number;
  report?: { key?: string; bpm?: string; mots?: number; confiance?: number; aVerifier?: { ligne: number; debut: number; texte: string }[]; dureeS?: number; tons?: number; tonsAbsents?: number[]; instruments?: Record<string, string>; lecteur?: string[]; pistes?: string[] };
}

const JOBS = "karaokeJobs";

/** Valide et allège le JSON d'accords collé dans le back-office. */
export function parseChords(raw: string): JobChord[] {
  let json: unknown;
  try {
    json = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Accords : ce n'est pas un JSON valide.");
  }
  if (!Array.isArray(json) || json.length === 0) throw new Error("Accords : le JSON doit être une liste non vide.");
  return (json as Partial<JobChord>[]).map((c, i) => {
    if (typeof c.start !== "number" || typeof c.chord_majmin !== "string" || !c.chord_majmin)
      throw new Error(`Accords : l'élément ${i + 1} doit avoir « start » (nombre) et « chord_majmin » (ex. "D:maj").`);
    return { start: c.start, end: typeof c.end === "number" ? c.end : c.start, chord_majmin: c.chord_majmin };
  });
}

export async function createJob(input: Pick<KaraokeJob, "songId" | "sourcePath" | "paroles" | "chords" | "by"> & { folder: string; youtubeUrl?: string; runner: Runner; archive?: boolean }): Promise<KaraokeJob> {
  const now = Date.now();
  const id = `${input.songId}-${now.toString(36)}`;
  const { youtubeUrl, ...rest } = input;
  // Firestore refuse les valeurs « undefined » : le lien n'est écrit que s'il existe.
  const job: KaraokeJob = { id, ...rest, ...(youtubeUrl ? { youtubeUrl } : {}), status: youtubeUrl ? "to_download" : "queued", dispatched: false, createdAt: now, updatedAt: now };
  await adminDb.collection(JOBS).doc(id).set(job);
  return job;
}

const SETTINGS = () => adminDb.collection("meta").doc("karaoke");

export async function getKaraokeSettings(): Promise<KaraokeSettings> {
  const d = (await SETTINGS().get()).data() as Partial<KaraokeSettings> | undefined;
  return { runner: d?.runner === "pc" ? "pc" : "github", agent: d?.agent };
}

export async function setRunner(runner: Runner, by: string): Promise<void> {
  await SETTINGS().set({ runner, runnerBy: by, runnerAt: Date.now() }, { merge: true });
}

/** Signe de vie du programme de l'ordinateur. Écrit au plus une fois par minute (quota d'écritures), sauf changement d'état. */
export async function agentHeartbeat(current: KaraokeSettings, info: { name: string; busy: boolean; capable: boolean }): Promise<void> {
  const a = current.agent;
  if (a && Date.now() - a.seenAt < 60_000 && a.busy === info.busy && a.capable === info.capable && a.name === info.name) return;
  await SETTINGS().set({ agent: { ...info, seenAt: Date.now() } }, { merge: true });
}

/** Demandes prêtes qui attendent le programme de l'ordinateur (tri en mémoire : pas d'index composé). */
export async function pendingLocalJobs(): Promise<KaraokeJob[]> {
  const snap = await adminDb.collection(JOBS).where("status", "==", "queued").get();
  return snap.docs
    .map((d) => d.data() as KaraokeJob)
    .filter((j) => j.runner === "pc" && j.sourcePath)
    .sort((a, b) => a.createdAt - b.createdAt);
}

const MAX_ATTEMPTS = 3;

/** Le programme d'un ordinateur prend une demande en attente. Faux si elle n'attend plus (prise ailleurs, annulée). */
export async function claimLocalJob(id: string, agent: string): Promise<boolean> {
  const ref = adminDb.collection(JOBS).doc(id);
  return adminDb.runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data() as KaraokeJob | undefined;
    if (!job || job.status !== "queued" || job.runner !== "pc") return false;
    tx.set(ref, { status: "processing", claimedBy: agent, attempts: (job.attempts ?? 0) + 1, step: "Téléchargement de la chanson", error: "", updatedAt: Date.now() }, { merge: true });
    return true;
  });
}

/**
 * Le programme d'un ordinateur se dit libre alors qu'une demande qu'il avait prise est encore « en cours » :
 * il a été fermé en plein traitement. La demande repart du début, trois fois au plus.
 */
export async function requeueInterrupted(agent: string): Promise<void> {
  const snap = await adminDb.collection(JOBS).where("status", "==", "processing").get();
  for (const d of snap.docs) {
    const job = d.data() as KaraokeJob;
    if (job.runner !== "pc" || job.claimedBy !== agent) continue;
    if ((job.attempts ?? 0) >= MAX_ATTEMPTS) await patchJob(job.id, { status: "failed", error: `Traitement interrompu ${MAX_ATTEMPTS} fois sur l'ordinateur (fenêtre fermée, mise en veille ?). Relance la demande.` });
    else await patchJob(job.id, { status: "queued", step: "Reprise après interruption : en attente du programme sur l'ordinateur" });
  }
}

/** Fait partir le traitement d'une demande prête : réveil de GitHub, ou simple attente du programme de l'ordinateur. */
export async function launchJob(job: Pick<KaraokeJob, "id" | "runner">): Promise<void> {
  if (job.runner === "pc") {
    await patchJob(job.id, { status: "queued", step: "En attente du programme sur l'ordinateur", error: "" });
    return;
  }
  await patchJob(job.id, { status: "queued", step: "En attente du traitement sur GitHub", error: "" });
  await dispatchJob(job.id);
  await patchJob(job.id, { dispatched: true });
}

/** Demandes YouTube qui attendent le programme du PC (tri en mémoire : pas d'index composé). */
export async function pendingYoutubeJobs(): Promise<KaraokeJob[]> {
  const snap = await adminDb.collection(JOBS).where("status", "==", "to_download").get();
  return snap.docs.map((d) => d.data() as KaraokeJob).sort((a, b) => a.createdAt - b.createdAt);
}

export async function getJob(id: string): Promise<KaraokeJob | null> {
  if (!/^[0-9]+-[a-z0-9]+$/.test(id)) return null;
  const snap = await adminDb.collection(JOBS).doc(id).get();
  return snap.exists ? (snap.data() as KaraokeJob) : null;
}

export async function patchJob(id: string, patch: Partial<KaraokeJob>): Promise<void> {
  await adminDb.collection(JOBS).doc(id).set({ ...patch, updatedAt: Date.now() }, { merge: true });
}

/** Dernière demande d'une chanson (tri en mémoire : pas d'index composé à créer). */
export async function latestJob(songId: number): Promise<KaraokeJob | null> {
  const snap = await adminDb.collection(JOBS).where("songId", "==", songId).get();
  const jobs = snap.docs.map((d) => d.data() as KaraokeJob).sort((a, b) => b.createdAt - a.createdAt);
  return jobs[0] ?? null;
}

/** Noms (jamais les valeurs) des variables d'environnement qui manquent au traitement automatique. */
export const missingConfig = (runner: Runner = "github") =>
  (runner === "pc" ? ["KARAOKE_WORKER_TOKEN"] : ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO", "KARAOKE_WORKER_TOKEN"]).filter((n) => !process.env[n]?.trim());
export const dispatchConfigured = (runner: Runner = "github") => missingConfig(runner).length === 0;

/** Réveille le traitement sur GitHub Actions (scripts/karaoke/karaoke.workflow.yml, à copier dans .github/workflows/). */
export async function dispatchJob(jobId: string): Promise<void> {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mkaraks",
    },
    body: JSON.stringify({ event_type: "karaoke", client_payload: { jobId } }),
    cache: "no-store",
  });
  if (res.status !== 204) throw new Error(`GitHub a refusé de lancer le traitement (${res.status}). Vérifier GITHUB_DISPATCH_TOKEN et GITHUB_REPO.`);
}

/** Le programme de traitement s'identifie avec KARAOKE_WORKER_TOKEN (en-tête Authorization: Bearer …). */
export function workerAllowed(req: Request): boolean {
  const expected = process.env.KARAOKE_WORKER_TOKEN ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (expected.length < 24 || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Dossier de la chanson dans le bucket : les fichiers d'une demande ne peuvent aller que là. */
export const jobFolder = (job: Pick<KaraokeJob, "sourcePath" | "folder">) => job.folder ?? job.sourcePath.slice(0, job.sourcePath.lastIndexOf("/") + 1);
