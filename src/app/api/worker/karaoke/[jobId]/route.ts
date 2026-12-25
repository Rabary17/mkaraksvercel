import { NextResponse } from "next/server";
import { publishSongTracks, setSongFile, setSongNotes, setSongOriginal, setSongTone, updateSong } from "@/lib/admin-songs";
import { gcsResumableSession, signGcsUrl, writerCreds } from "@/lib/gcs";
import { claimLocalJob, getJob, jobFolder, launchJob, patchJob, workerAllowed, type KaraokeJob } from "@/lib/karaoke-jobs";
import { safeObjectPath } from "@/lib/media-keys";
import { SOURCE_PREFIX, processMedia, processNotes } from "@/lib/media-pipeline";
import { MEDIA_KINDS, TRACK_NAMES, isToneKind, stemOf, trackOf, type MediaKind } from "@/lib/types";

/**
 * Côté « programme de traitement » (GitHub Actions, scripts/karaoke/worker.py).
 * Accès par KARAOKE_WORKER_TOKEN, limité à la demande nommée dans l'URL et au dossier de sa chanson.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
type Ctx = { params: Promise<{ jobId: string }> };
const NAMES: Record<MediaKind, string> = { audio: "instrumental", lyrics: "lyrics", chord: "chord" };
const EXT: Record<MediaKind, string> = { audio: ".mp3", lyrics: ".json", chord: ".json" };
const SOURCE_EXT = /^\.(mp3|m4a|aac|wav|ogg|flac|opus|webm)$/i;
const SOURCE_MIME: Record<string, string> = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav", ".ogg": "audio/ogg", ".flac": "audio/flac", ".opus": "audio/ogg", ".webm": "audio/webm" };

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
  if (!job.sourcePath) return NextResponse.json({ error: "La chanson n'est pas encore téléchargée." }, { status: 409 });
  // Programme d'un ordinateur (`?claim=<nom>`) : il ne prend qu'une demande qui l'attend encore.
  const claim = new URL(req.url).searchParams.get("claim")?.slice(0, 60);
  if (claim) {
    if (!(await claimLocalJob(job.id, claim))) return NextResponse.json({ error: "Demande déjà prise ou annulée." }, { status: 409 });
  } else await patchJob(job.id, { status: "processing", step: "Téléchargement de la chanson", error: "" });
  return NextResponse.json({
    id: job.id,
    songId: job.songId,
    paroles: job.paroles,
    chords: job.chords ? JSON.parse(job.chords) : null,
    archive: Boolean(job.archive),
    sourceUrl: signGcsUrl(`${SOURCE_PREFIX}${job.sourcePath}`, 3600, "GET", writerCreds()),
    sourceName: job.sourcePath.slice(job.sourcePath.lastIndexOf("/") + 1),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const job = await load(req, ctx);
  if (job instanceof NextResponse) return job;
  const body = (await req.json().catch(() => ({}))) as {
    action?: "step" | "upload" | "attach" | "tracks-ready" | "done" | "fail" | "claim" | "source-upload" | "source-ready";
    ext?: string;
    kind?: string;
    names?: unknown;
    path?: string;
    step?: string;
    error?: string;
    key?: string;
    bpm?: string;
    report?: KaraokeJob["report"];
  };
  const tone = body.kind && isToneKind(body.kind) ? body.kind : null; // instrumental déjà décalé (tm3, tp2…)
  const notes = body.kind === "notes"; // notes de chaque instrument (mode musicien)
  const minus = body.kind ? trackOf(body.kind) : null; // piste du lecteur (s-guitar…)
  const stem = body.kind ? stemOf(body.kind) : null; // piste séparée à archiver (p-drums…)
  const kindOk = tone !== null || notes || minus !== null || stem !== null || Boolean(body.kind && MEDIA_KINDS.includes(body.kind as MediaKind));

  try {
    switch (body.action) {
      case "step":
        await patchJob(job.id, { step: String(body.step ?? "").slice(0, 120) });
        return NextResponse.json({ ok: true });

      // Lien YouTube : le programme du PC prend la demande, télécharge l'audio, le dépose, puis le traitement part.
      case "claim": {
        if (job.status !== "to_download" || !job.youtubeUrl) return NextResponse.json({ error: "Demande déjà prise ou annulée." }, { status: 409 });
        await patchJob(job.id, { status: "downloading", step: "Téléchargement de la vidéo (programme du PC)", error: "" });
        return NextResponse.json({ ok: true, youtubeUrl: job.youtubeUrl });
      }

      case "source-upload": {
        if (job.status !== "downloading") return NextResponse.json({ error: "Demande non prise en charge." }, { status: 409 });
        const ext = String(body.ext ?? "").toLowerCase();
        if (!SOURCE_EXT.test(ext)) return NextResponse.json({ error: "Format audio refusé." }, { status: 400 });
        const path = `${jobFolder(job)}source-${job.id.slice(job.id.indexOf("-") + 1)}${ext}`;
        const uploadUrl = await gcsResumableSession(`${SOURCE_PREFIX}${path}`, SOURCE_MIME[ext] ?? "application/octet-stream", new URL(req.url).origin);
        return NextResponse.json({ uploadUrl, path });
      }

      case "source-ready": {
        const path = safeObjectPath(body.path);
        if (job.status !== "downloading" || !path || !path.startsWith(`${jobFolder(job)}source-`)) break;
        await patchJob(job.id, { sourcePath: path });
        try {
          await launchJob(job); // GitHub, ou attente du programme de l'ordinateur (selon la demande)
        } catch (e) {
          const error = e instanceof Error ? e.message : "Lancement impossible.";
          await patchJob(job.id, { status: "failed", error });
          return NextResponse.json({ error }, { status: 502 });
        }
        return NextResponse.json({ ok: true });
      }

      case "upload": {
        if (!kindOk) break;
        const stamp = job.id.slice(job.id.indexOf("-") + 1);
        const kind = body.kind as MediaKind;
        const path = tone
          ? `${jobFolder(job)}instrumental-${tone}-${stamp}.ogg`
          : minus
            ? `${jobFolder(job)}piste-${minus}-${stamp}.ogg`
            : stem
              ? `${jobFolder(job)}pistes/${stem}-${stamp}.flac`
              : notes
            ? `${jobFolder(job)}notes-${stamp}.json`
            : `${jobFolder(job)}${NAMES[kind]}-${stamp}${EXT[kind]}`;
        const mime = stem ? "audio/flac" : tone || minus ? "audio/ogg" : kind === "audio" ? "audio/mpeg" : "application/json";
        const uploadUrl = await gcsResumableSession(`${SOURCE_PREFIX}${path}`, mime, new URL(req.url).origin);
        return NextResponse.json({ uploadUrl, path });
      }

      case "attach": {
        const path = safeObjectPath(body.path);
        if (!kindOk || !path || !path.startsWith(jobFolder(job))) break;
        // conversion + chiffrement, comme un dépôt à la main (un ton arrive déjà en Opus : il est chiffré tel quel)
        if (stem) {
          // Archive : le fichier reste tel quel dans le dossier des originaux, il est seulement noté sur la fiche.
          await setSongFile(job.songId, "stems", stem, path);
          return NextResponse.json({ ok: true, format: "flac (archive)" });
        }
        const result = notes ? await processNotes(path) : await processMedia(tone || minus ? "audio" : (body.kind as MediaKind), path);
        if (notes) await setSongNotes(job.songId, path);
        else if (minus) await setSongFile(job.songId, "tracksDraft", minus, path);
        else if (tone) await setSongTone(job.songId, tone, path);
        else await updateSong(job.songId, { [body.kind as MediaKind]: path });
        return NextResponse.json({ ok: true, result });
      }

      case "tracks-ready": {
        const names = (Array.isArray(body.names) ? body.names : []).filter((n): n is string => typeof n === "string" && (TRACK_NAMES as readonly string[]).includes(n));
        await publishSongTracks(job.songId, names);
        return NextResponse.json({ ok: true });
      }
      case "done": {
        const meta: { key?: string; bpm?: string } = {};
        if (body.key) meta.key = String(body.key).slice(0, 40);
        if (body.bpm) meta.bpm = String(body.bpm).slice(0, 8);
        if (Object.keys(meta).length) await updateSong(job.songId, meta);
        if (job.sourcePath) await setSongOriginal(job.songId, job.sourcePath).catch((e) => console.error("[worker/karaoke] original", e));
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
