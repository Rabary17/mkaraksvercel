import { NextResponse } from "next/server";
import { agentHeartbeat, getKaraokeSettings, pendingLocalJobs, pendingYoutubeJobs, requeueInterrupted, workerAllowed } from "@/lib/karaoke-jobs";

/**
 * Programme de l'ordinateur (scripts/karaoke/agent.py, ou l'ancien youtube_agent.py) :
 *  - `jobs`  : demandes avec lien YouTube qui attendent d'être téléchargées ;
 *  - `local` : demandes prêtes à traiter sur cet ordinateur (réglage « Mon ordinateur » du back-office).
 * Avec `?agent=<nom>`, l'appel sert aussi de signe de vie (affiché au back-office). Même secret que le traitement.
 */
export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!workerAllowed(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams;
  const name = (q.get("agent") ?? "").slice(0, 60);
  const capable = q.get("capable") === "1";
  const settings = await getKaraokeSettings();
  if (name) await agentHeartbeat(settings, { name, busy: q.get("busy") === "1", capable }).catch(() => {});
  const busy = q.get("busy") === "1";
  // Libre, mais une de ses demandes est restée « en cours » : le programme a été fermé en plein traitement.
  if (name && capable && !busy) await requeueInterrupted(name).catch((e) => console.error("[worker/karaoke] reprise", e));
  const [jobs, local] = await Promise.all([pendingYoutubeJobs(), name && capable ? pendingLocalJobs() : Promise.resolve([])]);
  return NextResponse.json({
    runner: settings.runner,
    jobs: jobs.filter((j) => j.youtubeUrl).map((j) => ({ id: j.id, songId: j.songId, youtubeUrl: j.youtubeUrl })),
    local: local.map((j) => ({ id: j.id, songId: j.songId })),
  });
}
