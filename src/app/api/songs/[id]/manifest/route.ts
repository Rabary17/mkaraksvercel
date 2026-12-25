import { NextResponse } from "next/server";
import { getUid } from "@/lib/firebase-session";
import { getSongById } from "@/lib/catalogue";
import { gcsGeneration } from "@/lib/gcs";
import { deriveFileKey, encryptedObjectName, mediaVersion, safeObjectPath } from "@/lib/media-keys";
import { env } from "@/lib/env";
import { MEDIA_KINDS, MUTABLE_INSTRUMENTS, toneOf, type SongManifest } from "@/lib/types";

/**
 * Remet au lecteur, pour un utilisateur connecté, les adresses /media et les clés AES des 3 fichiers.
 * Les fichiers servis par /media sont chiffrés : sans cette réponse, ils sont inutilisables.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getUid())) return NextResponse.json({ error: "login_required" }, { status: 401 });

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "bad_id" }, { status: 400 });

  const song = await getSongById(id);
  if (!song) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const entries = await Promise.all(
    MEDIA_KINDS.map(async (kind) => {
      const path = safeObjectPath(song.media[kind]);
      if (!path) return null;
      const version = (await gcsGeneration(encryptedObjectName(path))) ?? mediaVersion(path);
      return [kind, { src: `/media/${id}/${kind}?v=${version}`, key: deriveFileKey(path).toString("base64") }] as const;
    }),
  );
  const files = Object.fromEntries(entries.filter((e) => e !== null)) as SongManifest["files"];
  if (!files.audio) return NextResponse.json({ error: "no_audio" }, { status: 404 });

  // Versions pré-calculées dans les autres tons. Pas de requête GCS ici (12 de plus par ouverture) : le nom du
  // fichier contient déjà l'identifiant de la demande, il change à chaque nouvelle fabrication.
  const tones: NonNullable<SongManifest["tones"]> = {};
  for (const [kind, p] of Object.entries(song.media.tones ?? {})) {
    const n = toneOf(kind);
    const path = safeObjectPath(p);
    if (n === null || !path) continue;
    tones[String(n)] = { src: `/media/${id}/${kind}?v=${mediaVersion(path)}`, key: deriveFileKey(path).toString("base64") };
  }

  const minus: NonNullable<SongManifest["minus"]> = {};
  for (const inst of MUTABLE_INSTRUMENTS) {
    const path = safeObjectPath(song.media.minus?.[inst]);
    if (path) minus[inst] = { src: `/media/${id}/m-${inst}?v=${mediaVersion(path)}`, key: deriveFileKey(path).toString("base64") };
  }
  const notesPath = safeObjectPath(song.media.notes);

  const manifest: SongManifest = {
    songId: id,
    title: song.title,
    artist: song.media.artist?.name ?? "",
    keyName: song.media.key,
    offlineUntil: Date.now() + env.offlineKeyDays * 86_400_000,
    files,
    ...(Object.keys(tones).length ? { tones } : {}),
    ...(Object.keys(minus).length ? { minus } : {}),
    ...(notesPath ? { notes: { src: `/media/${id}/notes?v=${mediaVersion(notesPath)}`, key: deriveFileKey(notesPath).toString("base64") } } : {}),
  };
  return NextResponse.json(manifest, { headers: { "Cache-Control": "private, no-store" } });
}
