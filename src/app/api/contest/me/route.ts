import { NextResponse } from "next/server";
import { getUid } from "@/lib/firebase-session";
import { getMyVote } from "@/lib/contest";

export const dynamic = "force-dynamic";

/** Mes voix et ma proposition pour la semaine en cours. */
export async function GET() {
  const uid = await getUid();
  if (!uid) return NextResponse.json({ error: "login_required" }, { status: 401 });
  try {
    return NextResponse.json(await getMyVote(uid), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[vote] lecture du bulletin impossible :", e);
    return NextResponse.json({ error: "Indisponible pour le moment." }, { status: 503 });
  }
}
