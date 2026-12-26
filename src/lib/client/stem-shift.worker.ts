/// <reference lib="webworker" />
/**
 * Préparation d'une piste hors temps réel, dans un fil à part pour ne pas faire sauter le son en cours : transposée
 * (SoundTouch) si `semitones` n'est pas nul, puis convertie en 16 bits. Reçoit { id, left, right, semitones }
 * (flottants) et renvoie { id, left, right } (Int16Array) de même longueur.
 */
import { SimpleFilter, SoundTouch } from "soundtouchjs";

interface Job {
  id: number;
  left: Float32Array;
  right: Float32Array;
  semitones: number;
}

function pack(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * 32767;
    out[i] = v > 32767 ? 32767 : v < -32767 ? -32767 : v;
  }
  return out;
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, left, right, semitones } = e.data;
  const n = left.length;
  let outL = left;
  let outR = right;
  if (semitones !== 0) {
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
    outL = new Float32Array(n);
    outR = new Float32Array(n);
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
  }
  const l = pack(outL);
  const r = pack(outR);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, left: l, right: r }, [l.buffer, r.buffer]);
};
