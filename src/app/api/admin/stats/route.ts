import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { getStatsOverview } from "@/lib/stats";

export const runtime = "nodejs";
export const maxDuration = 60;

const cached = unstable_cache((days: number) => getStatsOverview(days), ["admin-stats"], { revalidate: 300, tags: ["admin-stats"] });

/** GET ?days=30&fresh=1 : statistiques d'usage (mises en cache 5 min pour ménager le quota Firestore). */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const p = new URL(req.url).searchParams;
  const days = Math.min(90, Math.max(7, Number(p.get("days")) || 30));
  const data = p.get("fresh") === "1" ? await getStatsOverview(days) : await cached(days);
  return NextResponse.json(data);
}
