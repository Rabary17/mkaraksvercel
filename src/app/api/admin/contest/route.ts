import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/admin";
import { ContestError, adminAction, contestNow, listContests, listVotes, publishWinners } from "@/lib/contest";
import { CONTEST, type AdminAction, ranking, timelineAt } from "@/lib/contest-rules";

export const runtime = "nodejs";
const ID = /^\d{4}-W\d{2}$/;
const forbidden = () => NextResponse.json({ error: "forbidden" }, { status: 403 });

/** Historique complet : semaines, propositions (avec leurs auteurs), classement, journal ; `?votes=ID` pour les bulletins. */
export async function GET(req: Request) {
  if (!(await getAdmin())) return forbidden();
  const votesOf = new URL(req.url).searchParams.get("votes");
  if (votesOf) {
    if (!ID.test(votesOf)) return NextResponse.json({ error: "Semaine invalide." }, { status: 400 });
    return NextResponse.json({ votes: await listVotes(votesOf) });
  }
  const now = contestNow();
  const contests = await listContests();
  return NextResponse.json({
    now,
    current: timelineAt(now),
    rules: CONTEST,
    contests: contests.map((c) => ({ ...c, ranking: ranking(c).map((p) => ({ key: p.key, rank: p.rank, winner: p.winner })) })),
  });
}

export async function POST(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();
  const body = ((await req.json().catch(() => null)) ?? {}) as { id?: string; action?: (AdminAction & { songId?: number }) | { type: "publish" } };
  if (!body.id || !ID.test(body.id) || !body.action) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  try {
    if (body.action.type === "publish") return NextResponse.json({ ok: true, count: await publishWinners(body.id, admin.email) });
    await adminAction(body.id, admin.email, body.action);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ContestError) return NextResponse.json({ error: e.message }, { status: 409 });
    console.error("[vote] action admin :", e);
    return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
}
