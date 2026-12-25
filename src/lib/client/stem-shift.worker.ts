/// <reference lib="webworker" />
/**
 * Transposition hors temps réel d'un mélange (SoundTouch), dans un fil à part pour ne pas faire sauter le son en
 * cours. Reçoit { id, left, right, semitones } et renvoie { id, left, right } de même longueur.
 */
import { SimpleFilter, SoundTouch } from "soundtouchjs";

interface Job {
  id: number;
  left: Float32Array;
  right: Float32Array;
  semitones: number;
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, left, right, semitones } = e.data;
  const n = left.length;
  const st = new SoundTouch();
  st.pitchSemitones = semitones;
  const source = {
    extract(target: Float32Array, numFrames: number, position: number) {
      const m = Math.max(0, Math.min(numFrames, n - position));
      for (let i = 0; i < m; i++) {
        target[2 * i] = left[position + i];
        target[2 * i + 1] = right[position + i];
      }
      return m;
    },
  };
  const filter = new SimpleFilter(source, st);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  const block = 16384;
  const buf = new Float32Array(block * 2);
  let got = 0;
  while (got < n) {
    const k = filter.extract(buf, Math.min(block, n - got));
    if (!k) break;
    for (let i = 0; i < k; i++) {
      outL[got + i] = buf[2 * i];
      outR[got + i] = buf[2 * i + 1];
    }
    got += k;
  }
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, left: outL, right: outR }, [outL.buffer, outR.buffer]);
};
