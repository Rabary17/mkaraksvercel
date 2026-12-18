import "server-only";
import { unstable_cache } from "next/cache";
import { adminDb } from "@/lib/firebase-admin";
import type { Artist, Song, SongMedia } from "./types";
import { buildSearchIndex, type SearchIndex } from "./search-index";

/**
 * Catalogue servi depuis Firestore (WordPress n'est plus utilisé).
 *
 *   songs/{id}     une chanson (id numérique hérité de WordPress, ou attribué par /admin)
 *   artists/{slug} un artiste, avec le nombre de titres
 *
 * Les lectures passent par unstable_cache, marquées par tags : /admin purge
 * « songs », « song:<slug> », « artists »… à chaque modification.
 */

export const SONGS = "songs";
export const ARTISTS = "artists";

const REVALIDATE = 3600;
const PER_PAGE = 24;
const ARTISTS_PER_PAGE = 60;

/** Document Firestore d'une chanson. */
export interface SongDoc {
  id: number;
  slug: string;
  title: string;
  titleSort: string;
  lyricsHtml?: string;
  artist: { id: number; name: string; slug: string } | null;
  artistSlug: string | null;
  audio: string | null;
  lyrics: string | null;
  chord: string | null;
  key: string | null;
  bpm: string | null;
  genre: string | null;
  jouable: boolean;
  createdAt: number;
  modifiedAt: number;
}

export interface ArtistDoc {
  id: number;
  slug: string;
  name: string;
  count: number;
}

export function toSong(d: SongDoc, withLyrics = false): Song {
  const media: SongMedia = {
    artist: d.artist ?? null,
    audio: d.audio ?? null,
    lyrics: d.lyrics ?? null,
    chord: d.chord ?? null,
    key: d.key ?? null,
    bpm: d.bpm ?? null,
    genre: d.genre ?? null,
  };
  return { id: d.id, slug: d.slug, title: d.title, lyricsHtml: withLyrics ? d.lyricsHtml : undefined, media };
}

const toArtist = (a: ArtistDoc): Artist => ({ id: a.id, slug: a.slug, name: a.name, count: a.count });

export function songUrl(song: Song) {
  return `/artist/${song.media.artist?.slug ?? "inconnu"}/${song.slug}`;
}

/** Données sérialisables passées aux composants client (listes, lecteur, favoris). */
export function toLite(song: Song) {
  return {
    songId: song.id,
    title: song.title,
    artist: song.media.artist?.name ?? "",
    artistSlug: song.media.artist?.slug,
    url: songUrl(song),
  };
}

/* -------------------------------------------------------------------------- */
/* Lectures                                                                    */
/* -------------------------------------------------------------------------- */

/** Champs utiles aux listes : on ne lit jamais les paroles pour une liste. */
const LIST_FIELDS = ["id", "slug", "title", "artist", "audio", "lyrics", "chord", "key", "bpm", "genre", "jouable", "createdAt"] as const;

/**
 * Tous les titres jouables (avec audio), du plus récent au plus ancien.
 * Une centaine aujourd'hui : on les lit d'un coup et on trie en mémoire, ce qui
 * évite un index composite (jouable + createdAt) à créer dans la console.
 */
export const getPlayableSongs = unstable_cache(
  async (): Promise<Song[]> => {
    const snap = await adminDb.collection(SONGS).where("jouable", "==", true).select(...LIST_FIELDS).get();
    return snap.docs
      .map((d) => d.data() as SongDoc)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.id - a.id)
      .map((d) => toSong(d));
  },
  ["catalogue:playable"],
  { revalidate: REVALIDATE, tags: ["songs"] },
);

export async function getLatestSongs(page = 1) {
  const all = await getPlayableSongs();
  return { songs: all.slice((page - 1) * PER_PAGE, page * PER_PAGE), total: all.length };
}

export const getCatalogueCounts = unstable_cache(
  async (): Promise<{ jouables: number; total: number }> => {
    const col = adminDb.collection(SONGS);
    const [j, t] = await Promise.all([col.where("jouable", "==", true).count().get(), col.count().get()]);
    return { jouables: j.data().count, total: t.data().count };
  },
  ["catalogue:counts"],
  { revalidate: REVALIDATE, tags: ["songs"] },
);

export function getSong(slug: string): Promise<Song | null> {
  return unstable_cache(
    async () => {
      const snap = await adminDb.collection(SONGS).where("slug", "==", slug).limit(1).get();
      return snap.empty ? null : toSong(snap.docs[0].data() as SongDoc, true);
    },
    ["catalogue:song", slug],
    { revalidate: REVALIDATE, tags: ["songs", `song:${slug}`] },
  )();
}

export function getSongById(id: number): Promise<Song | null> {
  return unstable_cache(
    async () => {
      const doc = await adminDb.collection(SONGS).doc(String(id)).get();
      return doc.exists ? toSong(doc.data() as SongDoc) : null;
    },
    ["catalogue:song-id", String(id)],
    { revalidate: REVALIDATE, tags: ["songs", `song-id:${id}`] },
  )();
}

