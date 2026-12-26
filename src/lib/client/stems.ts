/**
 * Pistes séparées du mode musicien : l'appli reçoit un fichier par instrument et les joue TOUTES EN MÊME TEMPS,
 * chacune avec son volume. Couper ou remettre un instrument ne refabrique rien : son volume passe à 0 ou à 1, le
 * changement s'entend dans le dixième de seconde.
 *
 *  - préparation (une fois par titre et par ton, `StemMixer.prepare`) : chaque piste est décodée puis, si le ton est
 *    changé, transposée à part (SoundTouch, dans des fils séparés). La batterie et le décompte ne sont jamais décalés ;
 *    la basse est décalée de ce qui garde sa note de base dans 41–165 Hz (à l'octave près). Même principe que les
 *    versions fabriquées (scripts/karaoke/tonalite.py), avec le moteur du navigateur ;
 *  - lecture (`StemPlayer`) : un seul nœud audio additionne les pistes, avec un volume par piste.
 *
 * Mémoire : les pistes prêtes sont gardées en 16 bits, soit environ 40 Mo par piste de 4 minutes (≈ 250 Mo pour six
 * pistes). Un seul ton est gardé à la fois.
 */
import { TRACK_NAMES, type SongManifest, type SongNotes, type TrackName } from "@/lib/types";
import { decodeAudio, decryptMedia } from "./decrypt";
import { getEncryptedFile } from "./offline";

type Tracks = NonNullable<SongManifest["tracks"]>;

/** Pistes que l'on peut couper ou remettre, dans l'ordre d'affichage (le décompte « clic » est toujours joué). */
export const MIX_TRACKS: TrackName[] = ["drums", "bass", "guitar", "piano", "other", "voice"];
/** Par défaut : tout l'instrumental, sans la voix d'origine (c'est un karaoké). */
export const defaultActive = (tracks: Tracks): TrackName[] => MIX_TRACKS.filter((t) => t !== "voice" && tracks[t]);

/** Décalage réel de la basse pour une transposition de n demi-tons (voir tonalite.py, `decalage_basse`). */
export function bassShift(f0: number | null, n: number, low = 41, high = 165): number {
  if (!f0) return n;
  let best: [number, number, number] | null = null;
  for (const k of [-2, -1, 0, 1, 2]) {
    const d = n + 12 * k;
    const f = f0 * 2 ** (d / 12);
    const dist = f >= low && f <= high ? 0 : Math.min(Math.abs(Math.log2(f / low)), Math.abs(Math.log2(f / high)));
    if (!best || dist < best[0] || (dist === best[0] && Math.abs(d) < best[1])) best = [dist, Math.abs(d), d];
  }
  return best![2];
}

/** Note de base médiane de la basse (Hz), d'après ses notes enregistrées ; null si inconnue. */
export function bassF0(notes: SongNotes | null): number | null {
  const list = notes?.instruments.bass?.notes;
  if (!list || list.length < 8) return null;
  const midi = list.map((n) => n[2]).sort((a, b) => a - b)[list.length >> 1];
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Une piste prête à jouer : 16 bits, deux canaux, à la cadence du contexte audio. */
export interface Stem {
  l: Int16Array;
  r: Int16Array;
}
export interface StemSet {
  /** Ton inclus dans ces pistes (demi-tons). */
  tone: number;
  stems: Map<TrackName, Stem>;
  /** Longueur du titre en échantillons (la plus longue piste, décompte mis à part). */
  length: number;
}

/** Ce que le lecteur attend d'un moteur de lecture : `PitchShifter` (fichier unique) ou `StemPlayer` (pistes). */
export interface Engine {
  pitchSemitones: number;
  /** Position dans le titre, de 0 à 1. */
  percentagePlayed: number;
  readonly duration: number;
  connect(node: AudioNode): void;
  disconnect(): void;
  on(event: "play", cb: (detail: { timePlayed: number }) => void): void;
  off(event?: "play"): void;
  /** Taille du tampon de calcul, en échantillons (absente : celle de SoundTouch). */
  readonly bufferFrames?: number;
  /** Pistes qui doivent sonner (moteur à pistes seulement) : effet immédiat. */
  setActive?(active: TrackName[]): void;
}

/* ---- Conversion / transposition dans des fils à part ---- */
const POOL = 2;
const workers: Worker[] = [];
let seq = 0;
const waiting = new Map<number, (r: Stem) => void>();

/** Piste flottante → piste 16 bits, transposée de `semitones` (0 : simple conversion). */
function convert(left: Float32Array, right: Float32Array, semitones: number): Promise<Stem> {
  const id = ++seq;
  const slot = id % POOL;
  if (!workers[slot]) {
    const w = new Worker(new URL("./stem-shift.worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (e: MessageEvent<{ id: number; left: Int16Array; right: Int16Array }>) => {
      waiting.get(e.data.id)?.({ l: e.data.left, r: e.data.right });
      waiting.delete(e.data.id);
    };
    workers[slot] = w;
  }
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    workers[slot].postMessage({ id, left, right, semitones }, [left.buffer, right.buffer]);
  });
}

