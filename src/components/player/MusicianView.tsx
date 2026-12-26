"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { INSTRUMENTS, type ChordSegment, type DrumHit, type Instrument, type Note, type SongNotes, type TrackName } from "@/lib/types";
import { transposeChord } from "./chords";
import { INSTRUMENT_LABELS, InstrumentIcon } from "./InstrumentIcon";

const NAMES = ["Do", "Do#", "Ré", "Mi♭", "Mi", "Fa", "Fa#", "Sol", "La♭", "La", "Si♭", "Si"];
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const noteName = (midi: number) => NAMES[((midi % 12) + 12) % 12];

const TRACK_LABELS: Record<string, string> = {
  drums: "Batterie",
  bass: "Basse",
  guitar: "Guitare",
  piano: "Clavier",
  other: "Autres",
  voice: "Voix",
};

/** Accord formé par les notes qui sonnent (classes de hauteur) : majeur ou mineur, sinon rien. */
function chordOf(midis: number[]): string | null {
  const pcs = [...new Set(midis.map((m) => ((m % 12) + 12) % 12))];
  if (pcs.length < 3) return null;
  for (const root of pcs) {
    const has = (i: number) => pcs.includes((root + i) % 12);
    if (has(7) && has(4)) return NAMES[root];
    if (has(7) && has(3)) return `${NAMES[root]} m`;
  }
  return null;
}

/** Notes tenues : durée minimale affichée (s), et silence au plus (s) entre deux mêmes notes pour n'en faire qu'une. */
const LONG = 1;
const GAP = 0.35;

/**
 * Vue simplifiée : les notes très brèves (croches, ornements) sont mal relevées et brouillent l'écran. On réunit les
 * répétitions rapprochées d'une même note en une seule note tenue, puis on ne garde que celles d'au moins `LONG` s.
 */
