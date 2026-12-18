import { NextResponse } from "next/server";
import { getPublicContest } from "@/lib/contest";

export const dynamic = "force-dynamic";

/** État public du vote de la semaine (sans e-mails ni identifiants). */
export async function GET() {
  try {
    return NextResponse.json(await getPublicContest(), { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" } });
  } catch (e) {
    console.error("[vote] lecture impossible :", e);
    return NextResponse.json({ error: "Le vote est momentanément indisponible." }, { status: 503 });
  }
}
