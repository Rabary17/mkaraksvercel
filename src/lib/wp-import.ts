import "server-only";
import { adminDb } from "@/lib/firebase-admin";
import { ARTISTS, SONGS, type ArtistDoc, type SongDoc } from "@/lib/catalogue";
import { cleanLyrics } from "@/lib/lyrics-clean";

/**
 * Import unique WordPress → Firestore, page par page (100 éléments par appel),
 * lancé depuis /admin/import. À supprimer une fois WordPress éteint.
 *
 * Idempotent : un document existant est écrasé par la version WordPress, sauf
 * s'il a été modifié depuis /admin (champ `editedInAdmin`).
 */

const PER_PAGE = 100;

/** Noms des champs exposés par l'ancien plugin mkaraks-headless (champ REST « mkaraks »). */
interface WpSong {
  id: number;
  slug: string;
  date_gmt?: string;
  modified_gmt?: string;
  title: { rendered: string };
  content?: { rendered: string };
  mkaraks?: {
    artist: { id: number; name: string; slug: string } | null;
    audio: string | null;
    lyrics: string | null;
    chord: string | null;
    key: string | null;
    bpm: string | null;
    genre: string | null;
  };
}
interface WpTerm {
  id: number;
  slug: string;
  name: string;
  count: number;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function wpUrl() {
  const u = process.env.WP_URL;
  if (!u) throw new Error("WP_URL n'est pas défini : l'import WordPress n'est plus disponible.");
  return u.replace(/\/$/, "");
}

const ts = (s?: string) => (s ? Date.parse(s.endsWith("Z") ? s : `${s}Z`) || Date.now() : Date.now());
const blank = (v: string | null | undefined) => (v === undefined || v === null || v === "" ? null : String(v));

async function wpPage<T>(path: string, page: number): Promise<{ items: T[]; totalPages: number }> {
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(`${wpUrl()}/wp-json${path}${sep}per_page=${PER_PAGE}&page=${page}&orderby=id&order=asc`, { cache: "no-store" });
  if (res.status === 400 && page > 1) return { items: [], totalPages: page - 1 }; // au-delà de la dernière page
  if (!res.ok) throw new Error(`WordPress ${res.status} sur ${path} (page ${page})`);
  return { items: (await res.json()) as T[], totalPages: Number(res.headers.get("X-WP-TotalPages") || 1) };
}

export async function importSongsPage(page: number) {
  const { items, totalPages } = await wpPage<WpSong>(
    "/wp/v2/karaoke?_fields=id,slug,date_gmt,modified_gmt,title,content,mkaraks",
    page,
  );
  const refs = items.map((s) => adminDb.collection(SONGS).doc(String(s.id)));
  const existing = refs.length ? await adminDb.getAll(...refs, { fieldMask: ["editedInAdmin"] }) : [];
  const batch = adminDb.batch();
  let written = 0;
  items.forEach((s, i) => {
    if (existing[i]?.get("editedInAdmin")) return;
    const m = s.mkaraks;
    const title = decodeEntities(s.title.rendered);
    const artist = m?.artist ? { id: m.artist.id, name: decodeEntities(m.artist.name), slug: m.artist.slug } : null;
    const audio = blank(m?.audio);
    const rawLyrics = s.content?.rendered ?? "";
    const cleaned = cleanLyrics(rawLyrics);
    const doc: SongDoc & { lyricsCleaned: boolean; lyricsHtmlOriginal?: string } = {
      id: s.id,
      slug: s.slug,
      title,
      titleSort: title.toLowerCase(),
      lyricsHtml: cleaned.html,
      lyricsCleaned: true,
      artist,
      artistSlug: artist?.slug ?? null,
      audio,
      lyrics: blank(m?.lyrics),
      chord: blank(m?.chord),
      key: blank(m?.key),
      bpm: blank(m?.bpm),
      genre: blank(m?.genre),
      jouable: Boolean(audio),
      createdAt: ts(s.date_gmt),
      modifiedAt: ts(s.modified_gmt),
    };
    // L'original reste en base tant qu'on veut pouvoir revenir en arrière.
    if (cleaned.changed) doc.lyricsHtmlOriginal = rawLyrics;
    batch.set(refs[i], doc);
    written++;
  });
  if (written) await batch.commit();
  return { page, totalPages, read: items.length, written };
}

export async function importArtistsPage(page: number) {
  const { items, totalPages } = await wpPage<WpTerm>("/wp/v2/artist?_fields=id,slug,name,count", page);
  const batch = adminDb.batch();
  items.forEach((t) => {
    const doc: ArtistDoc = { id: t.id, slug: t.slug, name: decodeEntities(t.name), count: t.count };
    batch.set(adminDb.collection(ARTISTS).doc(t.slug), doc);
  });
  if (items.length) await batch.commit();
  return { page, totalPages, read: items.length, written: items.length };
}