export function getArtist(slug: string): Promise<Artist | null> {
  return unstable_cache(
    async () => {
      const doc = await adminDb.collection(ARTISTS).doc(slug).get();
      return doc.exists ? toArtist(doc.data() as ArtistDoc) : null;
    },
    ["catalogue:artist", slug],
    { revalidate: REVALIDATE, tags: ["artists", `artist:${slug}`] },
  )();
}

export function getArtistSongs(artistSlug: string): Promise<Song[]> {
  return unstable_cache(
    async () => {
      const snap = await adminDb.collection(SONGS).where("artistSlug", "==", artistSlug).select(...LIST_FIELDS).get();
      return snap.docs
        .map((d) => toSong(d.data() as SongDoc))
        .sort((a, b) => Number(Boolean(b.media.audio)) - Number(Boolean(a.media.audio)) || a.title.localeCompare(b.title, "fr"));
    },
    ["catalogue:artist-songs", artistSlug],
    { revalidate: REVALIDATE, tags: ["songs", `artist:${artistSlug}`] },
  )();
}

export function getArtists(page = 1): Promise<{ artists: Artist[]; total: number }> {
  return unstable_cache(
    async () => {
      const col = adminDb.collection(ARTISTS).where("count", ">", 0);
      const [snap, total] = await Promise.all([
        col.orderBy("count", "desc").offset((page - 1) * ARTISTS_PER_PAGE).limit(ARTISTS_PER_PAGE).get(),
        col.count().get(),
      ]);
      return { artists: snap.docs.map((d) => toArtist(d.data() as ArtistDoc)), total: total.data().count };
    },
    ["catalogue:artists", String(page)],
    { revalidate: REVALIDATE, tags: ["artists"] },
  )();
}

/* -------------------------------------------------------------------------- */
/* Parcours complet : index de recherche et sitemap                            */
/* -------------------------------------------------------------------------- */

interface LiteRow {
  id: number;
  slug: string;
  title: string;
  artist: { slug: string; name: string } | null;
  jouable: boolean;
  modifiedAt?: number;
}

/**
 * ~14 500 documents, lus avec seulement les champs utiles. Trop gros pour le
 * cache de données de Next (2 Mo par entrée) : gardé en mémoire de l'instance.
 */
const FULL_TTL_MS = 6 * 3600_000;
let fullMemo: { at: number; value: Promise<LiteRow[]> } | null = null;

export function invalidateFullCatalogue() {
  fullMemo = null;
  indexMemo = null;
}

function getFullCatalogue(): Promise<LiteRow[]> {
  if (!fullMemo || Date.now() - fullMemo.at > FULL_TTL_MS) {
    const value = adminDb
      .collection(SONGS)
      .select("id", "slug", "title", "artist", "jouable", "modifiedAt")
      .get()
      .then((s) => s.docs.map((d) => d.data() as LiteRow))
      .catch((e) => {
        fullMemo = null;
        throw e;
      });
    fullMemo = { at: Date.now(), value };
  }
  return fullMemo.value;
}

let indexMemo: { at: number; value: Promise<SearchIndex> } | null = null;

export function getSearchIndex(): Promise<SearchIndex> {
  if (!indexMemo || Date.now() - indexMemo.at > FULL_TTL_MS) {
    const value = Promise.all([getFullCatalogue(), adminDb.collection(ARTISTS).where("count", ">", 0).get()])
      .then(([songs, artists]) =>
        buildSearchIndex(
          songs.map((s) => ({
            songId: s.id,
            title: s.title,
            artist: s.artist?.name ?? "",
            artistSlug: s.artist?.slug,
            url: `/artist/${s.artist?.slug ?? "inconnu"}/${s.slug}`,
          })),
          artists.docs.map((d) => {
            const a = d.data() as ArtistDoc;
            return { slug: a.slug, name: a.name, count: a.count };
          }),
        ),
      )
      .catch((e) => {
        indexMemo = null;
        throw e;
      });
    indexMemo = { at: Date.now(), value };
  }
  return indexMemo.value;
}

export interface SitemapEntry {
  path: string;
  lastModified?: Date;
  jouable?: boolean;
}

export async function getAllSongPaths(): Promise<SitemapEntry[]> {
  return (await getFullCatalogue()).map((s) => ({
    path: `/artist/${s.artist?.slug ?? "inconnu"}/${s.slug}`,
    lastModified: s.modifiedAt ? new Date(s.modifiedAt) : undefined,
    jouable: s.jouable,
  }));
}

export async function getAllArtistPaths(): Promise<SitemapEntry[]> {
  const snap = await adminDb.collection(ARTISTS).where("count", ">", 0).select("slug").get();
  return snap.docs.map((d) => ({ path: `/artiste/${(d.data() as { slug: string }).slug}` }));
}
