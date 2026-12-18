/**
 * Détection de la hauteur d'une voix (méthode de McLeod, « NSDF »), sans dépendance.
 * Tout se passe dans le navigateur : le son du micro n'est jamais envoyé ni enregistré.
 */
export interface PitchFrame {
  /** Fréquence en Hz. */
  freq: number;
  /** 0 à 1 : netteté de la note (une voix tenue dépasse 0,9 ; un souffle ou un bruit reste bas). */
  clarity: number;
  /** Niveau du signal (RMS), 0 à 1. */
  level: number;
}

const MIN_HZ = 70; // en dessous des voix les plus graves
const MAX_HZ = 1100; // au-dessus des voix les plus aiguës

/** Analyse une fenêtre de signal (au moins 2048 échantillons). Retourne null s'il n'y a pas de note nette. */
export function detectPitch(input: Float32Array, sampleRate: number): PitchFrame | null {
  // On descend vers ~12 kHz : largement assez pour une voix, et 4 à 16 fois moins de calcul.
  const step = Math.max(1, Math.floor(sampleRate / 12000));
  const n = Math.floor(input.length / step);
  const rate = sampleRate / step;
  const x = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < step; k++) s += input[i * step + k];
    x[i] = s / step;
    energy += x[i] * x[i];
  }
  const level = Math.sqrt(energy / n);
  if (level < 0.008) return null; // silence

  const minLag = Math.floor(rate / MAX_HZ);
  const maxLag = Math.min(Math.ceil(rate / MIN_HZ), n >> 1);
  const nsdf = new Float32Array(maxLag + 1);
  for (let lag = minLag - 1; lag <= maxLag; lag++) {
    let acf = 0;
    let norm = 0;
    for (let i = 0; i + lag < n; i++) {
      acf += x[i] * x[i + lag];
      norm += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    nsdf[lag] = norm > 0 ? (2 * acf) / norm : 0;
  }

  // Premier sommet « suffisamment haut » après un passage par zéro : évite de prendre une harmonique ou l'octave du dessous.
  let best = 0;
  for (let lag = minLag; lag < maxLag; lag++) if (nsdf[lag] > best) best = nsdf[lag];
  if (best < 0.5) return null;
  const threshold = best * 0.9;
  let pick = -1;
  let positive = false;
  for (let lag = minLag; lag < maxLag; lag++) {
    if (nsdf[lag] <= 0) positive = true; // on a quitté le lobe central
    if (!positive && lag > minLag) continue;
    if (nsdf[lag] > threshold && nsdf[lag] >= nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1]) {
      pick = lag;
      break;
    }
  }
  if (pick < 0) return null;
  // Interpolation parabolique autour du sommet.
  const a = nsdf[pick - 1];
  const b = nsdf[pick];
  const c = nsdf[pick + 1];
  const shift = a - 2 * b + c !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  const freq = rate / (pick + shift);
  if (!(freq >= MIN_HZ && freq <= MAX_HZ)) return null;
  return { freq, clarity: b, level };
}

/** Hz → numéro de note MIDI (69 = La 440), avec décimales. */
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
