declare module "soundtouchjs" {
  export interface PlayDetail {
    timePlayed: number;
    formattedTimePlayed: string;
    percentagePlayed: number;
  }
  /** Moteur de transposition, utilisable hors temps réel (voir stem-shift.worker.ts). */
  export class SoundTouch {
    pitchSemitones: number;
    tempo: number;
    rate: number;
  }
  export class SimpleFilter {
    constructor(source: { extract(target: Float32Array, numFrames: number, position: number): number }, pipe: SoundTouch);
    /** Remplit `target` (stéréo entrelacé) ; renvoie le nombre d'échantillons par canal écrits, 0 à la fin. */
    extract(target: Float32Array, numFrames: number): number;
  }
  export class PitchShifter {
    constructor(context: AudioContext, buffer: AudioBuffer, bufferSize: number, onEnd?: () => void);
    pitchSemitones: number;
    tempo: number;
    percentagePlayed: number;
    readonly duration: number;
    readonly formattedDuration: string;
    readonly timePlayed: number;
    connect(node: AudioNode): void;
    disconnect(): void;
    on(event: "play", cb: (detail: PlayDetail) => void): void;
    off(event?: "play"): void;
  }
}