export class StemMixer {
  private bytes = new Map<TrackName, Promise<ArrayBuffer>>();
  private ready: StemSet | null = null;
  private pending: { tone: number; p: Promise<StemSet | null> } | null = null;
  /** Appareil à petite mémoire : les pistes ne sont préparées qu'à la demande (première coupure), pas d'avance. */
  readonly light: boolean;

  constructor(
    private ctx: AudioContext,
    private tracks: Tracks,
  ) {
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.light = (mem ?? 4) < 4;
  }

  /** Une préparation est en cours. */
  get busy(): boolean {
    return this.pending !== null;
  }

  private async decode(name: TrackName): Promise<AudioBuffer> {
    const f = this.tracks[name]!;
    if (!this.bytes.has(name))
      this.bytes.set(
        name,
        getEncryptedFile(f.src).then((b) => decryptMedia(b, f.key)),
      );
    // decodeAudioData vide le tampon qu'on lui donne : on lui passe une copie, l'original (≈ 2 Mo) ressert au ton suivant.
    return decodeAudio(this.ctx, (await this.bytes.get(name)!).slice(0));
  }

  /**
   * Toutes les pistes du titre, prêtes à jouer au ton `tone`. Immédiat si ce ton est déjà prêt ; deux demandes pour
   * le même ton partagent le même travail. `stale` : vrai quand ce ton n'est plus voulu (autre titre, autre ton) ;
   * on abandonne alors (null).
   */
  prepare(tone: number, f0Bass: number | null, stale: () => boolean): Promise<StemSet | null> {
    if (this.ready?.tone === tone) return Promise.resolve(this.ready);
    if (this.pending?.tone === tone) return this.pending.p;
    const p: Promise<StemSet | null> = this.build(tone, f0Bass, stale)
      .then((set) => {
        if (set) this.ready = set;
        return set;
      })
      .finally(() => {
        if (this.pending?.p === p) this.pending = null;
      });
    this.pending = { tone, p };
    return p;
  }

  private async build(tone: number, f0Bass: number | null, stale: () => boolean): Promise<StemSet | null> {
    const names = TRACK_NAMES.filter((t) => this.tracks[t]);
    const stems = new Map<TrackName, Stem>();
    let length = 0;
    let next = 0;
    // Deux pistes à la fois : plus vite qu'une par une, sans garder toutes les pistes flottantes en mémoire.
    const run = async () => {
      while (next < names.length) {
        const n = names[next++];
        if (stale()) return;
        const buf = await this.decode(n);
        if (stale()) return;
        const l = buf.getChannelData(0).slice();
        const r = (buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0)).slice();
        const semis = tone === 0 || n === "drums" || n === "clic" ? 0 : n === "bass" ? bassShift(f0Bass, tone) : tone;
        const stem = await convert(l, r, semis);
        stems.set(n, stem);
        if (n !== "clic") length = Math.max(length, stem.l.length);
      }
    };
    await Promise.all(Array.from({ length: POOL }, run));
    if (stale() || !length) return null;
    return { tone, stems, length };
  }
}

