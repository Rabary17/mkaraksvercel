import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { getSongDoc, slugify } from "@/lib/admin-songs";
import { gcsResumableSession } from "@/lib/gcs";
import { SOURCE_PREFIX } from "@/lib/media-pipeline";
import { MEDIA_KINDS, type MediaKind } from "@/lib/types";

export const runtime = "nodejs";

const NAMES: Record<MediaKind, string> = { audio: "instrumental", lyrics: "lyrics", chord: "chord" };
const EXT: Record<MediaKind, RegExp> = { audio: /\.(mp3|m4a|aac|wav|ogg|flac)$/i, lyrics: /\.json$/i, chord: /\.json$/i };

/**
 * Le navigateur dépose l'original DIRECTEMENT dans le bucket, via une session
 * d'upload reprisable ouverte ici (une fonction Vercel refuse les corps de plus de 4,5 Mo).
 * Chemin : <artiste>/<titre>/<type>-<horodatage>.<ext> — un nouveau nom à chaque
 * dépôt, donc une nouvelle clé et une nouvelle URL : aucun cache ne sert l'ancien.
 */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { songId, kind, filename, contentType } = (await req.json().catch(() => ({}))) as {
    songId?: number;
    kind?: MediaKind;
    filename?: string;
    contentType?: string;
  };
  if (!songId || !kind || !MEDIA_KINDS.includes(kind) || !filename) return NextResponse.json({ error: "Paramètres manquants." }, { status: 400 });
  if (!EXT[kind].test(filename)) return NextResponse.json({ error: `Format refusé pour ${kind} : ${filename}` }, { status: 400 });
  const song = await getSongDoc(songId);
  if (!song) return NextResponse.json({ error: "Chanson introuvable." }, { status: 404 });

  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  const path = `${song.artistSlug ?? "inconnu"}/${slugify(song.slug)}/${NAMES[kind]}-${Date.now().toString(36)}${ext}`;
  const origin = req.headers.get("origin") ?? new URL(req.url).origin;
  try {
    const uploadUrl = await gcsResumableSession(`${SOURCE_PREFIX}${path}`, contentType || "application/octet-stream", origin);
    return NextResponse.json({ uploadUrl, path });
  } catch (e) {
    console.error("[admin/upload-url]", e);
    return NextResponse.json({ error: "Le bucket refuse l'écriture (droits du compte de service ?)." }, { status: 502 });
  }
}
