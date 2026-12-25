import type { SongLite } from "@/lib/library-types";
import "server-only";
import { unstable_cache } from "next/cache";
import { adminDb } from "@/lib/firebase-admin";
import type { Artist, Song, SongMedia, StemSource, ToneKind, TrackName } from "./types";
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

/**
 * Les fiches ne changent que par le back-office, qui purge alors les bonnes étiquettes.
 * On les garde donc 30 jours (filet de sécurité) au lieu de les relire toutes les heures :
 * une page de chanson coûte UNE lecture Firestore la première fois, puis plus rien.
 *   « catalogue » : tout (import, nettoyage en masse, bouton « Vider le cache »)
 *   « songs »     : les listes (karaokés jouables, compteurs, playlist de la semaine)
 *   « song:x », « song-id:n » : une seule fiche
 */
const REVALIDATE = 30 * 24 * 3600;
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
  /** Instrumental dans les autres tons (tm1…tm6, tp1…tp6), fabriqué avec le karaoké automatique. */
  tones?: Partial<Record<ToneKind, string>>;
  /** Notes de chaque instrument (mode musicien). */
  notes?: string;
  /** Chanson complète d'origine (voix comprise), d'où tout le reste est fabriqué. Dossier des originaux, non publié. */
  original?: string;
  /** Pistes du lecteur (une par instrument). `tracksDraft` : en cours de dépôt, publiées d'un bloc quand tout est là. */
  tracks?: Partial<Record<TrackName, string>>;
  tracksDraft?: Partial<Record<TrackName, string>>;
  /** Pistes séparées gardées en archive (option « tout enregistrer ») : fichiers FLAC d'origine, non publiés. */
  stems?: Partial<Record<StemSource, string>>;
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
    tones: d.tones ?? null,
    notes: d.notes ?? null,
    tracks: d.tracks ?? null,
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
  { revalidate: REVALIDATE, tags: ["catalogue", "songs"] },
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
  { revalidate: REVALIDATE, tags: ["catalogue", "songs"] },
);

export function getSong(slug: string): Promise<Song | null> {
  return unstable_cache(
    async () => {
      const snap = await adminDb.collection(SONGS).where("slug", "==", slug).limit(1).get();
      return snap.empty ? null : toSong(snap.docs[0].data() as SongDoc, true);
    },
    ["catalogue:song", slug],
    { revalidate: REVALIDATE, tags: ["catalogue", `song:${slug}`] },
  )();
}

export function getSongById(id: number): Promise<Song | null> {
  return unstable_cache(
    async () => {
      const doc = await adminDb.collection(SONGS).doc(String(id)).get();
      return doc.exists ? toSong(doc.data() as SongDoc) : null;
    },
    ["catalogue:song-id", String(id)],
    { revalidate: REVALIDATE, tags: ["catalogue", `song-id:${id}`] },
  )();
}

/**
 * Artiste et liste de ses titres : lus dans l'index du catalogue (un fichier du bucket, gardé en
 * mémoire), donc sans aucune lecture Firestore. Une page d'artiste coûtait avant une lecture par titre.
 */
export async function getArtist(slug: string): Promise<Artist | null> {
  const a = (await getCatalogueIndex()).artists.find((x) => x.slug === slug);
  return a ? { id: a.id, slug: a.slug, name: a.name, count: a.count } : null;
}

export async function getArtistSongs(artistSlug: string): Promise<SongLite[]> {
  return (await getCatalogueIndex()).songs
    .filter((s) => s.artist?.slug === artistSlug)
    .sort((a, b) => Number(b.jouable) - Number(a.jouable) || a.title.localeCompare(b.title, "fr"))
    .map((s) => ({ songId: s.id, title: s.title, artist: s.artist!.name, artistSlug, url: `/artist/${artistSlug}/${s.slug}` }));
}

/* -------------------------------------------------------------------------- */
/* Index du catalogue : UN fichier dans le bucket au lieu de 14 500 lectures   */
/* -------------------------------------------------------------------------- */

/**
 * Recherche, sitemap et liste des artistes ont besoin de TOUT le catalogue.
 * Le relire dans Firestore coûterait ~17 000 lectures par instance (le forfait
 * gratuit en autorise 50 000 par jour). On garde donc un index compact
 * (titres, slugs, artistes : ~1 Mo gzippé) dans le bucket :
 *   - reconstruit depuis Firestore à la fin de l'import WordPress ;
 *   - mis à jour ligne par ligne à chaque modification dans /admin ;
 *   - lu une fois par heure et par instance.
 */
const INDEX_OBJECT = process.env.CATALOGUE_INDEX_OBJECT ?? "index/catalogue.json.gz";
const INDEX_TTL_MS = 3600_000;

interface LiteRow {
  id: number;
  slug: string;
  title: string;
  artist: { slug: string; name: string } | null;
  jouable: boolean;
  modifiedAt?: number;
}
interface IndexArtist {
  id: number;
  slug: string;
  name: string;
  count: number;
}
export interface CatalogueIndex {
  v: 1;
  builtAt: number;
  songs: LiteRow[];
  artists: IndexArtist[];
}

let indexMemo: { at: number; value: Promise<CatalogueIndex> } | null = null;
let searchMemo: { at: number; value: Promise<SearchIndex> } | null = null;

export function invalidateFullCatalogue() {
  indexMemo = null;
  searchMemo = null;
}

