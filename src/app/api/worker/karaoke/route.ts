import { NextResponse } from "next/server";
import { pendingYoutubeJobs, workerAllowed } from "@/lib/karaoke-jobs";

/**
 * Programme du PC (scripts/karaoke/youtube_agent.py) : liste des demandes avec lien YouTube
 * qui attendent d'être téléchargées. Même secret que le traitement (KARAOKE_WORKER_TOKEN).
 */
export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!workerAllowed(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const jobs = await pendingYoutubeJobs();
  return NextResponse.json({ jobs: jobs.filter((j) => j.youtubeUrl).map((j) => ({ id: j.id, songId: j.songId, youtubeUrl: j.youtubeUrl })) });
}
