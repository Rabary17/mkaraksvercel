export type MediaKind = "audio" | "lyrics" | "chord";
export const MEDIA_KINDS: MediaKind[] = ["audio", "lyrics", "chord"];

/**
 * Versions pré-calculées de l'instrumental dans un autre ton (−8 … +8 demi-tons, méthode « hybride » de
 * scripts/karaoke/tonalite.py). Dans la fiche et dans l'URL /media, un ton s'écrit tm3 (−3) ou tp2 (+2) :
 * un nom de champ Firestore ne peut pas contenir de « - ».
 */
export const TONE_MAX = 8;
export type ToneKind = `t${"m" | "p"}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
const TONE_KIND = /^t([mp])([1-8])$/;
export function isToneKind(kind: string): kind is ToneKind {
  return TONE_KIND.test(kind);
}
/** "tm3" → −3 ; null si ce n'est pas un nom de ton. */
export function toneOf(kind: string): number | null {
  const m = TONE_KIND.exec(kind);
  return m ? (m[1] === "m" ? -1 : 1) * Number(m[2]) : null;
}
export function toneKind(semitones: number): ToneKind | null {
  if (!Number.isInteger(semitones) || semitones === 0 || Math.abs(semitones) > TONE_MAX) return null;
  return `t${semitones < 0 ? "m" : "p"}${Math.abs(semitones)}` as ToneKind;
}

export interface Artist {
  id: number;
  slug: string;
  name: string;
  count: number;
}

/** Champ `mkaraks` ajouté à la REST API par le plugin WP mkaraks-headless. */
export interface SongMedia {
  artist: { id: number; name: string; slug: string } | null;
  audio: string | null;
  lyrics: string | null;
  chord: string | null;
  key: string | null; // tonalité, ex. "D Major"
  bpm: string | null; // get_post_meta renvoie une chaîne, ex. "85"
  genre: string | null; // casse non normalisée côté WordPress : "folk", "Reggae"
  /** Instrumental déjà décalé : { tm3: chemin, tp2: chemin… } (absent : seul le décalage en direct existe). */
  tones?: Partial<Record<ToneKind, string>> | null;
  /** Notes de chaque instrument (mode musicien), fabriquées avec le karaoké automatique. */
  notes?: string | null;
  /** Pistes du lecteur : un fichier par instrument, que l'appli mélange elle-même (mode musicien). */
  tracks?: Partial<Record<TrackName, string>> | null;
}

export interface Song {
  id: number;
  slug: string;
  title: string;
  lyricsHtml?: string;
  media: SongMedia;
}

export interface LyricWord {
  word: string;
  start: number;
  end: number;
}
export interface LyricLine {
  start: number;
  end: number;
  text: string;
  words: LyricWord[];
}
export interface ChordSegment {
  start: number;
  end: number;
  chord_majmin: string;
  chord_simple_pop?: string;
}

/** Réponse de /api/songs/[id]/manifest */
export interface SongManifest {
  songId: number;
  title: string;
  artist: string;
  keyName: string | null;
  /** Date (ms) jusqu'à laquelle les clés peuvent servir hors ligne. */
  offlineUntil: number;
  files: Partial<Record<MediaKind, { src: string; key: string }>>;
  /** Versions pré-calculées de l'instrumental, par nombre de demi-tons ("-3", "2") ; absent : décalage en direct. */
  tones?: Record<string, { src: string; key: string }>;
  /** Notes de chaque instrument (mode musicien) ; absent : la chanson n'en a pas. */
  notes?: { src: string; key: string };
  /** Pistes séparées (mode musicien) : l'appli les mélange, coupe celles qu'on veut et gère la transposition. */
  tracks?: Partial<Record<TrackName, { src: string; key: string }>>;
}

/** Instruments du mode musicien, dans l'ordre d'affichage. */
export const INSTRUMENTS = ["voice", "guitar", "piano", "bass", "drums", "other"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
/**
 * Pistes du lecteur, une par instrument. La somme de drums + bass + guitar + piano + other redonne l'instrumental ;
 * voice est la voix d'origine (coupée par défaut) ; clic contient les claquements du décompte (toujours joué).
 * Dans l'URL /media et l'API du traitement : « s-guitar ».
 */
export const TRACK_NAMES = ["drums", "bass", "guitar", "piano", "other", "voice", "clic"] as const;
export type TrackName = (typeof TRACK_NAMES)[number];
export function trackOf(kind: string): TrackName | null {
  const m = /^s-([a-z]+)$/.exec(kind);
  return m && (TRACK_NAMES as readonly string[]).includes(m[1]) ? (m[1] as TrackName) : null;
}
/** Pistes séparées gardées en archive (« p-drums ») : sources des modèles de séparation. */
export const STEM_SOURCES = ["vocals", "drums", "bass", "other", "guitar", "piano"] as const;
export type StemSource = (typeof STEM_SOURCES)[number];
export function stemOf(kind: string): StemSource | null {
  const m = /^p-([a-z]+)$/.exec(kind);
  return m && (STEM_SOURCES as readonly string[]).includes(m[1]) ? (m[1] as StemSource) : null;
}

/** [début s, durée s, note MIDI] */
export type Note = [number, number, number];
/** [instant s, k = grosse caisse | s = caisse claire | h = charleston] */
export type DrumHit = [number, "k" | "s" | "h"];
export interface InstrumentNotes {
  mode: "mono" | "poly" | "drums";
  notes?: Note[];
  hits?: DrumHit[];
  /** Accords de cette piste : [début s, fin s, "C:maj"]. */
  chords?: [number, number, string][];
}
/** Contenu de notes.json (scripts/karaoke/notes.py). Les notes sont dans le ton d'origine. */
export interface SongNotes {
  v: number;
  instruments: Partial<Record<Instrument, InstrumentNotes>>;
}

export interface SessionUser {
  id: number;
  name: string;
}
