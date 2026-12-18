import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { updateSong } from "@/lib/admin-songs";
import { processMedia } from "@/lib/media-pipeline";
import { safeObjectPath } from "@/lib/media-keys";
import { MEDIA_KINDS, type MediaKind } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60; // conversion Opus d'un titre de 4-5 min : quelques secondes

/** Après le dépôt : conversion + chiffrement, puis le fichier est rattaché à la chanson. */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { songId, kind, path } = (await req.json().catch(() => ({}))) as { songId?: number; kind?: MediaKind; path?: string };
  const safe = safeObjectPath(path);
  if (!songId || !kind || !MEDIA_KINDS.includes(kind) || !safe) return NextResponse.json({ error: "Paramètres manquants." }, { status: 400 });
  try {
    const result = await processMedia(kind, safe);
    const song = await updateSong(songId, { [kind]: safe });
    return NextResponse.json({ result, song });
  } catch (e) {
    console.error("[admin/process]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Traitement impossible." }, { status: 400 });
  }
}
