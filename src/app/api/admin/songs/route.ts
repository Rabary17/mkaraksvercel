import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { createSong } from "@/lib/admin-songs";
import { getPlayableSongs, getSearchIndex, songUrl } from "@/lib/catalogue";
import { searchIndex } from "@/lib/search-index";

export const runtime = "nodejs";

/** GET ?q=… : recherche dans tout le catalogue ; sans q : les karaokés jouables. */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").trim();
  if (q.length >= 2) {
    const r = searchIndex(await getSearchIndex(), q);
    let songs = r.songs;
    if (params.get("jouable") === "1") {
      const ok = new Set((await getPlayableSongs()).map((s) => s.id));
      songs = songs.filter((s) => ok.has(s.songId));
    }
    return NextResponse.json({ songs: songs.slice(0, 60), artists: r.artists.slice(0, 20) });
  }
  const songs = (await getPlayableSongs()).map((s) => ({
    songId: s.id,
    title: s.title,
    artist: s.media.artist?.name ?? "",
    artistSlug: s.media.artist?.slug,
    url: songUrl(s),
    hasLyrics: Boolean(s.media.lyrics),
    hasChords: Boolean(s.media.chord),
  }));
  return NextResponse.json({ songs, artists: [] });
}

export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  try {
    const body = await req.json();
    const song = await createSong(body);
    return NextResponse.json({ song });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Création impossible." }, { status: 400 });
  }
}
