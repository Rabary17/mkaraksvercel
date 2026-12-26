"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePlayer } from "./PlayerProvider";
import { formatTime } from "./chords";
import { LyricsView } from "./LyricsView";
import { PitchControl } from "./PitchControl";
import { InstrumentIcon } from "./InstrumentIcon";
import { MusicianView } from "./MusicianView";
import { LoginLink } from "@/components/auth/LoginLink";
import { Icon } from "@/components/ui/Icon";
import { LetterTile } from "@/components/ui/LetterTile";
import { Sheet } from "@/components/ui/Sheet";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { getPrefs, setPrefs } from "@/lib/client/prefs";

const SYNC_MIN = -1;
const SYNC_MAX = 1;
const SYNC_STEP = 0.05;

/** Lecteur : mini-barre en bas + plein écran (écrans 04 et 05 de la maquette). */
export function KaraokePlayer() {
  const p = usePlayer();
  if (!p.current) return null;
  return (
    <>
      <MiniPlayer />
      {p.expanded && <FullPlayer />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Mini-lecteur : au-dessus de la barre d'onglets (mobile),            */
/* barre pleine largeur à côté du rail / de la barre latérale (md/lg)  */
/* ------------------------------------------------------------------ */
function MiniPlayer() {
  const p = usePlayer();
  const c = p.current!;
  const pct = p.duration ? (p.time / p.duration) * 100 : 0;
  const busy = p.status === "loading";

  return (
    <div data-song-id={c.songId} data-song-title={c.title} className="mini-player">
      <div className="relative overflow-hidden rounded-[22px] bg-ink text-white shadow-xl md:rounded-none md:shadow-none">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-white/10">
          <div className="h-full bg-pink transition-[width] duration-200 ease-linear" style={{ width: `${pct}%` }} />
        </div>
        <div className="mx-auto flex h-[68px] max-w-[1400px] items-center gap-3 px-3 md:h-20 md:px-6">
          <button onClick={() => p.setExpanded(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Ouvrir le lecteur">
            <LetterTile text={c.title} size={44} />
            <span className="min-w-0">
              <span className="block truncate font-extrabold">{c.title}</span>
              <span className="block truncate text-sm text-white/60">
                {p.status === "login" ? "Connecte-toi pour chanter" : p.error ?? c.artist}
              </span>
            </span>
          </button>

          <span className="hidden text-sm tabular-nums text-white/60 md:block">
            {formatTime(p.time)} / {formatTime(p.duration)}
          </span>
          <button
            onClick={p.replay}
            disabled={busy || p.status === "error" || p.status === "login"}
            className="grid size-10 shrink-0 place-items-center disabled:opacity-30"
            aria-label="Rejouer le morceau"
            title="Rejouer depuis le début"
          >
            <Icon name="replay" size={26} />
          </button>
          <button onClick={p.prev} disabled={p.index <= 0} className="hidden size-10 place-items-center disabled:opacity-30 md:grid" aria-label="Précédent">
            <Icon name="skip_previous" filled size={28} />
          </button>
          <button
            onClick={p.toggle}
            disabled={busy || p.status === "error" || p.status === "login"}
            className="grid size-12 shrink-0 place-items-center rounded-full bg-pink disabled:opacity-50"
            aria-label={p.status === "playing" ? "Pause" : "Lecture"}
          >
            {busy ? (
              <span className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            ) : (
              <Icon name={p.status === "playing" ? "pause" : "play_arrow"} filled size={28} />
            )}
          </button>
          <button onClick={p.next} disabled={p.index >= p.queue.length - 1} className="hidden size-10 place-items-center disabled:opacity-30 md:grid" aria-label="Suivant">
            <Icon name="skip_next" filled size={28} />
          </button>
          <button onClick={() => p.setExpanded(true)} className="hidden size-10 place-items-center md:grid" aria-label="Plein écran">
            <Icon name="open_in_full" size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Plein écran                                                         */
/* ------------------------------------------------------------------ */
/** Synchro fine des paroles : ±0,05 s par appui (plus tôt / plus tard). */
function SyncControl({ value, onChange, className = "" }: { value: number; onChange: (v: number) => void; className?: string }) {
  const set = (v: number) => onChange(Math.round(Math.min(SYNC_MAX, Math.max(SYNC_MIN, v)) * 100) / 100);
  return (
    <div className={`flex items-center justify-center gap-2 text-sm font-bold text-white/80 ${className}`}>
      <span className="hidden sm:inline">Synchro</span>
      <button onClick={() => set(value - SYNC_STEP)} className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Paroles plus tôt">
        <Icon name="fast_rewind" size={18} />
      </button>
      <button onClick={() => set(0)} className="w-16 rounded-full py-1 tabular-nums hover:bg-white/10" title="Revenir à 0">
        {value > 0 ? "+" : ""}
        {value.toFixed(2)} s
      </button>
      <button onClick={() => set(value + SYNC_STEP)} className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Paroles plus tard">
        <Icon name="fast_forward" size={18} />
      </button>
    </div>
  );
}

function FullPlayer() {
  const p = usePlayer();
  const lib = useLibrary();
  const c = p.current!;
  const [showChords, setShowChords] = useState(true);
  const [sync, setSync] = useState(0);
  const syncRef = useRef(0);
  const [pitchOpen, setPitchOpen] = useState(false);
  const [musician, setMusician] = useState(false); // mode musicien : notes de l'instrument choisi à la place des paroles

  useEffect(() => {
    setShowChords(getPrefs().showChords);
    const v = getPrefs().lyricsSync;
    setSync(v);
    syncRef.current = v;
  }, []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") p.setExpanded(false);
      if (e.key === " " && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        p.toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [p]);

  const pct = p.duration ? (p.time / p.duration) * 100 : 0;
  const isFav = lib.isFavSong(c.songId);
  const isDl = lib.downloaded.has(c.songId);
  const song = { songId: c.songId, title: c.title, artist: c.artist, artistSlug: c.artistSlug, url: c.url ?? "/" };

  function changeSync(v: number) {
    setSync(v);
    syncRef.current = v; // lu par la boucle d'animation, sans nouveau rendu
    setPrefs({ lyricsSync: v });
  }

  function toggleChords() {
    setShowChords((v) => {
      setPrefs({ showChords: !v });
      return !v;
    });
  }

  return (
    <div data-song-id={c.songId} data-song-title={c.title} className="anim-player-in fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[var(--karaoke-bg)] text-white" role="dialog" aria-label={`Lecteur : ${c.title}`}>
      {/* Formes décoratives */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="anim-float absolute -top-20 -right-24 size-80 rounded-full bg-violet/45 md:size-[520px]" />
        <div className="anim-float-slow absolute bottom-24 -left-28 size-72 rounded-full bg-pink/25 md:size-[460px]" />
      </div>

      {/* En-tête */}
      <header className="relative flex items-center gap-3 px-4 pt-[calc(14px+env(safe-area-inset-top))] md:px-8 md:pt-6">
        <button onClick={() => p.setExpanded(false)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full pr-4 pl-2 text-[16px] font-bold hover:bg-white/10" aria-label="Retour (réduire le lecteur)">
          <Icon name="arrow_back" size={26} />
          Retour
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-display text-lg font-bold text-yellow md:text-2xl">{c.title}</p>
          {c.artistSlug ? (
            <Link href={`/artiste/${c.artistSlug}`} onClick={() => p.setExpanded(false)} className="text-sm text-white/70 hover:underline">
              {c.artist}
            </Link>
          ) : (
            <p className="text-sm text-white/70">{c.artist}</p>
          )}
        </div>
        <button
          onClick={() => (isDl ? lib.removeDownload(c.songId) : lib.download(song).catch(() => {}))}
          className="grid size-11 place-items-center rounded-full hover:bg-white/10"
          aria-label={isDl ? "Téléchargé (supprimer)" : "Télécharger"}
          title={isDl ? "Disponible hors ligne" : "Télécharger"}
        >
          <Icon name={isDl ? "download_done" : lib.downloading.has(c.songId) ? "downloading" : "download"} size={26} className={isDl ? "text-teal" : ""} />
        </button>
      </header>

      {/* Puces d'options */}
      <div className="relative mt-3 flex justify-center gap-2 px-4 lg:hidden">
        <button onClick={() => setPitchOpen(true)} className="chip bg-white/12 bg-white/10">
          <Icon name="tune" size={20} /> Ton {p.pitch > 0 ? `+${p.pitch}` : p.pitch}
        </button>
        <button onClick={toggleChords} className={`chip ${showChords ? "bg-yellow text-ink" : "bg-white/10"}`} aria-pressed={showChords}>
          <Icon name="piano" size={20} /> Accords
        </button>
        <button onClick={() => setMusician((v) => !v)} className={`chip ${musician ? "bg-pink text-white" : "bg-white/10"}`} aria-pressed={musician}>
          <InstrumentIcon name="guitar" size={20} /> Musicien
        </button>
      </div>
      <SyncControl value={sync} onChange={changeSync} className="mt-2 px-4 lg:hidden" />

      {/* Corps : paroles (+ panneau latéral sur desktop) */}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative flex min-h-0 flex-1 flex-col">
          {p.status === "loading" && (
            <div className="absolute inset-0 z-10 grid place-items-center">
              <span className="flex h-10 items-end gap-1.5" aria-label="Chargement">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="mk-eq-bar w-2 rounded-full bg-pink" style={{ animationDelay: `${i * 120}ms` }} />
                ))}
              </span>
            </div>
          )}
          {p.status === "login" && (
            <div className="absolute inset-0 z-10 grid place-items-center px-6 text-center">
              <div className="space-y-4">
                <p className="text-xl font-bold">Connecte-toi pour chanter ce titre.</p>
                <LoginLink onClick={() => p.setExpanded(false)} className="btn-primary">
                  Se connecter
                </LoginLink>
              </div>
            </div>
          )}
          {p.status === "error" && <p className="absolute inset-x-0 top-1/3 z-10 px-6 text-center text-lg text-pink-soft">{p.error}</p>}
          {musician ? (
            <MusicianView notes={p.notes} chords={p.chords} pitch={p.pitch} getTime={p.getTime} loading={p.status === "loading"} tracks={p.tracks} active={p.active} onToggle={p.toggleTrack} mixing={p.mixing} onWarm={p.warmTracks}>
              <LyricsView lyrics={p.lyrics} chords={p.chords} showChords={showChords} pitch={p.pitch} getTime={p.getTime} syncRef={syncRef} />
            </MusicianView>
          ) : (
            <LyricsView lyrics={p.lyrics} chords={p.chords} showChords={showChords} pitch={p.pitch} getTime={p.getTime} syncRef={syncRef} />
          )}
        </div>

        {/* Panneau desktop : tonalité, accords, à suivre */}
        <aside className="relative hidden w-[380px] shrink-0 flex-col gap-5 overflow-y-auto p-6 lg:flex">
          <div className="rounded-[28px] bg-cream p-6 text-ink">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-xl font-extrabold">Tonalité</h3>
              {p.pitch !== 0 && (
                <button onClick={() => p.setPitch(0)} className="text-sm font-bold text-pink">
                  Revenir à l’original
                </button>
              )}
            </div>
            <PitchControl />
          </div>

          <div className="flex gap-2">
            <button onClick={toggleChords} className={`chip ${showChords ? "bg-yellow text-ink" : "bg-white/10"}`} aria-pressed={showChords}>
              <Icon name="piano" size={20} /> Accords
            </button>
            <button onClick={() => setMusician((v) => !v)} className={`chip ${musician ? "bg-pink text-white" : "bg-white/10"}`} aria-pressed={musician}>
              <InstrumentIcon name="guitar" size={20} /> Musicien
            </button>
          </div>
          <SyncControl value={sync} onChange={changeSync} className="justify-start" />

          {p.queue.length > 1 && (
            <div>
              <h3 className="mb-3 font-display text-lg font-bold">À suivre</h3>
              <ul className="space-y-1">
                {p.queue.map((q, i) => (
                  <li key={q.songId}>
                    <button
                      onClick={() => p.play(q, { queue: p.queue })}
                      className={`flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-white/10 ${i === p.index ? "bg-white/10" : ""}`}
                    >
                      <LetterTile text={q.title} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate font-bold ${i === p.index ? "text-pink" : ""}`}>{q.title}</span>
                        <span className="block truncate text-sm text-white/55">{q.artist}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {/* Contrôles */}
      <footer className="relative mx-auto w-full max-w-3xl px-5 pb-[calc(22px+env(safe-area-inset-bottom))] md:px-8 lg:max-w-none lg:pr-[404px]">
        <div className="mx-auto max-w-3xl">
          <input
            type="range"
            min={0}
            max={1000}
            value={p.duration ? Math.round((p.time / p.duration) * 1000) : 0}
            onChange={(e) => p.seek(Number(e.target.value) / 1000)}
            className="range-yellow w-full"
            style={{ ["--p" as string]: `${pct}%` }}
            aria-label="Position dans le titre"
          />
          <div className="mt-1 flex justify-between text-sm font-semibold tabular-nums text-white/70">
            <span>{formatTime(p.time)}</span>
            <span>{formatTime(p.duration)}</span>
          </div>
          <div className="mt-3 flex items-center justify-between md:justify-center md:gap-10">
            <button onClick={p.prev} disabled={p.index <= 0} className="grid size-11 place-items-center disabled:opacity-30 md:size-12" aria-label="Précédent">
              <Icon name="skip_previous" filled size={32} />
            </button>
            <button onClick={p.stop} className="grid size-11 place-items-center md:size-12" aria-label="Arrêter">
              <Icon name="stop" filled size={30} />
            </button>
            <button
              onClick={p.replay}
              disabled={p.status === "loading" || p.status === "error" || p.status === "login"}
              className="grid size-11 place-items-center disabled:opacity-30 md:size-12"
              aria-label="Rejouer le morceau"
              title="Rejouer depuis le début"
            >
              <Icon name="replay" size={30} />
            </button>
            <button
              onClick={p.toggle}
              disabled={p.status === "loading" || p.status === "error" || p.status === "login"}
              className="grid size-[76px] place-items-center rounded-full bg-pink shadow-[0_6px_0_0_var(--color-pink-deep)] disabled:opacity-50"
              aria-label={p.status === "playing" ? "Pause" : "Lecture"}
            >
              {p.status === "loading" ? (
                <span className="size-7 animate-spin rounded-full border-[3px] border-white/30 border-t-white" />
              ) : (
                <Icon name={p.status === "playing" ? "pause" : "play_arrow"} filled size={44} />
              )}
            </button>
            <button onClick={() => lib.toggleFavSong(song)} className="grid size-11 place-items-center md:size-12" aria-label={isFav ? "Retirer des favoris" : "Ajouter aux favoris"}>
              <Icon name="favorite" filled={isFav} size={30} className={isFav ? "text-pink" : ""} />
            </button>
            <button onClick={p.next} disabled={p.index >= p.queue.length - 1} className="grid size-11 place-items-center disabled:opacity-30 md:size-12" aria-label="Suivant">
              <Icon name="skip_next" filled size={32} />
            </button>
          </div>
        </div>
      </footer>

      {/* Feuille tonalité (mobile / tablette) */}
      <Sheet
        open={pitchOpen}
        onClose={() => setPitchOpen(false)}
        title="Tonalité"
        dark
        action={
          p.pitch !== 0 ? (
            <button onClick={() => p.setPitch(0)} className="text-sm font-bold text-pink">
              Revenir à l’original
            </button>
          ) : null
        }
      >
        <PitchControl onDone={() => setPitchOpen(false)} />
      </Sheet>
    </div>
  );
}
