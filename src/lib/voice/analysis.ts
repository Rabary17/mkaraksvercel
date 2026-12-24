import type { ChordSegment } from "@/lib/types";
import { hzToMidi, type PitchFrame } from "@/lib/voice/pitch";

/**
 * « Règle sur ma voix » : à partir de quelques secondes de chant sans musique, on retrouve
 * la gamme dans laquelle la personne chante et on en déduit de combien de demi-tons
 * décaler le karaoké pour qu'il la suive.
 */
const FR = ["Do", "Do♯", "Ré", "Mi♭", "Mi", "Fa", "Fa♯", "Sol", "La♭", "La", "Si♭", "Si"];
const ROOTS: Record<string, number> = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };

export const noteName = (midi: number) => `${FR[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
export const pitchClassName = (pc: number) => FR[((pc % 12) + 12) % 12];

/** Poids habituels des 12 notes d'une mélodie en majeur et en mineur (profils de Krumhansl), tonique en 0. */
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const DIATONIC = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1];
/** Majeur et relatif mineur réunis : sert à trouver la gamme d'une grille d'accords sans connaître son mode. */
const SCALE = MAJOR.map((m, i) => (m + MINOR[(i + 3) % 12]) / 2);

const rotate = (h: number[], k: number) => h.map((_, i) => h[(((i + k) % 12) + 12) % 12]);

function correlation(h: number[], p: number[]): number {
  const mh = h.reduce((a, b) => a + b, 0) / 12;
  const mp = p.reduce((a, b) => a + b, 0) / 12;
  let num = 0;
  let dh = 0;
  let dp = 0;
  for (let i = 0; i < 12; i++) {
    num += (h[i] - mh) * (p[i] - mp);
    dh += (h[i] - mh) ** 2;
    dp += (p[i] - mp) ** 2;
  }
  return dh && dp ? num / Math.sqrt(dh * dp) : 0;
}

const parseChord = (c?: string) => {
  const m = c?.match(/^([A-G][#b]?)(?::(maj|min))?$/i);
  const root = m ? ROOTS[m[1][0].toUpperCase() + m[1].slice(1)] : undefined;
  return root === undefined ? null : { root, minor: m![2]?.toLowerCase() === "min" };
};

/** Ce qu'on sait de l'harmonie du karaoké. */
export interface SongModel {
  /** Gamme de la chanson : sa tonique majeure (0 = Do). La mineur et Do majeur donnent 0. */
  scale: number;
  minor: boolean;
  /** Poids des 12 notes d'après les accords joués (null si la chanson n'a pas de fichier d'accords). */
  chordTones: number[] | null;
}

/** D'après les accords (pondérés par leur durée) ou, à défaut, la tonalité « D Major » de la fiche. */
export function songModel(chords: ChordSegment[], keyName?: string | null): SongModel | null {
  const tones = new Array<number>(12).fill(0);
  const major = new Array<number>(12).fill(0);
  const minor = new Array<number>(12).fill(0);
  let total = 0;
  for (const c of chords) {
    const ch = parseChord(c.chord_majmin);
    if (!ch) continue;
    const d = Math.max(0.1, (c.end ?? c.start + 1) - c.start);
    tones[ch.root] += d * 1.5; // la fondamentale pèse plus que la tierce et la quinte
    tones[(ch.root + (ch.minor ? 3 : 4)) % 12] += d;
    tones[(ch.root + 7) % 12] += d;
    (ch.minor ? minor : major)[ch.root] += d;
    total += d;
  }
  const k = keyName?.match(/^([A-G][#b]?)\s*(major|minor)?/i);
  const keyRoot = k ? ROOTS[k[1][0].toUpperCase() + k[1].slice(1)] : undefined;
  const keyMinor = k?.[2]?.toLowerCase() === "minor";
  if (total >= 8) {
    const scores = Array.from({ length: 12 }, (_, r) => correlation(rotate(tones, r), SCALE));
    const scale = scores.indexOf(Math.max(...scores));
    // Mode : celui de la fiche si elle désigne cette gamme, sinon l'accord de tonique le plus joué.
    const fromKey = keyRoot !== undefined && (keyMinor ? (keyRoot + 3) % 12 : keyRoot) === scale;
    return { scale, minor: fromKey ? keyMinor : minor[(scale + 9) % 12] > major[scale], chordTones: tones };
  }
  if (keyRoot === undefined) return null;
  return { scale: keyMinor ? (keyRoot + 3) % 12 : keyRoot, minor: keyMinor, chordTones: null };
}

export interface VoiceResult {
  ok: boolean;
  /** Pourquoi l'analyse n'a pas abouti. */
  reason?: "silence" | "court" | "flou";
  /** Secondes de voix nette entendues. */
  voiced: number;
  /** Durée chantée sur chacune des 12 notes (Do = 0), accordage corrigé. */
  notes: number[];
  /** Note la plus grave et la plus aiguë réellement chantées (hors extrêmes isolés), en MIDI. */
  low: number;
  high: number;
  /** Écart d'accordage de la voix par rapport au diapason, en centièmes de demi-ton. */
  cents: number;
}

/** `frames` : une mesure toutes les `frameSeconds` secondes (null = pas de note). */
export function analyseVoice(frames: (PitchFrame | null)[], frameSeconds: number): VoiceResult {
  const notes = frames.filter((f): f is PitchFrame => !!f && f.clarity >= 0.85).map((f) => hzToMidi(f.freq));
  const voiced = notes.length * frameSeconds;
  const empty: VoiceResult = { ok: false, voiced, notes: [], low: 0, high: 0, cents: 0 };
  if (voiced < 0.8) return { ...empty, reason: "silence" };
  if (voiced < 3) return { ...empty, reason: "court" };

  // On chante rarement pile au diapason sans musique : on mesure le décalage moyen (moyenne circulaire) et on le retire.
  let sx = 0;
  let sy = 0;
  for (const n of notes) {
    const a = (n - Math.round(n)) * 2 * Math.PI;
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  const offset = Math.atan2(sy, sx) / (2 * Math.PI);
  const hist = new Array<number>(12).fill(0);
  for (const n of notes) hist[((Math.round(n - offset) % 12) + 12) % 12] += 1;

  const sorted = notes.map((n) => n - offset).sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const used = hist.filter((h) => h / notes.length > 0.04).length;
  const result: VoiceResult = { ok: true, voiced, notes: hist, low: Math.round(at(0.05)), high: Math.round(at(0.95)), cents: Math.round(offset * 100) };
  // Moins de 4 notes différentes : pas assez de matière pour reconnaître une gamme.
  return used < 4 ? { ...result, ok: false, reason: "flou" } : result;
}

export interface ShiftChoice {
  /** Demi-tons à appliquer au karaoké, de −6 à +5. */
  shift: number;
  score: number;
}

/**
 * Classe les 12 décalages possibles : pour chacun, on ramène les notes chantées dans la tonalité
 * du karaoké et on regarde si elles tombent dans sa gamme, sur les notes fortes de son mode et
 * sur celles de ses accords. Le premier est appliqué ; le second sert de « autre proposition »,
 * car une mélodie sans 4e ni 7e degré (fréquent) laisse deux gammes voisines possibles.
 */
export function rankShifts(voice: VoiceResult, song: SongModel): ShiftChoice[] {
  const total = voice.notes.reduce((a, b) => a + b, 0) || 1;
  const mode = rotate(song.minor ? rotate(MINOR, 3) : MAJOR, -song.scale);
  const diatonic = rotate(DIATONIC, -song.scale);
  return Array.from({ length: 12 }, (_, k) => {
    const back = rotate(voice.notes, k); // notes chantées, redescendues de k demi-tons
    const inScale = back.reduce((a, b, i) => a + b * diatonic[i], 0) / total;
    const shift = k > 5 ? k - 12 : k;
    // À égalité de justesse, on préfère le plus petit déplacement : un grand écart abîme toujours un peu le son.
    const score = inScale * 2 + correlation(back, mode) + (song.chordTones ? 1.5 * correlation(back, song.chordTones) : 0) - 0.02 * Math.abs(shift);
    return { shift, score };
  }).sort((a, b) => b.score - a.score);
}
