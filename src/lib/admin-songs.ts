import { type SongWithSocial, autoPostIfPublished } from "@/lib/facebook";
import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import type { ToneKind } from "@/lib/types";
import { adminDb } from "@/lib/firebase-admin";
import { ARTISTS, SONGS, patchCatalogueIndex, type ArtistDoc, type SongDoc } from "@/lib/catalogue";

/** "Anilan'ny Tiana" → "anilanny-tiana" (même logique que WordPress). */
export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "titre";
}

/** Prochain identifiant numérique, à la suite des ids WordPress. */
async function nextId(field: "songId" | "artistId", col: string): Promise<number> {
  const ref = adminDb.collection("meta").doc("counters");
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    let last = snap.get(field) as number | undefined;
    if (!last) {
      const top = await tx.get(adminDb.collection(col).orderBy("id", "desc").limit(1));
      last = top.empty ? 0 : (top.docs[0].get("id") as number);
    }
    const id = last + 1;
    tx.set(ref, { [field]: id }, { merge: true });
    return id;
  });
}

async function uniqueSlug(base: string, exceptId?: number): Promise<string> {
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const snap = await adminDb.collection(SONGS).where("slug", "==", slug).limit(1).get();
    if (snap.empty || snap.docs[0].get("id") === exceptId) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** Retrouve l'artiste par son nom (slug), le crée au besoin. */
export async function ensureArtist(name: string): Promise<ArtistDoc> {
  const clean = name.trim();
  if (!clean) throw new Error("Nom d'artiste requis.");
  const slug = slugify(clean);
  const ref = adminDb.collection(ARTISTS).doc(slug);
  const snap = await ref.get();
  if (snap.exists) return snap.data() as ArtistDoc;
  const doc: ArtistDoc = { id: await nextId("artistId", ARTISTS), slug, name: clean, count: 0 };
  await ref.set(doc);
  revalidateTag("artists");
  revalidatePath("/artistes");
  return doc;
}

export function revalidateSong(d: Pick<SongDoc, "id" | "slug" | "artistSlug">, oldSlug?: string) {
  // Purge ciblée : les listes et cette fiche, pas les 14 500 autres.
  ["songs", `song:${d.slug}`, `song-id:${d.id}`, "artists"].forEach((t) => revalidateTag(t));
  if (oldSlug && oldSlug !== d.slug) revalidateTag(`song:${oldSlug}`);
  if (d.artistSlug) revalidatePath(`/artiste/${d.artistSlug}`);
}

/** Index du bucket (recherche, sitemap, artistes) : une erreur ici ne doit pas annuler l'enregistrement. */
async function syncIndex(id: number, doc: SongDoc | null, artist?: ArtistDoc | null) {
  try {
    await patchCatalogueIndex(id, doc, artist);
  } catch (e) {
    console.error("[catalogue] index non mis à jour :", e);
  }
}

export interface SongInput {
  title?: string;
  artistName?: string;
  slug?: string;
  lyricsHtml?: string;
  key?: string | null;
  bpm?: string | null;
  genre?: string | null;
  audio?: string | null;
  lyrics?: string | null;
  chord?: string | null;
}

/** Texte brut (textarea) → paragraphes HTML ; un contenu déjà en HTML est gardé tel quel. */
export function lyricsToHtml(raw: string): string {
  const v = raw.slice(0, 200_000).trim();
  if (!v || /<(p|br|div|span|strong|em)\b/i.test(v)) return v;
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return v
    .split(/\n\s*\n/)
    .map((block) => `<p>${block.split("\n").map((l) => esc(l.trim())).join("<br>")}</p>`)
    .join("\n");
}

const clean = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function createSong(input: SongInput): Promise<SongDoc> {
  const title = clean(input.title, 200);
  if (!title) throw new Error("Titre requis.");
  const artist = await ensureArtist(input.artistName ?? "");
  const id = await nextId("songId", SONGS);
  const slug = await uniqueSlug(slugify(input.slug || title));
  const now = Date.now();
  const doc: SongDoc = {
    id,
    slug,
    title,
    titleSort: title.toLowerCase(),
    lyricsHtml: typeof input.lyricsHtml === "string" ? lyricsToHtml(input.lyricsHtml) : "",
    artist: { id: artist.id, name: artist.name, slug: artist.slug },
    artistSlug: artist.slug,
    audio: null,
    lyrics: null,
    chord: null,
    key: clean(input.key, 40),
    bpm: clean(input.bpm, 10),
    genre: clean(input.genre, 60),
    jouable: false,
    createdAt: now,
    modifiedAt: now,
  };
  await adminDb.collection(SONGS).doc(String(id)).set({ ...doc, editedInAdmin: true, lyricsCleaned: true });
  await adminDb.collection(ARTISTS).doc(artist.slug).update({ count: FieldValue.increment(1) });
  revalidateSong(doc);
  await syncIndex(id, doc, artist);
  return doc;
}

export async function getSongDoc(id: number): Promise<SongDoc | null> {
  const snap = await adminDb.collection(SONGS).doc(String(id)).get();
  return snap.exists ? (snap.data() as SongDoc) : null;
}

export async function updateSong(id: number, input: SongInput): Promise<SongDoc> {
  const ref = adminDb.collection(SONGS).doc(String(id));
  const current = (await ref.get()).data() as SongDoc | undefined;
  if (!current) throw new Error("Chanson introuvable.");
  const next: SongDoc = { ...current };
  let newArtist: ArtistDoc | null = null;

  if (input.title !== undefined) {
    const t = clean(input.title, 200);
    if (!t) throw new Error("Titre requis.");
    next.title = t;
    next.titleSort = t.toLowerCase();
  }
  if (input.slug !== undefined && input.slug.trim()) next.slug = await uniqueSlug(slugify(input.slug), id);
  if (input.artistName !== undefined && slugify(input.artistName) !== current.artistSlug) {
    const a = await ensureArtist(input.artistName);
    newArtist = a;
    next.artist = { id: a.id, name: a.name, slug: a.slug };
    next.artistSlug = a.slug;
    await adminDb.collection(ARTISTS).doc(a.slug).update({ count: FieldValue.increment(1) });
    if (current.artistSlug) await adminDb.collection(ARTISTS).doc(current.artistSlug).update({ count: FieldValue.increment(-1) }).catch(() => {});
  }
  if (input.lyricsHtml !== undefined) {
    const html = lyricsToHtml(String(input.lyricsHtml));
    if (html !== current.lyricsHtml) {
      // Texte corrigé à la main : il fait foi, le nettoyage automatique ne repartira plus de l'original.
      next.lyricsHtml = html;
      delete (next as Partial<SongDoc> & { lyricsHtmlOriginal?: string }).lyricsHtmlOriginal;
      (next as SongDoc & { lyricsCleaned?: boolean }).lyricsCleaned = true;
    }
  }
  if (input.key !== undefined) next.key = clean(input.key, 40);
  if (input.bpm !== undefined) next.bpm = clean(input.bpm, 10);
  if (input.genre !== undefined) next.genre = clean(input.genre, 60);
  for (const k of ["audio", "lyrics", "chord"] as const) {
    if (input[k] !== undefined) next[k] = clean(input[k], 500);
  }
  // Un autre instrumental rend caduques les versions décalées de l'ancien : elles seraient hors de la chanson.
  // Idem pour les notes des instruments : elles sont calées sur cet instrumental-là (décompte compris).
  if (next.audio !== current.audio) {
    delete next.tones;
    delete next.notes;
    delete next.tracks;
    delete next.tracksDraft;
    delete next.stems;
  }
  next.jouable = Boolean(next.audio);
  next.modifiedAt = Date.now();

  await ref.set({ ...next, editedInAdmin: true });
  revalidateSong(next, current.slug);
  if (current.artistSlug && current.artistSlug !== next.artistSlug) revalidatePath(`/artiste/${current.artistSlug}`);
  // L'index ne contient que titre, slug, artiste et « jouable » : inutile de le réécrire pour le reste.
  if (
    next.title !== current.title ||
    next.slug !== current.slug ||
    next.artistSlug !== current.artistSlug ||
    next.jouable !== current.jouable
  ) {
    await syncIndex(id, next, newArtist);
  }
  // Karaoké complet pour la première fois (audio + paroles synchronisées) : annonce sur Facebook.
  const posted = await autoPostIfPublished(current, next).catch(() => null);
  if (posted) (next as SongWithSocial).social = { ...(next as SongWithSocial).social, facebook: posted };
  return next;
}

/**
 * Rattache à la chanson un fichier fabriqué par le karaoké automatique, rangé dans une table de la fiche :
 * `tones` (instrumental dans un autre ton), `tracksDraft` (piste du lecteur en cours de dépôt), `stems` (piste archivée).
 */
export async function setSongFile(id: number, table: "tones" | "tracksDraft" | "stems", key: string, path: string): Promise<void> {
  const ref = adminDb.collection(SONGS).doc(String(id));
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Chanson introuvable.");
  const d = snap.data() as SongDoc;
  await ref.update(new FieldPath(table, key), path, "modifiedAt", Date.now());
  if (table === "tones") revalidateSong(d); // les autres tables ne sont pas visibles sur le site à ce stade
}

/** Publie d'un bloc les pistes du lecteur déposées : le mélange serait faux s'il en manquait une. */
export async function publishSongTracks(id: number, names: string[]): Promise<void> {
  const ref = adminDb.collection(SONGS).doc(String(id));
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Chanson introuvable.");
  const d = snap.data() as SongDoc;
  const draft = d.tracksDraft ?? {};
  const missing = names.filter((n) => !(n in draft));
  if (!names.length || missing.length) throw new Error(`Pistes manquantes : ${missing.join(", ") || "aucune déposée"}.`);
  const tracks = Object.fromEntries(names.map((n) => [n, draft[n as keyof typeof draft]]));
  await ref.update({ tracks, tracksDraft: FieldValue.delete(), modifiedAt: Date.now() });
  revalidateSong(d);
}

/** Note sur la fiche la chanson complète d'origine dont le karaoké vient d'être fabriqué. */
export async function setSongOriginal(id: number, path: string): Promise<void> {
  await adminDb.collection(SONGS).doc(String(id)).update({ original: path, modifiedAt: Date.now() });
}

export const setSongTone = (id: number, kind: ToneKind, path: string) => setSongFile(id, "tones", kind, path);

/** Rattache à la chanson le fichier des notes de chaque instrument (mode musicien). */
export async function setSongNotes(id: number, path: string): Promise<void> {
  const ref = adminDb.collection(SONGS).doc(String(id));
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Chanson introuvable.");
  await ref.update({ notes: path, modifiedAt: Date.now() });
  revalidateSong(snap.data() as SongDoc);
}

export async function deleteSong(id: number): Promise<void> {
  const ref = adminDb.collection(SONGS).doc(String(id));
  const current = (await ref.get()).data() as SongDoc | undefined;
  if (!current) return;
  await ref.delete();
  if (current.artistSlug) await adminDb.collection(ARTISTS).doc(current.artistSlug).update({ count: FieldValue.increment(-1) }).catch(() => {});
  revalidateSong(current);
  await syncIndex(id, null);
}
