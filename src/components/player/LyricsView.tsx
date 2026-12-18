"use client";
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { ChordSegment, LyricLine } from "@/lib/types";
import { chordsOverWords, transposeChord } from "./chords";

/**
 * Paroles du lecteur plein écran, animées à 60 i/s SANS rendu React.
 *
 * React ne dessine la liste qu'une fois par titre (ou quand on change accords /
 * tonalité). Ensuite une boucle requestAnimationFrame lit l'horloge lissée du
 * lecteur et écrit directement dans le DOM :
 *   - la progression de chaque mot de la ligne en cours (--p, masque CSS) ;
 *   - la mise au point des lignes (--e : taille et opacité), en fondu continu ;
 *   - le défilement, interpolé entre deux lignes (aucune transition CSS à rattraper).
 * Coût par image : une dizaine d'écritures de style, quel que soit le nombre de lignes.
 */

/** Durée du passage d'une ligne à la suivante, avant son début (s). */
const ANTICIPATION = 0.55;
/** Un mot très court reste lisible : sa mise en couleur dure au moins ça (s). */
const MIN_WORD = 0.18;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Accélération puis freinage doux, pour le défilement. */
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** Dernière ligne commencée à l'instant t (recherche dichotomique). */
function lineAt(lines: LyricLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

interface Props {
  lyrics: LyricLine[];
  chords: ChordSegment[];
  showChords: boolean;
  pitch: number;
  /** Horloge du lecteur (position entendue, en s). */
  getTime: () => number;
  /** Réglage de synchro (s) : positif = surlignage plus tard. */
  syncRef: React.RefObject<number>;
}

export const LyricsView = memo(function LyricsView({ lyrics, chords, showChords, pitch, getTime, syncRef }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const wordChords = showChords ? chordsOverWords(lyrics, chords) : null;

  /** Centres verticaux des lignes, mesurés hors boucle (relus au redimensionnement). */
  const centers = useRef<number[]>([]);
  const lineEls = useRef<HTMLElement[]>([]);
  const wordEls = useRef<HTMLElement[][]>([]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const lines = Array.from(list.querySelectorAll<HTMLElement>("[data-line]"));
      lineEls.current = lines;
      wordEls.current = lines.map((l) => Array.from(l.querySelectorAll<HTMLElement>(".karaoke-over")));
      // offsetTop/Height ignorent les transformations : mesure stable même pendant l'animation.
      centers.current = lines.map((l) => l.offsetTop + l.offsetHeight / 2);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    if (boxRef.current) ro.observe(boxRef.current);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [lyrics, showChords, pitch]);

  useEffect(() => {
    if (!lyrics.length) return;
    let raf = 0;
    let prevLine = -2;
    let prevFocus: number[] = [];
    let lastY = Number.NaN;

    const resetWords = (i: number) => {
      for (const w of wordEls.current[i] ?? []) {
        w.style.setProperty("--p", "0%");
        w.style.opacity = "0";
      }
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const box = boxRef.current;
      const list = listRef.current;
      if (!box || !list || !lineEls.current.length) return;

      const t = getTime() - (syncRef.current ?? 0);
      const idx = lineAt(lyrics, t);
      const nextStart = lyrics[idx + 1]?.start;
      const ramp = nextStart === undefined ? 0 : clamp01((t - (nextStart - ANTICIPATION)) / ANTICIPATION);

      // 1. Changement de ligne : on éteint les mots de l'ancienne.
      if (idx !== prevLine) {
        if (prevLine >= 0) resetWords(prevLine);
        for (let i = 0; i < lineEls.current.length; i++) {
          lineEls.current[i].dataset.state = i < idx ? "past" : i === idx ? "active" : "next";
        }
        prevLine = idx;
      }

      // 2. Mise au point : seules la ligne en cours et la suivante bougent.
      const focus: [number, number][] = [];
      if (idx >= 0) focus.push([idx, nextStart === undefined ? 1 : 1 - ramp]);
      if (idx + 1 < lyrics.length) focus.push([idx + 1, idx < 0 ? clamp01((t - (lyrics[0].start - ANTICIPATION)) / ANTICIPATION) : ramp]);
      const touched = focus.map(([i]) => i);
      for (const i of prevFocus) if (!touched.includes(i)) lineEls.current[i]?.style.setProperty("--e", "0");
      for (const [i, e] of focus) lineEls.current[i]?.style.setProperty("--e", e.toFixed(3));
      prevFocus = touched;

      // 3. Mots de la ligne en cours : remplissage continu, de gauche à droite.
      if (idx >= 0) {
        const words = lyrics[idx].words;
        const els = wordEls.current[idx] ?? [];
        for (let j = 0; j < els.length; j++) {
          const w = words[j];
          if (!w) continue;
          const p = clamp01((t - w.start) / Math.max(w.end - w.start, MIN_WORD));
          els[j].style.setProperty("--p", `${(p * 112).toFixed(1)}%`);
          els[j].style.opacity = t >= w.start ? "1" : "0";
        }
      }

      // 4. Défilement : glissement continu de la ligne en cours vers la suivante.
      const c = centers.current;
      const from = c[Math.max(0, idx)] ?? 0;
      const to = c[Math.min(c.length - 1, Math.max(0, idx + 1))] ?? from;
      const center = idx < 0 ? c[0] ?? 0 : from + (to - from) * easeInOut(ramp);
      const y = Math.round((center - box.clientHeight / 2) * 2) / 2; // demi-pixel : pas de flou
      if (y !== lastY) {
        list.style.transform = `translate3d(0, ${-y}px, 0)`;
        lastY = y;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lyrics, getTime, syncRef]);

  return (
    <div
      ref={boxRef}
      className="min-h-0 flex-1 overflow-hidden px-5 text-center [mask-image:linear-gradient(transparent,black_12%,black_88%,transparent)] md:px-12"
    >
      <div ref={listRef} className="relative mx-auto max-w-3xl space-y-3 py-[30dvh] will-change-transform md:space-y-5">
        {lyrics.map((line, i) => (
          <div key={i} data-line={i} data-state="next" className="lyric-row">
            <p className="lyric-line font-extrabold">
              {line.words.map((w, j) => {
                const chord = wordChords?.[i]?.[j];
                return (
                  <span key={j} className={`relative inline-block ${chord ? "pt-[1.1em]" : ""}`}>
                    {chord && (
                      <span className="absolute top-0 left-0 text-[0.7em] font-extrabold text-yellow">{transposeChord(chord, pitch)}</span>
                    )}
                    <span className="relative inline-block">
                      {w.word}
                      <span aria-hidden className="karaoke-over">
                        {w.word}
                      </span>
                    </span>
                    &nbsp;
                  </span>
                );
              })}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
});
