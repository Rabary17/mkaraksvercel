import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { artistSongs, authLink, createRequest, getAuth, listAuths, publicView, saveEmail } from "@/lib/artist-auth";
import { adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/**
 * GET                → liste des demandes (suivi)
 * GET ?slug=…        → fiche d'un artiste : titres, état de la demande, lien à copier
 */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const slug = new URL(req.url).searchParams.get("slug");
  if (!slug) return NextResponse.json({ requests: await listAuths() });

  const artist = await adminDb.collection("artists").doc(slug).get();
  if (!artist.exists) return NextResponse.json({ error: "Artiste introuvable." }, { status: 404 });
  const doc = await getAuth(slug);
  return NextResponse.json({
    artist: { slug, name: String(artist.get("name")) },
    songs: await artistSongs(slug),
    auth: doc ? publicView(doc) : null,
    link: doc?.token ? authLink(slug, doc.token) : null,
  });
}

/** PATCH { slug, email } : enregistre l'adresse e-mail de l'artiste (vide = l'effacer). */
export async function PATCH(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { slug?: string; email?: string | null };
  if (!b.slug) return NextResponse.json({ error: "Artiste manquant." }, { status: 400 });
  try {
    const doc = await saveEmail(b.slug, b.email ?? null);
    return NextResponse.json({ auth: publicView(doc) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Enregistrement impossible." }, { status: 400 });
  }
}

/**
 * POST { slug, songIds, channel: "email" | "lien", message? }
 * "email" envoie la demande à l'artiste ; "lien" prépare seulement le lien (à envoyer par WhatsApp, Messenger…).
 * Rien n'est envoyé sans cet appel explicite, déclenché par le bouton du back-office.
 */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { slug?: string; songIds?: unknown; channel?: string; message?: string };
  if (!b.slug || !Array.isArray(b.songIds) || (b.channel !== "email" && b.channel !== "lien")) return NextResponse.json({ error: "Demande incomplète." }, { status: 400 });
  try {
    const { doc, link } = await createRequest({
      slug: b.slug,
      songIds: b.songIds.map(Number).filter((n) => Number.isInteger(n)),
      channel: b.channel,
      message: typeof b.message === "string" ? b.message.slice(0, 2000) : undefined,
    });
    return NextResponse.json({ auth: publicView(doc), link });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Envoi impossible." }, { status: 400 });
  }
}
