"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { SongLite } from "@/lib/library-types";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Icon } from "@/components/ui/Icon";

/** « Les 5 de la semaine » : vitrine programmée depuis /admin/semaine. */
export function WeeklyPlaylist({
  title: baseTitle,
  weekLabel,
  songs: baseSongs,
  upcoming,
}: {
  title: string;
  weekLabel: string;
  songs: SongLite[];
  /** Playlist issue du vote, qui remplace l'actuelle à l'heure de sortie (vendredi 7 h). */
  upcoming?: { releaseAt: number; title: string; songs: SongLite[] };
}) {
  const { play, setExpanded, current, status } = usePlayer();
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (!upcoming) return;
    const wait = upcoming.releaseAt - Date.now();
    if (wait <= 0) return setOut(true);
    const timer = window.setTimeout(() => setOut(true), Math.min(wait, 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [upcoming]);
  const title = out && upcoming ? upcoming.title : baseTitle;
  const songs = out && upcoming ? upcoming.songs : baseSongs;
  if (!songs.length) return null;

  const start = (i: number) => {
    void play(songs[i], { queue: songs });
    setExpanded(true);
  };

  return (
    <section className="relative overflow-hidden rounded-[28px] bg-ink p-5 text-white md:p-8">
      <div aria-hidden className="anim-float absolute -top-24 -right-20 size-72 rounded-full bg-violet/60" />
      <div aria-hidden className="anim-float-slow absolute -bottom-28 left-1/3 size-64 rounded-full bg-pink/35" />

      <div className="relative mb-5 flex flex-wrap items-end justify-between gap-4 md:mb-7">
        <div>
          <p className="text-xs font-extrabold tracking-[0.2em] text-yellow">{weekLabel}</p>
          <h2 className="h-display text-[28px] md:text-4xl">{title}</h2>
        </div>
        <button onClick={() => start(0)} className="btn-primary h-12 px-6 text-base">
          <Icon name="play_arrow" filled size={24} /> Tout chanter
        </button>
      </div>

      <ol className="relative grid gap-2 md:grid-cols-5 md:gap-3">
        {songs.map((s, i) => {
          const playing = current?.songId === s.songId && status === "playing";
          return (
            <li key={s.songId} data-song-id={s.songId} data-song-title={s.title} className="anim-rise" style={{ animationDelay: `${i * 70}ms` }}>
              <button
                onClick={() => start(i)}
                className={`group flex w-full items-center gap-3 rounded-[20px] p-3 text-left transition duration-300 md:h-full md:flex-col md:items-start md:gap-4 md:p-4 ${
                  playing ? "bg-pink" : "bg-white/8 bg-white/10 hover:-translate-y-1 hover:bg-white/15"
                }`}
              >
                <span className="font-display text-3xl leading-none font-extrabold text-yellow tabular-nums md:text-5xl">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block leading-tight font-extrabold">{s.title}</span>
                  <span className="block truncate text-sm text-white/65">{s.artist}</span>
                </span>
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink transition group-hover:scale-110 md:mt-auto">
                  <Icon name={playing ? "equalizer" : "play_arrow"} filled size={24} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <Link href="/propositions" className="relative mt-5 inline-flex items-center gap-1 text-sm font-bold text-white/70 hover:text-white">
        <Icon name="how_to_vote" size={18} /> Propose et vote pour les 5 de la semaine prochaine
      </Link>
    </section>
  );
}
