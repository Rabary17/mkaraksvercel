import { NextResponse } from "next/server";
import { updateSong } from "@/lib/admin-songs";
import { gcsResumableSession, signGcsUrl, writerCreds } from "@/lib/gcs";
import { getJob, jobFolder, patchJob, workerAllowed, type KaraokeJob } from "@/lib/karaoke-jobs";
import { safeObjectPath } from "@/lib/media-keys";
import { SOURCE_PREFIX, processMedia } from "@/lib/media-pipeline";
import { MEDIA_KINDS, type MediaKind } from "@/lib/types";

/**
 * Côté « programme de traitement » (GitHub Actions, scripts/karaoke/worker.py).
 * Accès par KARAOKE_WORKER_TOKEN, limité à la demande nommée dans l'URL et au dossier de sa chanson.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
type Ctx = { params: Promise<{ jobId: string }> };
const NAMES: Record<MediaKind, string> = { audio: "instrumental", lyrics: "lyrics", chord: "chord" };
const EXT: Record<MediaKind, string> = { audio: ".mp3", lyrics: ".json", chord: ".json" };

async function load(req: Request, ctx: Ctx): Promise<KaraokeJob | NextResponse> {
  if (!workerAllowed(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const job = await getJob((await ctx.params).jobId);
  return job ?? NextResponse.json({ error: "not_found" }, { status: 404 });
}

/** Le programme récupère la demande : texte, accords fournis, lien temporaire vers la chanson. */
export async function GET(req: Request, ctx: Ctx) {
  const job = await load(req, ctx);
  if (job instanceof NextResponse) return job;
  if (job.status === "done") return NextResponse.json({ error: "Demande déjà terminée." }, { status: 409 });
  await patchJob(job.id, { status: "processing", step: "Téléchargement de la chanson", error: "" });
  return NextResponse.json({
    id: job.id,
    songId: job.songId,
    paroles: job.paroles,
    chords: job.chords ? JSON.parse(job.chords) : null,
    sourceUrl: signGcsUrl(`${SOURCE_PREFIX}${job.sourcePath}`, 3600, "GET", writerCreds()),
    sourceName: job.sourcePath.slice(job.sourcePath.lastIndexOf("/") + 1),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const job = await load(req, ctx);
  if (job instanceof NextResponse) return job;
  const body = (await req.json().catch(() => ({}))) as {
    action?: "step" | "upload" | "attach" | "done" | "fail";
    kind?: MediaKind;
    path?: string;
    step?: string;
    error?: string;
    key?: string;
    bpm?: string;
    report?: KaraokeJob["report"];
  };
  const kindOk = body.kind && MEDIA_KINDS.includes(body.kind);

  try {
    switch (body.action) {
      case "step":
        await patchJob(job.id, { step: String(body.step ?? "").slice(0, 120) });
        return NextResponse.json({ ok: true });

      case "upload": {
        if (!kindOk) break;
        const stamp = job.id.slice(job.id.indexOf("-") + 1);
        const path = `${jobFolder(job)}${NAMES[body.kind!]}-${stamp}${EXT[body.kind!]}`;
        const uploadUrl = await gcsResumableSession(`${SOURCE_PREFIX}${path}`, body.kind === "audio" ? "audio/mpeg" : "application/json", new URL(req.url).origin);
        return NextResponse.json({ uploadUrl, path });
      }

      case "attach": {
        const path = safeObjectPath(body.path);
        if (!kindOk || !path || !path.startsWith(jobFolder(job))) break;
        const result = await processMedia(body.kind!, path); // conversion + chiffrement, comme un dépôt à la main
        await updateSong(job.songId, { [body.kind!]: path });
        return NextResponse.json({ ok: true, result });
      }

      case "done": {
        const meta: { key?: string; bpm?: string } = {};
        if (body.key) meta.key = String(body.key).slice(0, 40);
        if (body.bpm) meta.bpm = String(body.bpm).slice(0, 8);
        if (Object.keys(meta).length) await updateSong(job.songId, meta);
        await patchJob(job.id, { status: "done", step: "Terminé", error: "", report: body.report ?? {} });
        return NextResponse.json({ ok: true });
      }

      case "fail":
        await patchJob(job.id, { status: "failed", error: String(body.error ?? "Échec du traitement.").slice(0, 600) });
        return NextResponse.json({ ok: true });
    }
  } catch (e) {
    console.error("[worker/karaoke]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
  return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
}
