import { NextResponse } from "next/server";
import { getUid } from "@/lib/firebase-session";
import { ContestError, propose } from "@/lib/contest";

export const runtime = "nodejs";

/** Réservé aux membres connectés ; les règles (horaires, limites, doublons) sont vérifiées côté serveur. */
export async function POST(req: Request) {
  const uid = await getUid();
  if (!uid) return NextResponse.json({ error: "Connecte-toi pour participer." }, { status: 401 });
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    await propose(uid, body); return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ContestError) return NextResponse.json({ error: e.message }, { status: 409 });
    console.error("[vote] propose :", e);
    return NextResponse.json({ error: "Enregistrement impossible pour le moment. Réessaie dans un instant." }, { status: 503 });
  }
}
