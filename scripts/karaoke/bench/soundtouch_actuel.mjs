// Applique EXACTEMENT le moteur de ton du site (soundtouchjs, même chaîne que PlayerProvider.tsx)
// à un fichier PCM brut : float32, stéréo entrelacé, 44,1 kHz.
//   node soundtouch_actuel.mjs entree.f32 sortie.f32 <demi-tons>
// Doit être lancé depuis le dossier du projet (là où se trouve node_modules).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const racine = process.env.MKARAKS_ROOT || process.cwd();
const req = createRequire(path.join(racine, "package.json"));
const { SoundTouch, SimpleFilter } = await import(pathToFileURL(req.resolve("soundtouchjs")).href);

const [, , entree, sortie, demiTons] = process.argv;
const buf = readFileSync(entree);
const pcm = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const frames = pcm.length / 2;

const source = {
  extract(cible, numFrames, position) {
    const n = Math.max(0, Math.min(numFrames, frames - position));
    cible.set(pcm.subarray(position * 2, (position + n) * 2));
    return n;
  },
};

const st = new SoundTouch();
st.pitchSemitones = Number(demiTons);
const filtre = new SimpleFilter(source, st);

const morceaux = [];
const tampon = new Float32Array(16384 * 2);
let total = 0;
for (;;) {
  const n = filtre.extract(tampon, 16384);
  if (n === 0) break;
  morceaux.push(Float32Array.from(tampon.subarray(0, n * 2)));
  total += n;
}
const sortieF = new Float32Array(total * 2);
let o = 0;
for (const m of morceaux) { sortieF.set(m, o); o += m.length; }
writeFileSync(sortie, Buffer.from(sortieF.buffer));
console.error(`soundtouch ${demiTons} : ${frames} -> ${total} échantillons`);