function longNotes(list: Note[]): Note[] {
  const by = new Map<number, Note[]>();
  for (const n of list) {
    const g = by.get(n[2]);
    if (g) g.push(n);
    else by.set(n[2], [n]);
  }
  const out: Note[] = [];
  for (const [midi, ns] of by) {
    ns.sort((a, b) => a[0] - b[0]);
    let start = ns[0][0];
    let end = start + ns[0][1];
    for (const n of ns.slice(1)) {
      if (n[0] - end <= GAP) end = Math.max(end, n[0] + n[1]);
      else {
        if (end - start >= LONG) out.push([start, end - start, midi]);
        start = n[0];
        end = n[0] + n[1];
      }
    }
    if (end - start >= LONG) out.push([start, end - start, midi]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const WINDOW = 6; // secondes visibles
const HEAD = 0.22; // position de la tête de lecture (part de la largeur)
const LANES: { id: DrumHit[1]; label: string; color: string }[] = [
  { id: "h", label: "Charleston", color: "#ffd23f" },
  { id: "s", label: "Caisse claire", color: "#ff4d8d" },
  { id: "k", label: "Grosse caisse", color: "#2ec4b6" },
];

interface Props {
  notes: SongNotes | null;
  chords: ChordSegment[];
  /** Demi-tons de transposition : les notes affichées suivent le ton choisi (la batterie n'en a pas). */
  pitch: number;
  getTime: () => number;
  loading: boolean;
  /** Pistes séparées du titre, celles qui jouent, la commande pour en couper / remettre une, et « pistes en préparation ». */
  tracks: TrackName[];
  active: TrackName[];
  onToggle: (name: TrackName) => void;
  mixing: boolean;
  /** Prévenu à l'ouverture (vrai) et à la fermeture (faux) : le lecteur prépare alors les pistes d'avance. */
  onWarm: (on: boolean) => void;
  /** Affiché à la place des notes quand « Aucun » est choisi (les paroles). */
  children?: React.ReactNode;
}

/**
 * Mode musicien : les notes de l'instrument choisi défilent vers la tête de lecture, dans le ton en cours.
 * Instruments à hauteur : rouleau de notes (nom de la note dans chaque barre) + clavier où s'allument les notes jouées.
 * Batterie : trois lignes (charleston, caisse claire, grosse caisse).
 */
export function MusicianView({ notes, chords, pitch, getTime, loading, tracks, active: activeTracks, onToggle, mixing, onWarm, children }: Props) {
  const available = useMemo(() => INSTRUMENTS.filter((i) => notes?.instruments[i]), [notes]);
  const [chosen, setChosen] = useState<Instrument | "none" | null>(null);
  const [allNotes, setAllNotes] = useState(false);
  const none = chosen === "none";
  const inst = none ? null : chosen && available.includes(chosen) ? chosen : (available[0] ?? null);
  const data = inst ? notes!.instruments[inst]! : null;
  const shown = useMemo(() => (allNotes ? (data?.notes ?? []) : longNotes(data?.notes ?? [])), [data, allNotes]);
  const hasTracks = tracks.length > 0;
  useEffect(() => {
    if (!hasTracks) return;
    onWarm(true);
    return () => onWarm(false);
  }, [hasTracks, onWarm]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const nowRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !data) return;
    const ctx = cv.getContext("2d")!;
    const list: Note[] = shown;
    const hits: DrumHit[] = data.hits ?? [];
    // Étendue des hauteurs (ton d'origine) : calculée une fois, avec une marge, au moins deux octaves.
    let lo = 127;
    let hi = 0;
    for (const n of list) {
      if (n[2] < lo) lo = n[2];
      if (n[2] > hi) hi = n[2];
    }
    if (hi - lo < 23) {
      const mid = Math.round((hi + lo) / 2);
      lo = mid - 12;
      hi = mid + 11;
    }
    lo -= 2;
    hi += 2;
    let raf = 0;
    let lastLabel = "\u0000"; // jamais égal à un vrai libellé : le premier dessin écrit toujours

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const t = getTime();
      const pps = w / WINDOW;
      const x0 = w * HEAD;
      const tx = (s: number) => x0 + (s - t) * pps;
      const t1 = t + WINDOW * (1 - HEAD);
      const t0 = t - WINDOW * HEAD;
      const active: number[] = [];

      if (data.mode === "drums") {
        const laneH = h / LANES.length;
        ctx.font = "600 12px system-ui, sans-serif";
        LANES.forEach((lane, li) => {
          const y = laneH * (li + 0.5);
          ctx.strokeStyle = "rgba(255,255,255,0.12)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
          ctx.fillStyle = "rgba(255,255,255,0.55)";
          ctx.fillText(lane.label, 8, y - laneH * 0.32);
          let hot = false;
          for (const [s, id] of hits) {
            if (id !== lane.id || s < t0 - 0.2 || s > t1) continue;
            const near = Math.abs(s - t) < 0.07;
            hot ||= near;
            ctx.globalAlpha = s < t ? 0.3 : 1;
            ctx.fillStyle = lane.color;
            ctx.beginPath();
            ctx.arc(tx(s), y, near ? Math.min(18, laneH * 0.3) : Math.min(11, laneH * 0.2), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          if (hot) {
            ctx.fillStyle = lane.color;
            ctx.globalAlpha = 0.18;
            ctx.fillRect(0, laneH * li, w, laneH);
            ctx.globalAlpha = 1;
          }
        });
      } else {
        const kbH = Math.min(84, h * 0.26);
        const rollH = h - kbH - 8;
        const span = hi - lo + 1;
        const rowH = rollH / span;
        const yOf = (m: number) => rollH - (m - lo + 1) * rowH;
        // lignes des touches noires, pour se repérer (elles suivent la transposition)
        for (let m = lo; m <= hi; m++) {
          if (BLACK[(((m + pitch) % 12) + 12) % 12]) {
            ctx.fillStyle = "rgba(255,255,255,0.045)";
            ctx.fillRect(0, yOf(m), w, rowH);
          }
        }
        ctx.font = `700 ${Math.max(9, Math.min(13, rowH * 0.9))}px system-ui, sans-serif`;
        ctx.textBaseline = "middle";
        for (const [s, d, m] of list) {
          if (s + d < t0 || s > t1) continue;
          const on = s <= t && t < s + d;
          if (on) active.push(m + pitch);
          const x = tx(s);
          const bw = Math.max(4, d * pps - 2);
          const y = yOf(m);
          ctx.globalAlpha = s + d < t ? 0.3 : 1;
          ctx.fillStyle = on ? "#ffd23f" : "#ff4d8d";
          const bh = Math.max(3, rowH - 2);
          if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(x, y + 1, bw, bh, Math.min(6, rowH / 2));
            ctx.fill();
          } else ctx.fillRect(x, y + 1, bw, bh); // navigateurs anciens (certaines TV)
          if (bw > 26 && rowH >= 9) {
            ctx.fillStyle = on ? "#1b1b2f" : "#fff";
            ctx.fillText(noteName(m + pitch), x + 5, y + rowH / 2 + 0.5);
          }
        }
        ctx.globalAlpha = 1;

        // clavier : mêmes notes, de lo à hi (transposées)
        const ky = h - kbH;
        const first = lo + pitch;
        const last = hi + pitch;
        const whites: number[] = [];
        for (let m = first; m <= last; m++) if (!BLACK[((m % 12) + 12) % 12]) whites.push(m);
        const ww = w / whites.length;
        whites.forEach((m, i) => {
          ctx.fillStyle = active.includes(m) ? "#ffd23f" : "#f6f1e7";
          ctx.fillRect(i * ww + 0.5, ky, ww - 1, kbH);
          if (m % 12 === 0 && ww > 12) {
            ctx.fillStyle = "rgba(27,27,47,0.55)";
            ctx.font = "600 10px system-ui, sans-serif";
            ctx.fillText("Do", i * ww + 3, ky + kbH - 9);
          }
        });
        whites.forEach((m, i) => {
          const b = m + 1;
          if (b > last || !BLACK[((b % 12) + 12) % 12]) return;
          ctx.fillStyle = active.includes(b) ? "#ff4d8d" : "#1b1b2f";
          ctx.fillRect((i + 1) * ww - ww * 0.3, ky, ww * 0.6, kbH * 0.6);
        });
      }

      // tête de lecture
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillRect(x0 - 1, 0, 2, data.mode === "drums" ? h : h - Math.min(84, h * 0.26) - 8);

      // note(s) et accord du moment, en texte (mis à jour seulement quand ça change)
      const chord = chords.find((c) => c.start <= t && t < c.end)?.chord_majmin;
      const own = data.chords?.find((c) => c[0] <= t && t < c[1])?.[2]; // accord de la piste choisie, calculé à la fabrication
      const label =
        (data.mode === "drums" ? "" : [...new Set(active.sort((a, b) => a - b).map(noteName))].join(" · ") || "—") +
        (own ? `   |   accord ${INSTRUMENT_LABELS[inst!].toLowerCase()} : ${transposeChord(own, pitch)}` : data.mode === "poly" && chordOf(active) ? `   =   ${chordOf(active)}` : "") +
        (chord && chord !== "N" ? `   |   morceau : ${transposeChord(chord, pitch)}` : "");
      if (label !== lastLabel && nowRef.current) {
        nowRef.current.textContent = label;
        lastLabel = label;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [data, shown, pitch, getTime, chords, inst]);

  const soundRow = hasTracks && (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm" role="group" aria-label="Pistes qui jouent">
      <span className="text-white/60">Son :</span>
      {tracks.map((t) => {
        const on = activeTracks.includes(t);
        return (
          <button
            key={t}
            onClick={() => onToggle(t)}
            aria-pressed={on}
            title={on ? `Couper : ${TRACK_LABELS[t]}` : `Remettre : ${TRACK_LABELS[t]}`}
            className={`chip ${on ? "bg-teal text-ink" : "bg-white/10 text-white/50 line-through"}`}
          >
            <InstrumentIcon name={t as Instrument} size={18} /> {TRACK_LABELS[t]}
          </button>
        );
      })}
      {mixing && <span className="text-yellow">préparation des pistes…</span>}
    </div>
  );

  if (!notes || available.length === 0) {
    return (
      <div className="grid flex-1 place-items-center px-8 text-center text-white/70">
        <p className="max-w-md text-lg">
          {loading ? "Chargement…" : "Ce titre n’a pas encore les notes des instruments. Elles sont enregistrées à la création automatique du karaoké."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-2 pt-3 md:px-8">
      <div className="flex flex-wrap justify-center gap-2" role="tablist" aria-label="Instrument">
        {available.map((i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === inst}
            onClick={() => setChosen(i)}
            className={`chip ${i === inst ? "bg-pink text-white" : "bg-white/10"}`}
          >
            <InstrumentIcon name={i} size={20} /> {INSTRUMENT_LABELS[i]}
          </button>
        ))}
        <button
          role="tab"
          aria-selected={none}
          onClick={() => setChosen("none")}
          className={`chip ${none ? "bg-pink text-white" : "bg-white/10"}`}
          title="N’afficher aucun instrument (les paroles reviennent)"
        >
          Aucun
        </button>
      </div>
      {soundRow}
      {none ? (
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      ) : (
        <>
          <p ref={nowRef} className="h-7 text-center font-display text-xl font-extrabold text-yellow tabular-nums" aria-live="off" />
          <canvas ref={canvas} className="min-h-0 w-full flex-1 rounded-2xl bg-black/25" />
          <p className="text-center text-xs text-white/50">
            {data && data.mode !== "drums" && (
              <button
                onClick={() => setAllNotes((v) => !v)}
                aria-pressed={allNotes}
                className="mr-2 rounded-full bg-white/10 px-3 py-1 font-bold text-white/80 hover:bg-white/20"
              >
                {allNotes ? "Revenir aux notes tenues (1 s et plus)" : "Afficher toutes les notes"}
              </button>
            )}
            {data && data.mode !== "drums" && !allNotes && shown.length === 0 ? "Aucune note tenue ici : touche le bouton pour tout voir. " : ""}
            {data?.mode === "drums"
              ? "La batterie ne change pas avec le ton."
              : pitch !== 0
                ? `Notes affichées dans le ton choisi (${pitch > 0 ? "+" : ""}${pitch}).`
                : "Notes dans le ton d’origine : elles suivent le réglage du ton."}
            {data?.mode === "mono" && inst !== "voice" && inst !== "bass" ? " Ligne principale seulement." : ""}
          </p>
        </>
      )}
    </div>
  );
}
