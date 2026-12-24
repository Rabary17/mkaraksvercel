import "server-only";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase-admin";

/**
 * Création automatique d'un karaoké : le back-office dépose la chanson complète et le texte,
 * GitHub Actions fait le traitement (scripts/karaoke), puis renvoie les fichiers sur la fiche.
 * Une demande = un document Firestore `karaokeJobs/{id}`.
 */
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
  by: string;
  createdAt: number;
  updatedAt: number;
  report?: { key?: string; bpm?: string; mots?: number; confiance?: number; aVerifier?: { ligne: number; debut: number; texte: string }[]; dureeS?: number; tons?: number; tonsAbsents?: number[]; instruments?: Record<string, string> };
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

export async function createJob(input: Pick<KaraokeJob, "songId" | "sourcePath" | "paroles" | "chords" | "by"> & { folder: string; youtubeUrl?: string }): Promise<KaraokeJob> {
  const now = Date.now();
  const id = `${input.songId}-${now.toString(36)}`;
  const { youtubeUrl, ...rest } = input;
  // Firestore refuse les valeurs « undefined » : le lien n'est écrit que s'il existe.
  const job: KaraokeJob = { id, ...rest, ...(youtubeUrl ? { youtubeUrl } : {}), status: youtubeUrl ? "to_download" : "queued", dispatched: false, createdAt: now, updatedAt: now };
  await adminDb.collection(JOBS).doc(id).set(job);
  return job;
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
export const missingConfig = () => ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO", "KARAOKE_WORKER_TOKEN"].filter((n) => !process.env[n]?.trim());
export const dispatchConfigured = () => missingConfig().length === 0;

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