/** Tampon de calcul du moteur à pistes : ≈ 0,09 s (une coupure s'entend en moins de deux dixièmes de seconde). */
export const STEM_BUFFER = 4096;
const RAMP = 1024; // montée / descente du volume d'une piste, en échantillons (≈ 23 ms : ni claquement ni traîne)

/**
 * Lecture des pistes séparées : un nœud audio additionne les pistes, chacune avec son volume. Même commandes que
 * `PitchShifter` de SoundTouch (position, connexion, annonce de la position à chaque tampon), pour que le lecteur
 * traite les deux moteurs de la même façon. Le ton est déjà dans les pistes : `pitchSemitones` n'a pas d'effet.
 */
export class StemPlayer implements Engine {
  readonly bufferFrames = STEM_BUFFER;
  readonly duration: number;
  pitchSemitones = 0;
  private node: ScriptProcessorNode;
  private pos = 0;
  private done = false;
  private cb: ((detail: { timePlayed: number }) => void) | null = null;
  private lines: { name: TrackName; stem: Stem; cur: number; target: number }[];

  constructor(
    ctx: AudioContext,
    private set: StemSet,
    active: TrackName[],
    private onEnd?: () => void,
  ) {
    this.duration = set.length / ctx.sampleRate;
    this.lines = [...set.stems].map(([name, stem]) => {
      const g = name === "clic" || active.includes(name) ? 1 : 0;
      return { name, stem, cur: g, target: g };
    });
    const rate = ctx.sampleRate;
    this.node = ctx.createScriptProcessor(STEM_BUFFER, 2, 2);
    this.node.onaudioprocess = (e) => {
      const ol = e.outputBuffer.getChannelData(0);
      const or = e.outputBuffer.getChannelData(1);
      ol.fill(0);
      or.fill(0);
      const n = Math.max(0, Math.min(ol.length, this.set.length - this.pos));
      for (const line of this.lines) {
        const { stem, cur, target } = line;
        line.cur = target;
        if (cur === 0 && target === 0) continue;
        const m = Math.min(n, stem.l.length - this.pos);
        const step = (target - cur) / RAMP;
        for (let i = 0; i < m; i++) {
          const g = (i < RAMP ? cur + step * i : target) / 32768;
          ol[i] += stem.l[this.pos + i] * g;
          or[i] += stem.r[this.pos + i] * g;
        }
      }
      // sécurité : la somme peut dépasser (voix remise par-dessus l'instrumental) ; on arrondit au lieu d'écrêter
      for (let i = 0; i < n; i++) {
        if (ol[i] > 0.9 || ol[i] < -0.9) ol[i] = Math.sign(ol[i]) * (0.9 + 0.1 * Math.tanh((Math.abs(ol[i]) - 0.9) / 0.1));
        if (or[i] > 0.9 || or[i] < -0.9) or[i] = Math.sign(or[i]) * (0.9 + 0.1 * Math.tanh((Math.abs(or[i]) - 0.9) / 0.1));
      }
      this.pos += n;
      this.cb?.({ timePlayed: this.pos / rate });
      if (n < ol.length && !this.done) {
        this.done = true;
        window.setTimeout(() => this.onEnd?.(), 0);
      }
    };
  }

  setActive(active: TrackName[]): void {
    for (const line of this.lines) line.target = line.name === "clic" || active.includes(line.name) ? 1 : 0;
  }

  get percentagePlayed(): number {
    return this.pos / this.set.length;
  }
  set percentagePlayed(v: number) {
    this.pos = Math.round(Math.min(1, Math.max(0, v)) * this.set.length);
    this.done = false;
  }

  connect(node: AudioNode): void {
    this.node.connect(node);
  }
  disconnect(): void {
    this.node.disconnect();
  }
  on(_event: "play", cb: (detail: { timePlayed: number }) => void): void {
    this.cb = cb;
  }
  off(): void {
    this.cb = null;
  }
}
