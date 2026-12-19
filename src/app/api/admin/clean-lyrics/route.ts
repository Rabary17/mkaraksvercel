import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { FieldPath } from "firebase-admin/firestore";
import { adminGuard } from "@/lib/admin";
import { adminDb } from "@/lib/firebase-admin";
import { SONGS, invalidateFullCatalogue } from "@/lib/catalogue";
import { cleanLyrics } from "@/lib/lyrics-clean";

export const runtime = "nodejs";
export const maxDuration = 60;

const PER_CALL = 300;

/**
 * POST { cursor?: string, force?: boolean, dryRun?: boolean }
 * Nettoie les paroles de 300 chansons à la suite (ordre des identifiants de document).
 * Les titres déjà nettoyés sont sautés sauf `force`. L'original est gardé dans
 * `lyricsHtmlOriginal`. Renvoie le curseur suivant, ou null à la fin.
 */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { cursor, force, dryRun } = (await req.json().catch(() => ({}))) as { cursor?: string; force?: boolean; dryRun?: boolean };

  let q = adminDb.collection(SONGS).orderBy(FieldPath.documentId()).limit(PER_CALL);
  if (cursor) q = q.startAfter(cursor);
  const snap = await q.select("lyricsHtml", "lyricsHtmlOriginal", "lyricsCleaned", "title").get();

  const batch = adminDb.batch();
  let changed = 0;
  let removedLines = 0;
  const examples: { id: string; title: string; before: string; after: string }[] = [];
  for (const d of snap.docs) {
    if (d.get("lyricsCleaned") && !force) continue;
    // Toujours repartir de l'original s'il existe : nettoyer est alors rejouable.
    const source = (d.get("lyricsHtmlOriginal") as string | undefined) ?? ((d.get("lyricsHtml") as string | undefined) ?? "");
    const r = cleanLyrics(source);
    const patch: Record<string, unknown> = { lyricsCleaned: true };
    if (r.html !== d.get("lyricsHtml")) {
      changed++;
      removedLines += r.removedLines;
      patch.lyricsHtml = r.html;
      if (!d.get("lyricsHtmlOriginal")) patch.lyricsHtmlOriginal = source;
      if (examples.length < 5 && r.removedLines > 0) examples.push({ id: d.id, title: d.get("title"), before: source.slice(0, 600), after: r.text.slice(0, 600) });
    }
    if (!dryRun) batch.update(d.ref, patch);
  }
  if (!dryRun && snap.size) await batch.commit();

  const last = snap.docs.at(-1)?.id ?? null;
  const done = snap.size < PER_CALL;
  if (done && !dryRun) {
    revalidateTag("catalogue");
    invalidateFullCatalogue();
    revalidatePath("/sitemap.xml");
  }
  return NextResponse.json({ scanned: snap.size, changed, removedLines, examples, cursor: done ? null : last });
}
