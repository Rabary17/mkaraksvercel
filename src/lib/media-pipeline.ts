import "server-only";
import { createCipheriv, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { gcsGet, gcsPut } from "@/lib/gcs";
import { deriveFileKey, encryptedObjectName } from "@/lib/media-keys";
import type { MediaKind } from "@/lib/types";

/**
 * Même traitement que scripts/encrypt-bucket.mjs, appliqué à UN fichier déposé
 * depuis le backoffice :
 *   file/<chemin> (original, en clair, privé)  →  enc/<chemin>.enc (AES-256-GCM)
 * audio → Opus 48 kbit/s si ffmpeg est disponible (sinon l'original est chiffré
 * tel quel : le lecteur décode aussi le MP3) ; JSON → allégé + gzip.
 */

export const SOURCE_PREFIX = process.env.GCS_SOURCE_PREFIX ?? "file/";

function encrypt(plain: Buffer, key: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
}

async function ffmpegBinary(): Promise<string | null> {
  try {
    const mod = (await import("ffmpeg-static")) as unknown as { default?: string | null };
    const p = mod.default ?? null;
    return p && existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

/** Fichier Ogg dont le premier paquet est « OpusHead ». */
export function isOpusOgg(b: Buffer): boolean {
  return b.length > 64 && b.toString("latin1", 0, 4) === "OggS" && b.toString("latin1", 28, 36) === "OpusHead";
}

function toOpus(bin: string, input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const ff = spawn(
      bin,
      ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-vn", "-map_metadata", "-1",
       "-c:a", "libopus", "-b:a", "48k", "-vbr", "on", "-application", "audio", "-ac", "2", "-f", "ogg", "pipe:1"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const out: Buffer[] = [];
    let err = "";
    ff.stdout.on("data", (d: Buffer) => out.push(d));
    ff.stderr.on("data", (d: Buffer) => (err += d.toString()));
    ff.on("error", reject);
    ff.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg ${code}: ${err.trim()}`))));
    ff.stdin.on("error", () => {});
    ff.stdin.end(input);
  });
}

interface RawLine {
  start: number;
  end: number;
  text: string;
  words?: { word: string; start: number; end: number }[];
}
interface RawChord {
  start: number;
  end: number;
  chord_majmin: string;
}

/** Vérifie le format avant de publier : un JSON cassé ferait planter le lecteur. */
function slimJson(kind: "lyrics" | "chord", data: Buffer): Buffer {
  let json: unknown;
  try {
    json = JSON.parse(data.toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(`Le fichier ${kind === "lyrics" ? "de paroles" : "d'accords"} n'est pas un JSON valide.`);
  }
  if (!Array.isArray(json) || json.length === 0) throw new Error("Le JSON doit être une liste non vide.");
  const slim =
    kind === "lyrics"
      ? (json as RawLine[]).map((l) => {
          if (typeof l.start !== "number" || typeof l.end !== "number") throw new Error("Paroles : chaque ligne doit avoir start et end.");
          return {
            start: l.start,
            end: l.end,
            text: l.text ?? "",
            words: (l.words ?? []).map((w) => ({ word: w.word, start: w.start, end: w.end })),
          };
        })
      : (json as RawChord[]).map((c) => {
          if (typeof c.start !== "number" || !c.chord_majmin) throw new Error("Accords : chaque segment doit avoir start et chord_majmin.");
          return { start: c.start, end: c.end, chord_majmin: c.chord_majmin };
        });
  return gzipSync(Buffer.from(JSON.stringify(slim)), { level: 9 });
}

const NOTE_INSTRUMENTS = ["voice", "guitar", "piano", "bass", "drums", "other"];

/** Notes des instruments (mode musicien) : vérifiées, allégées, gzip, chiffrées. */
export async function processNotes(path: string): Promise<ProcessResult> {
  const original = await gcsGet(`${SOURCE_PREFIX}${path}`);
  let json: { instruments?: Record<string, { mode?: string; notes?: unknown[]; hits?: unknown[]; chords?: unknown[] }> };
  try {
    json = JSON.parse(original.toString("utf8"));
  } catch {
    throw new Error("Le fichier des notes n'est pas un JSON valide.");
  }
  const out: Record<string, unknown> = {};
  for (const name of NOTE_INSTRUMENTS) {
    const inst = json.instruments?.[name];
    if (!inst) continue;
    if (inst.mode === "drums") {
      const hits = (inst.hits ?? []).filter((h): h is [number, string] => Array.isArray(h) && typeof h[0] === "number" && ["k", "s", "h"].includes(h[1] as string));
      if (hits.length) out[name] = { mode: "drums", hits: hits.slice(0, 20000) };
    } else if (inst.mode === "mono" || inst.mode === "poly") {
      const notes = (inst.notes ?? []).filter(
        (n): n is [number, number, number] => Array.isArray(n) && n.length >= 3 && n.slice(0, 3).every((x) => typeof x === "number" && Number.isFinite(x)) && n[2] >= 0 && n[2] <= 127,
      );
      const chords = (inst.chords ?? []).filter(
        (c): c is [number, number, string] => Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number" && typeof c[2] === "string" && /^[A-G][#b]?:(maj|min)$/.test(c[2]),
      );
      if (notes.length) out[name] = { mode: inst.mode, notes: notes.slice(0, 20000).map((n) => [n[0], n[1], Math.round(n[2])]), ...(chords.length ? { chords: chords.slice(0, 5000) } : {}) };
    }
  }
  if (!Object.keys(out).length) throw new Error("Le fichier des notes ne contient aucun instrument.");
  const body = gzipSync(Buffer.from(JSON.stringify({ v: 1, instruments: out })), { level: 9 });
  await gcsPut(encryptedObjectName(path), encrypt(body, deriveFileKey(path)));
  return { bytesIn: original.length, bytesOut: body.length, format: "json.gz" };
}

export interface ProcessResult {
  bytesIn: number;
  bytesOut: number;
  format: string;
}

/** `path` est le chemin relatif (sans "file/"), celui qui sera stocké dans la chanson. */
export async function processMedia(kind: MediaKind, path: string): Promise<ProcessResult> {
  const original = await gcsGet(`${SOURCE_PREFIX}${path}`);
  let body: Buffer;
  let format: string;
  if (kind === "audio") {
    const bin = await ffmpegBinary();
    if (isOpusOgg(original)) {
      // Déjà en Opus (versions par ton fabriquées par le karaoké automatique) : ré-encoder ajouterait une perte.
      body = original;
      format = "opus (inchangé)";
    } else if (bin) {
      try {
        body = await toOpus(bin, original);
        format = "opus 48k";
      } catch (e) {
        console.error("[media] ffmpeg a échoué, original chiffré tel quel :", e);
        body = original;
        format = "original";
      }
    } else {
      body = original;
      format = "original";
    }
  } else {
    body = slimJson(kind, original);
    format = "json.gz";
  }
  await gcsPut(encryptedObjectName(path), encrypt(body, deriveFileKey(path)));
  return { bytesIn: original.length, bytesOut: body.length, format };
}
