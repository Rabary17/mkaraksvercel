import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { getSongDoc } from "@/lib/admin-songs";
import { facebookConfigured, facebookMessage, postSongToFacebook } from "@/lib/facebook";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Aperçu du texte du post. */
export async function GET(_req: Request, ctx: Ctx) {
  const denied = await adminGuard();
  if (denied) return denied;
  const song = await getSongDoc(Number((await ctx.params).id));
  if (!song) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ configured: facebookConfigured(), message: facebookMessage(song) });
}

/** Publication (ou republication) manuelle depuis la fiche. */
export async function POST(_req: Request, ctx: Ctx) {
  const denied = await adminGuard();
  if (denied) return denied;
  const song = await getSongDoc(Number((await ctx.params).id));
  if (!song) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const status = await postSongToFacebook(song);
  return status.error ? NextResponse.json({ error: status.error }, { status: 502 }) : NextResponse.json({ status });
}
