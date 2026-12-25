/**
 * Pistes séparées du mode musicien : l'appli reçoit un fichier par instrument et fabrique elle-même le mélange à
 * jouer, selon les pistes actives et le ton choisi.
 *
 *  - mélange au ton d'origine : simple somme des pistes actives ;
 *  - mélange transposé : la batterie et le décompte ne sont jamais décalés, la basse est décalée de ce qui garde sa
 *    note de base dans 41–165 Hz (à l'octave près), les autres pistes sont décalées ensemble (SoundTouch, dans un
 *    fil à part). Même principe que les versions fabriquées (scripts/karaoke/tonalite.py), avec le moteur du navigateur.
 *
 * Mémoire : une piste décodée de 4 minutes pèse environ 85 Mo. Sur un appareil qui a 8 Go ou plus, les pistes décodées
 * sont gardées (couper / remettre un instrument est alors immédiat) ; sinon elles sont redécodées à chaque mélange.
 */
import type { SongManifest, SongNotes, TrackName } from "@/lib/types";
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

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, (r: { left: Float32Array; right: Float32Array }) => void>();

function shift(left: Float32Array, right: Float32Array, semitones: number): Promise<{ left: Float32Array; right: Float32Array }> {
  if (semitones === 0) return Promise.resolve({ left, right });
  if (!worker) {
    worker = new Worker(new URL("./stem-shift.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; left: Float32Array; right: Float32Array }>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
  }
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, left, right, semitones }, [left.buffer, right.buffer]);
  });
}

export class StemMixer {
  private bytes = new Map<TrackName, Promise<ArrayBuffer>>();
  private decoded = new Map<TrackName, AudioBuffer>();
  private readonly keep: boolean;

  constructor(
    private ctx: AudioContext,
    private tracks: Tracks,
  ) {
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.keep = (mem ?? 4) >= 8;
  }

  private async decode(name: TrackName): Promise<AudioBuffer> {
    const hit = this.decoded.get(name);
    if (hit) return hit;
    const f = this.tracks[name]!;
    if (!this.bytes.has(name)) this.bytes.set(name, getEncryptedFile(f.src).then((b) => decryptMedia(b, f.key)));
    // decodeAudioData vide le tampon qu'on lui donne : on lui passe une copie, l'original (≈ 2 Mo) ressert.
    const buf = await decodeAudio(this.ctx, (await this.bytes.get(name)!).slice(0));
    if (this.keep) this.decoded.set(name, buf);
    return buf;
  }

  /**
   * Mélange des pistes `active` (plus le décompte), transposé de `semitones`. `stale` : appelée entre deux étapes
   * longues ; si elle renvoie vrai, le mélange n'est plus voulu et on abandonne (null).
   */
  async mix(active: TrackName[], semitones: number, f0Bass: number | null, stale: () => boolean): Promise<AudioBuffer | null> {
    const names = [...active.filter((t) => this.tracks[t]), ...(this.tracks.clic ? (["clic"] as TrackName[]) : [])];
    if (!names.some((n) => n !== "clic")) names.push(...defaultActive(this.tracks).slice(0, 0)); // rien d'actif : seul le décompte
    const rate = this.ctx.sampleRate;
    // Trois groupes : jamais décalé (batterie, décompte), basse, tout le reste.
    const group = (t: TrackName) => (semitones === 0 || t === "drums" || t === "clic" ? 0 : t === "bass" ? 1 : 2);
    const acc: ([Float32Array, Float32Array] | null)[] = [null, null, null];
    let length = 0;
    const bufs: [TrackName, AudioBuffer][] = [];
    for (const n of names) {
      const b = await this.decode(n);
      if (stale()) return null;
      bufs.push([n, b]);
      length = Math.max(length, b.length);
    }
    if (!length) return null;
    for (const [n, b] of bufs) {
      const g = group(n);
      acc[g] ??= [new Float32Array(length), new Float32Array(length)];
      const l = b.getChannelData(0);
      const r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
      const [al, ar] = acc[g]!;
      for (let i = 0; i < l.length; i++) {
        al[i] += l[i];
        ar[i] += r[i];
      }
    }
    bufs.length = 0;
    const out = this.ctx.createBuffer(2, length, rate);
    const ol = out.getChannelData(0);
    const or = out.getChannelData(1);
    const add = (l: Float32Array, r: Float32Array) => {
      for (let i = 0; i < length; i++) {
        ol[i] += l[i];
        or[i] += r[i];
      }
    };
    if (acc[0]) add(acc[0][0], acc[0][1]);
    if (acc[1]) {
      const s = await shift(acc[1][0], acc[1][1], bassShift(f0Bass, semitones));
      if (stale()) return null;
      add(s.left, s.right);
    }
    if (acc[2]) {
      const s = await shift(acc[2][0], acc[2][1], semitones);
      if (stale()) return null;
      add(s.left, s.right);
    }
    // sécurité : pas d'écrêtage si la somme dépasse (voix remise par-dessus l'instrumental, par exemple)
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(ol[i]), Math.abs(or[i]));
    if (peak > 0.98) {
      const k = 0.98 / peak;
      for (let i = 0; i < length; i++) {
        ol[i] *= k;
        or[i] *= k;
      }
    }
    return out;
  }
}
