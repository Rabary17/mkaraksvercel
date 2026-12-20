import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/admin";
import { getSongDoc, slugify } from "@/lib/admin-songs";
import { gcsResumableSession } from "@/lib/gcs";
import { createJob, dispatchConfigured, dispatchJob, latestJob, parseChords, patchJob } from "@/lib/karaoke-jobs";
import { safeObjectPath } from "@/lib/media-keys";
import { SOURCE_PREFIX } from "@/lib/media-pipeline";

export const runtime = "nodejs";
const AUDIO = /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i;
const forbidden = () => NextResponse.json({ error: "forbidden" }, { status: 403 });

/** État de la dernière demande de création automatique pour une chanson. */
export async function GET(req: Request) {
  if (!(await getAdmin())) return forbidden();
  const songId = Number(new URL(req.url).searchParams.get("songId"));
  if (!Number.isInteger(songId) || songId <= 0) return NextResponse.json({ error: "bad_id" }, { status: 400 });
  const job = await latestJob(songId);
  return NextResponse.json({ configured: dispatchConfigured(), job: job ? { ...job, paroles: undefined, chords: undefined } : null });
}

export async function POST(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();
  const body = (await req.json().catch(() => ({}))) as {
    action?: "upload" | "start";
    songId?: number;
    filename?: string;
    contentType?: string;
    sourcePath?: string;
    paroles?: string;
    chords?: string;
  };
  const song = body.songId ? await getSongDoc(body.songId) : null;
  if (!song) return NextResponse.json({ error: "Chanson introuvable." }, { status: 404 });
  const folder = `${song.artistSlug ?? "inconnu"}/${slugify(song.slug)}/`;

  // 1. Session de dépôt de la chanson complète (le navigateur l'envoie directement au bucket).
  if (body.action === "upload") {
    if (!body.filename || !AUDIO.test(body.filename)) return NextResponse.json({ error: "Format audio refusé." }, { status: 400 });
    const ext = body.filename.slice(body.filename.lastIndexOf(".")).toLowerCase();
    const path = `${folder}source-${Date.now().toString(36)}${ext}`;
    const origin = req.headers.get("origin") ?? new URL(req.url).origin;
    try {
      const uploadUrl = await gcsResumableSession(`${SOURCE_PREFIX}${path}`, body.contentType || "application/octet-stream", origin);
      return NextResponse.json({ uploadUrl, path });
    } catch (e) {
      console.error("[admin/karaoke] upload", e);
      return NextResponse.json({ error: "Le bucket refuse l'écriture." }, { status: 502 });
    }
  }

  // 2. Lancement du traitement.
  if (body.action === "start") {
    const sourcePath = safeObjectPath(body.sourcePath);
    const paroles = (body.paroles ?? "").trim().slice(0, 30_000);
    if (!sourcePath || !sourcePath.startsWith(`${folder}source-`)) return NextResponse.json({ error: "Fichier source manquant." }, { status: 400 });
    if (paroles.split("\n").filter((l) => l.trim()).length < 2) return NextResponse.json({ error: "Colle le texte des paroles (une ligne chantée par ligne)." }, { status: 400 });
    let chords: string | null = null;
    if (body.chords?.trim()) {
      try {
        chords = JSON.stringify(parseChords(body.chords));
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : "Accords invalides." }, { status: 400 });
      }
      if (chords.length > 400_000) return NextResponse.json({ error: "Fichier d'accords trop volumineux." }, { status: 400 });
    }
    if (!dispatchConfigured())
      return NextResponse.json({ error: "Traitement automatique non configuré (GITHUB_DISPATCH_TOKEN, GITHUB_REPO, KARAOKE_WORKER_TOKEN) : voir MISE-EN-PROD.md." }, { status: 503 });
    const job = await createJob({ songId: song.id, sourcePath, paroles, chords, by: admin.email });
    try {
      await dispatchJob(job.id);
      await patchJob(job.id, { dispatched: true });
    } catch (e) {
      const error = e instanceof Error ? e.message : "Lancement impossible.";
      await patchJob(job.id, { status: "failed", error });
      return NextResponse.json({ error }, { status: 502 });
    }
    return NextResponse.json({ job: { ...job, dispatched: true, paroles: undefined, chords: undefined } });
  }
  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}
