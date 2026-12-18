"use client";
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { ChordSegment, LyricLine } from "@/lib/types";
import { chordsOverWords, transposeChord } from "./chords";

/**
 * Paroles du lecteur plein écran, animées à 60 i/s SANS rendu React.
 *
 * React ne dessine la liste qu'une fois par titre (ou quand on change accords /
 * tonalité). Ensuite une boucle requestAnimationFrame lit l'horloge du lecteur
 * et écrit directement dans le DOM. Tout part d'UNE seule grandeur continue, la
 * position de défilement :
 *   - elle suit la ligne en cours avec un ressort amorti (départ et arrivée en
 *     douceur, jamais d'à-coup, même si deux lignes s'enchaînent vite) ;
 *   - la taille et la luminosité de chaque ligne se déduisent de sa distance à
 *     cette position : elles évoluent donc exactement avec le défilement ;
 *   - les mots de la ligne en cours se remplissent de gauche à droite (--p),
 *     et la couleur d'une ligne terminée s'estompe au lieu de s'éteindre.
 * Coût par image : une vingtaine d'écritures de style, quel que soit le titre.
 */

/** La ligne suivante commence à monter ce délai avant son début (s). */
const LEAD = 0.38;
/** Raideur du ressort (rad/s) : ~0,6 s pour se poser. Plus bas = plus coulé, plus de retard. */
const OMEGA = 7.5;
/** Un mot très court reste lisible : sa mise en couleur dure au moins ça (s). */
const MIN_WORD = 0.22;
/** Nombre de lignes, de part et d'autre, dont l'aspect est recalculé à chaque image. */
const REACH = 4;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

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
    let touchedMax = -1; // plus loin que cette ligne, aucun mot n'a jamais été coloré
    let y = Number.NaN; // position de défilement (centre visé, en px dans la liste)
    let v = 0;
    let lastNow = 0;
    let lastY = Number.NaN;
    let styled: number[] = [];

    const resetWords = (i: number) => {
      for (const w of wordEls.current[i] ?? []) {
        w.style.setProperty("--p", "0%");
        w.style.opacity = "0";
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const box = boxRef.current;
      const list = listRef.current;
      const c = centers.current;
      if (!box || !list || !c.length) return;
      const dt = Math.min((now - (lastNow || now)) / 1000, 1 / 20);
      lastNow = now;

      const t = getTime() - (syncRef.current ?? 0);
      const idx = lineAt(lyrics, t);
      const nextStart = lyrics[idx + 1]?.start;

      // 1. Changement de ligne : états (la couleur d'une ligne finie s'estompe en CSS).
      if (idx !== prevLine) {
        const els = lineEls.current;
        for (let i = 0; i < els.length; i++) els[i].dataset.state = i < idx ? "past" : i === idx ? "active" : "next";
        // Retour en arrière : les lignes redevenues « à venir » repartent sans couleur.
        for (let i = idx + 1; i <= touchedMax; i++) resetWords(i);
        if (idx >= 0) resetWords(idx);
        touchedMax = idx;
        prevLine = idx;
      }

      // 2. Défilement : ressort amorti vers la ligne visée.
      const aim = nextStart !== undefined && t >= nextStart - LEAD ? idx + 1 : Math.max(0, idx);
      const target = c[Math.min(c.length - 1, aim)];
      if (Number.isNaN(y) || Math.abs(target - y) > box.clientHeight * 1.5) {
        y = target; // premier affichage ou grand saut dans le titre : on se place d'emblée
        v = 0;
      } else {
        // Amortissement critique, intégré en deux demi-pas (stable même à 30 i/s).
        for (let k = 0; k < 2; k++) {
          const h = dt / 2;
          v += (OMEGA * OMEGA * (target - y) - 2 * OMEGA * v) * h;
          y += v * h;
        }
      }
      const ty = Math.round((y - box.clientHeight / 2) * 4) / 4;
      if (ty !== lastY) {
        list.style.transform = `translate3d(0, ${-ty}px, 0)`;
        lastY = ty;
      }

      // 3. Aspect des lignes, d'après leur distance (en lignes) à la position de défilement.
      let k = 0;
      while (k < c.length - 2 && c[k + 1] <= y) k++;
      const span = c.length > 1 ? c[k + 1] - c[k] : 1;
      const pos = c.length > 1 ? k + (y - c[k]) / (span || 1) : 0;
      const from = Math.max(0, Math.floor(pos) - REACH);
      const to = Math.min(c.length - 1, Math.ceil(pos) + REACH);
      const now_: number[] = [];
      for (let i = from; i <= to; i++) {
        const rel = pos - i; // > 0 : ligne déjà passée
        const d = Math.abs(rel);
        const e = smoothstep(1 - d); // mise au point : 1 au centre, 0 à une ligne d'écart
        const far = smoothstep((d - 1) / 2.5); // au-delà : fondu progressif vers le bord
        const base = (rel > 0 ? 0.36 : 0.52) - 0.2 * far;
        const el = lineEls.current[i];
        if (!el) continue;
        el.style.setProperty("--e", e.toFixed(3));
        el.style.setProperty("--a", (base + (1 - base) * e).toFixed(3));
        now_.push(i);
      }
      for (const i of styled) {
        if (i < from || i > to) {
          lineEls.current[i]?.style.setProperty("--e", "0");
          lineEls.current[i]?.style.setProperty("--a", "0.3");
        }
      }
      styled = now_;

      // 4. Mots de la ligne en cours : remplissage continu, de gauche à droite.
      if (idx >= 0) {
        const words = lyrics[idx].words;
        const els = wordEls.current[idx] ?? [];
        for (let j = 0; j < els.length; j++) {
          const w = words[j];
          if (!w) continue;
          // Le mot se remplit jusqu'au début du suivant s'ils se touchent presque : pas de « trou ».
          const end = Math.max(w.end, w.start + MIN_WORD);
          const p = clamp01((t - w.start) / (end - w.start));
          els[j].style.setProperty("--p", `${(p * 130).toFixed(1)}%`);
          els[j].style.opacity = t >= w.start - 0.04 ? "1" : "0";
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lyrics, getTime, syncRef]);

  return (
    <div
      ref={boxRef}
      className="min-h-0 flex-1 overflow-hidden px-5 text-center [mask-image:linear-gradient(transparent,black_18%,black_82%,transparent)] md:px-12"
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