async function readIndexFile(): Promise<CatalogueIndex | null> {
  const { gcsGetMaybe } = await import("@/lib/gcs");
  const buf = await gcsGetMaybe(INDEX_OBJECT);
  if (!buf) return null;
  const { gunzipSync } = await import("node:zlib");
  return JSON.parse(gunzipSync(buf).toString("utf8")) as CatalogueIndex;
}

async function writeIndexFile(index: CatalogueIndex): Promise<void> {
  const { gcsPut } = await import("@/lib/gcs");
  const { gzipSync } = await import("node:zlib");
  await gcsPut(INDEX_OBJECT, gzipSync(Buffer.from(JSON.stringify(index)), { level: 9 }), "application/gzip");
}

/** Nombre de titres par artiste, recalculé depuis les chansons (toujours juste). */
function recount(index: CatalogueIndex) {
  const counts = new Map<string, number>();
  for (const s of index.songs) if (s.artist) counts.set(s.artist.slug, (counts.get(s.artist.slug) ?? 0) + 1);
  for (const a of index.artists) a.count = counts.get(a.slug) ?? 0;
}

/** Reconstruction complète depuis Firestore (~17 000 lectures : à éviter, sauf après l'import). */
export async function rebuildCatalogueIndex(): Promise<CatalogueIndex> {
  const [songs, artists] = await Promise.all([
    adminDb.collection(SONGS).select("id", "slug", "title", "artist", "jouable", "modifiedAt").get(),
    adminDb.collection(ARTISTS).get(),
  ]);
  const index: CatalogueIndex = {
    v: 1,
    builtAt: Date.now(),
    songs: songs.docs.map((d) => {
      const x = d.data() as LiteRow & { artist: { slug: string; name: string; id?: number } | null };
      return {
        id: x.id,
        slug: x.slug,
        title: x.title,
        artist: x.artist ? { slug: x.artist.slug, name: x.artist.name } : null,
        jouable: Boolean(x.jouable),
        modifiedAt: x.modifiedAt,
      };
    }),
    artists: artists.docs.map((d) => {
      const a = d.data() as ArtistDoc;
      return { id: a.id, slug: a.slug, name: a.name, count: a.count };
    }),
  };
  recount(index);
  await writeIndexFile(index);
  invalidateFullCatalogue();
  return index;
}

export function getCatalogueIndex(): Promise<CatalogueIndex> {
  if (!indexMemo || Date.now() - indexMemo.at > INDEX_TTL_MS) {
    const value = readIndexFile()
      .then((i) => i ?? rebuildCatalogueIndex())
      .catch((e) => {
        indexMemo = null;
        throw e;
      });
    indexMemo = { at: Date.now(), value };
  }
  return indexMemo.value;
}

/** Met à jour une chanson (ou la retire si `doc` est null) dans l'index du bucket. */
export async function patchCatalogueIndex(id: number, doc: SongDoc | null, artist?: ArtistDoc | null): Promise<void> {
  const index = (await readIndexFile()) ?? (await rebuildCatalogueIndex());
  index.songs = index.songs.filter((s) => s.id !== id);
  if (doc) {
    index.songs.push({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      artist: doc.artist ? { slug: doc.artist.slug, name: doc.artist.name } : null,
      jouable: doc.jouable,
      modifiedAt: doc.modifiedAt,
    });
  }
  if (artist && !index.artists.some((a) => a.slug === artist.slug)) {
    index.artists.push({ id: artist.id, slug: artist.slug, name: artist.name, count: 0 });
  }
  recount(index);
  index.builtAt = Date.now();
  await writeIndexFile(index);
  invalidateFullCatalogue();
}

export function getSearchIndex(): Promise<SearchIndex> {
  if (!searchMemo || Date.now() - searchMemo.at > INDEX_TTL_MS) {
    const value = getCatalogueIndex()
      .then((index) =>
        buildSearchIndex(
          index.songs.map((s) => ({
            songId: s.id,
            title: s.title,
            artist: s.artist?.name ?? "",
            artistSlug: s.artist?.slug,
            url: `/artist/${s.artist?.slug ?? "inconnu"}/${s.slug}`,
          })),
          index.artists.filter((a) => a.count > 0).map((a) => ({ slug: a.slug, name: a.name, count: a.count })),
        ),
      )
      .catch((e) => {
        searchMemo = null;
        throw e;
      });
    searchMemo = { at: Date.now(), value };
  }
  return searchMemo.value;
}

export async function getArtists(page = 1): Promise<{ artists: Artist[]; total: number }> {
  const all = (await getCatalogueIndex()).artists
    .filter((a) => a.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
  return { artists: all.slice((page - 1) * ARTISTS_PER_PAGE, page * ARTISTS_PER_PAGE), total: all.length };
}

export interface SitemapEntry {
  path: string;
  lastModified?: Date;
  jouable?: boolean;
}

export async function getAllSongPaths(): Promise<SitemapEntry[]> {
  return (await getCatalogueIndex()).songs.map((s) => ({
    path: `/artist/${s.artist?.slug ?? "inconnu"}/${s.slug}`,
    lastModified: s.modifiedAt ? new Date(s.modifiedAt) : undefined,
    jouable: s.jouable,
  }));
}

export async function getAllArtistPaths(): Promise<SitemapEntry[]> {
  return (await getCatalogueIndex()).artists.filter((a) => a.count > 0).map((a) => ({ path: `/artiste/${a.slug}` }));
}
