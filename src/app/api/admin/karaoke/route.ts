import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/admin";
import { getSongDoc, slugify } from "@/lib/admin-songs";
import { gcsResumableSession } from "@/lib/gcs";
import { AGENT_ONLINE_MS, createJob, dispatchConfigured, getJob, getKaraokeSettings, latestJob, launchJob, missingConfig, parseChords, parseYoutubeUrl, patchJob, setRunner } from "@/lib/karaoke-jobs";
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
  const [job, settings] = await Promise.all([latestJob(songId), getKaraokeSettings()]);
  const a = settings.agent;
  return NextResponse.json({
    configured: dispatchConfigured(settings.runner),
    missing: missingConfig(settings.runner),
    runner: settings.runner,
    githubReady: dispatchConfigured("github"),
    agent: a ? { ...a, online: Date.now() - a.seenAt < AGENT_ONLINE_MS } : null,
    job: job ? { ...job, paroles: undefined, chords: undefined } : null,
  });
}

export async function POST(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();
  const body = (await req.json().catch(() => ({}))) as {
    action?: "upload" | "start" | "cancel" | "runner" | "move";
    runner?: string;
    songId?: number;
    filename?: string;
    contentType?: string;
    sourcePath?: string;
    youtubeUrl?: string;
    jobId?: string;
    paroles?: string;
    chords?: string;
    archive?: boolean;
  };
  // Annuler une demande YouTube qui attend encore le programme du PC (ou un téléchargement resté en plan).
  if (body.action === "cancel") {
    const job = body.jobId ? await getJob(body.jobId) : null;
    if (!job) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    // … ou une demande qui attend le programme de l'ordinateur sans avoir commencé.
    const waitingLocal = job.status === "queued" && job.runner === "pc";
    if (job.status !== "to_download" && job.status !== "downloading" && !waitingLocal) return NextResponse.json({ error: "Cette demande est déjà lancée." }, { status: 409 });
    await patchJob(job.id, { status: "failed", error: "Annulée depuis le back-office." });
    return NextResponse.json({ ok: true });
  }

  // Où se font les traitements : ordinateur de l'administrateur ou GitHub. Vaut pour les demandes suivantes.
  if (body.action === "runner") {
    if (body.runner !== "pc" && body.runner !== "github") return NextResponse.json({ error: "Choix inconnu." }, { status: 400 });
    await setRunner(body.runner, admin.email);
    return NextResponse.json({ ok: true, runner: body.runner });
  }
  // Demande en attente sur l'ordinateur → envoyée à GitHub à la place (ordinateur éteint, par exemple).
  if (body.action === "move") {
    const job = body.jobId ? await getJob(body.jobId) : null;
    if (!job) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    if (job.status !== "queued" || job.runner !== "pc") return NextResponse.json({ error: "Cette demande n'attend pas l'ordinateur." }, { status: 409 });
    if (!dispatchConfigured("github")) return NextResponse.json({ error: "GitHub n'est pas configuré (GITHUB_DISPATCH_TOKEN, GITHUB_REPO)." }, { status: 503 });
    await patchJob(job.id, { runner: "github" });
    try {
      await launchJob({ id: job.id, runner: "github" });
    } catch (e) {
      await patchJob(job.id, { runner: "pc", step: "En attente du programme sur l'ordinateur" });
      return NextResponse.json({ error: e instanceof Error ? e.message : "Lancement impossible." }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  }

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
    const youtube = body.youtubeUrl?.trim() ? parseYoutubeUrl(body.youtubeUrl) : null;
    if (body.youtubeUrl?.trim() && !youtube) return NextResponse.json({ error: "Lien YouTube non reconnu : colle l'adresse d'une vidéo (pas d'une playlist)." }, { status: 400 });
    const sourcePath = youtube ? "" : safeObjectPath(body.sourcePath);
    const paroles = (body.paroles ?? "").trim().slice(0, 30_000);
    if (!youtube && (!sourcePath || !sourcePath.startsWith(`${folder}source-`))) return NextResponse.json({ error: "Fichier source manquant." }, { status: 400 });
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
    const { runner } = await getKaraokeSettings();
    if (!dispatchConfigured(runner))
      return NextResponse.json({ error: `Traitement automatique non configuré (${missingConfig(runner).join(", ")}) : voir MISE-EN-PROD.md.` }, { status: 503 });
    if (youtube) {
      // Le lien est téléchargé par le programme du PC (youtube_agent.py), qui lance ensuite le traitement.
      const job = await createJob({ songId: song.id, sourcePath: "", folder, youtubeUrl: youtube.url, paroles, chords, by: admin.email, runner, archive: body.archive === true });
      return NextResponse.json({ job: { ...job, paroles: undefined, chords: undefined } });
    }
    const job = await createJob({ songId: song.id, sourcePath: sourcePath!, folder, paroles, chords, by: admin.email, runner, archive: body.archive === true });
    try {
      await launchJob(job);
    } catch (e) {
      const error = e instanceof Error ? e.message : "Lancement impossible.";
      await patchJob(job.id, { status: "failed", error });
      return NextResponse.json({ error }, { status: 502 });
    }
    return NextResponse.json({ job: { ...job, dispatched: runner === "github", paroles: undefined, chords: undefined } });
  }
  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}
