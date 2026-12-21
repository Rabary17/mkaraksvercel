import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { adminDb } from "@/lib/firebase-admin";
import { deleteSong, getSongDoc, updateSong } from "@/lib/admin-songs";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

async function idOf(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Ajoute le compteur d'écoutes (collection songStats) à la fiche renvoyée au back-office. */
async function withPlays<T extends { id: number }>(song: T) {
  const plays = await adminDb.collection("songStats").doc(String(song.id)).get().then((d) => Number(d.get("plays") ?? 0)).catch(() => 0);
  return { ...song, plays };
}

export async function GET(_req: Request, ctx: Ctx) {
  const denied = await adminGuard();
  if (denied) return denied;
  const id = await idOf(ctx);
  const song = id ? await getSongDoc(id) : null;
  return song ? NextResponse.json({ song: await withPlays(song) }) : NextResponse.json({ error: "not_found" }, { status: 404 });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await adminGuard();
  if (denied) return denied;
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: "bad_id" }, { status: 400 });
  try {
    return NextResponse.json({ song: await withPlays(await updateSong(id, await req.json())) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Mise à jour impossible." }, { status: 400 });
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const denied = await adminGuard();
  if (denied) return denied;
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: "bad_id" }, { status: 400 });
  await deleteSong(id);
  return NextResponse.json({ ok: true });
}
