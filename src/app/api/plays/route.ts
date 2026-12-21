import { NextResponse } from "next/server";
import { getUid } from "@/lib/firebase-session";
import { recordPlay } from "@/lib/stats";

export const runtime = "nodejs";

/**
 * POST { songId } : le lecteur l'appelle une fois qu'un titre a été joué pendant LISTEN_SECONDS secondes.
 * Compte une écoute par personne, par chanson et par demi-heure. Aucune adresse IP n'est conservée :
 * seuls le pays (donné par l'hébergeur) et le type d'appareil sont agrégés.
 */
export async function POST(req: Request) {
  const uid = await getUid();
  if (!uid) return NextResponse.json({ error: "login" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { songId?: unknown };
  const songId = Number(body.songId);
  if (!Number.isInteger(songId) || songId <= 0) return NextResponse.json({ error: "bad_id" }, { status: 400 });
  try {
    const result = await recordPlay({
      uid,
      songId,
      ua: req.headers.get("user-agent") ?? "",
      country: req.headers.get("x-vercel-ip-country"),
    });
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    // Un quota ou une panne Firestore ne doit jamais gêner le chant.
    console.error("[plays]", e);
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
