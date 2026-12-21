import { NextResponse } from "next/server";
import { respond } from "@/lib/artist-auth";

export const runtime = "nodejs";

/** Anti-abus simple : 20 réponses / 10 min par adresse IP (par instance). Le lien secret reste la vraie protection. */
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 600_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 20;
}

/** POST { slug, token, decision: "granted" | "refused", name, note?, certify } : réponse de l'artiste. */
export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnue";
  if (limited(ip)) return NextResponse.json({ error: "Trop de tentatives, réessayez dans quelques minutes." }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const decision = b.decision === "granted" || b.decision === "refused" ? b.decision : null;
  if (!decision || typeof b.slug !== "string" || typeof b.token !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  try {
    const doc = await respond({
      slug: b.slug,
      token: b.token,
      decision,
      name: String(b.name ?? ""),
      note: typeof b.note === "string" ? b.note : undefined,
      certify: b.certify === true,
    });
    return NextResponse.json({ ok: true, status: doc.status });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Réponse impossible." }, { status: 400 });
  }
}
