import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { parseSong } from "@/lib/library-server";
import { listWeeks, saveWeek, weekId, weekMonday, WEEKLY_SIZE } from "@/lib/weekly";
import type { SongLite } from "@/lib/library-types";

export const runtime = "nodejs";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;
  const current = weekId();
  const weeks = await listWeeks(current);
  return NextResponse.json({
    current,
    size: WEEKLY_SIZE,
    weeks: weeks.map((w) => ({ ...w, monday: weekMonday(w.weekId).getTime() })),
  });
}

export async function PUT(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { weekId: id, songs, title } = (await req.json().catch(() => ({}))) as { weekId?: string; songs?: unknown[]; title?: string };
  const parsed = (songs ?? []).map(parseSong).filter((s): s is SongLite => s !== null);
  try {
    await saveWeek(id ?? "", parsed, title);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Enregistrement impossible." }, { status: 400 });
  }
}
