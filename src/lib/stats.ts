import "server-only";
import { AggregateField, FieldPath, FieldValue } from "firebase-admin/firestore";
import { allAuthUsers } from "@/lib/auth-users";
import { adminDb } from "@/lib/firebase-admin";

/**
 * Statistiques d'usage. Tout est écrit côté serveur (jamais par le navigateur) :
 *   plays/{uid}_{songId}_{tranche de 30 min}  une écoute (le doublon dans la même tranche est refusé)
 *   songStats/{songId}                        compteur de la chanson
 *   statsDaily/{AAAA-MM-JJ}                   agrégats du jour (écoutes, chansons, artistes, heures, appareils, pays, chanteurs)
 *   users/{uid}.stats                         écoutes de l'utilisateur
 * Une écoute = 4 écritures + 1 lecture Firestore : voir la note sur le quota dans MISE-EN-PROD.md.
 */
export const LISTEN_SECONDS = 30;
const BUCKET_MS = 30 * 60_000;

export type Device = "mobile" | "tablette" | "ordinateur";

export const deviceOf = (ua: string): Device => {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return "tablette";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  return "ordinateur";
};

export const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

const safeKey = (v: string, max = 60) => v.replace(/[^A-Za-z0-9_-]/g, "").slice(0, max) || "inconnu";

export async function recordPlay(input: { uid: string; songId: number; ua: string; country: string | null }): Promise<"counted" | "duplicate" | "unknown_song"> {
  const { uid, songId } = input;
  const song = (await adminDb.collection("songs").doc(String(songId)).get()).data() as { artistSlug?: string | null; jouable?: boolean } | undefined;
  if (!song) return "unknown_song";
  const now = Date.now();
  const day = dayKey(now);
  const hour = new Date(now).getUTCHours();
  const artist = safeKey(song.artistSlug ?? "inconnu", 100);
  const device = deviceOf(input.ua);
  const country = /^[A-Za-z]{2}$/.test(input.country ?? "") ? input.country!.toUpperCase() : "??";
  const inc = FieldValue.increment(1);

  const batch = adminDb.batch();
  batch.create(adminDb.collection("plays").doc(`${safeKey(uid, 128)}_${songId}_${Math.floor(now / BUCKET_MS)}`), { uid, songId, artist, at: now, day, hour, device, country });
  batch.set(adminDb.collection("songStats").doc(String(songId)), { plays: inc, lastPlayedAt: now }, { merge: true });
  batch.set(
    adminDb.collection("statsDaily").doc(day),
    {
      day,
      plays: inc,
      songs: { [songId]: inc },
      artists: { [artist]: inc },
      hours: { [hour]: inc },
      devices: { [device]: inc },
      countries: { [country]: inc },
      uids: { [safeKey(uid, 128)]: inc },
    },
    { merge: true },
  );
  batch.set(adminDb.collection("users").doc(uid), { stats: { plays: inc, lastPlayAt: now } }, { merge: true });
  try {
    await batch.commit();
    return "counted";
  } catch (e) {
    if ((e as { code?: number }).code === 6) return "duplicate"; // ALREADY_EXISTS : même chanson, même personne, même demi-heure
    throw e;
  }
}

/* ------------------------------ Lecture (admin) ------------------------------ */

export interface Ranked {
  key: string;
  label: string;
  sub?: string;
  value: number;
}

export interface StatsOverview {
  generatedAt: number;
  days: number;
  plays: { today: number; last7d: number; lastNd: number; total: number };
  series: { day: string; plays: number; singers: number; signups: number }[];
  singers: { today: number; last7d: number; last30d: number };
  accounts: {
    total: number;
    new7d: number;
    newNd: number;
    active7d: number;
    active30d: number;
    verified: number;
    providers: Record<string, number>;
    withPlays: number;
  };
  library: { favorites: number; playlists: number };
  topSongs: Ranked[];
  topSongsAllTime: Ranked[];
  topArtists: Ranked[];
  topSingers: Ranked[];
  hours: number[]; // 24 valeurs, heures UTC
  devices: Record<string, number>;
  countries: Ranked[];
}

const PROVIDER_LABEL: Record<string, string> = { "google.com": "Google", "facebook.com": "Facebook", password: "E-mail" };
const sumMap = (into: Map<string, number>, m: unknown) => {
  if (!m || typeof m !== "object") return;
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) if (typeof v === "number") into.set(k, (into.get(k) ?? 0) + v);
};
const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    console.error("[stats]", e);
    return fallback;
  }
}

export async function getStatsOverview(days = 30): Promise<StatsOverview> {
  days = Math.min(90, Math.max(7, Math.round(days)));
  const now = Date.now();
  const first = dayKey(now - (days - 1) * 86_400_000);
  const dayList = Array.from({ length: days }, (_, i) => dayKey(now - (days - 1 - i) * 86_400_000));

  const [dailySnap, users, totalPlays, withPlays, favorites, playlists, allTime, topUsers] = await Promise.all([
    safe(adminDb.collection("statsDaily").where(FieldPath.documentId(), ">=", first).get(), null),
    safe(allAuthUsers(), []),
    safe(adminDb.collection("songStats").aggregate({ total: AggregateField.sum("plays") }).get().then((s) => Number(s.data().total ?? 0)), 0),
    safe(adminDb.collection("users").where("stats.plays", ">", 0).count().get().then((s) => s.data().count), 0),
    safe(adminDb.collectionGroup("favorites").count().get().then((s) => s.data().count), 0),
    safe(adminDb.collectionGroup("playlists").count().get().then((s) => s.data().count), 0),
    safe(adminDb.collection("songStats").orderBy("plays", "desc").limit(15).get(), null),
    safe(adminDb.collection("users").orderBy("stats.plays", "desc").limit(15).get(), null),
  ]);

  // Jours
  const byDay = new Map<string, FirebaseFirestore.DocumentData>();
  dailySnap?.forEach((d) => byDay.set(d.id, d.data()));
  const songs = new Map<string, number>();
  const artists = new Map<string, number>();
  const countries = new Map<string, number>();
  const devices = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);
  const uids7 = new Set<string>();
  const uidsN = new Set<string>();
  const signupsByDay = new Map<string, number>();
  for (const u of users) {
    const d = dayKey(Date.parse(u.metadata.creationTime));
    signupsByDay.set(d, (signupsByDay.get(d) ?? 0) + 1);
  }
  const series = dayList.map((day, i) => {
    const d = byDay.get(day);
    const uids = Object.keys((d?.uids as object | undefined) ?? {});
    uids.forEach((u) => {
      uidsN.add(u);
      if (i >= days - 7) uids7.add(u);
    });
    sumMap(songs, d?.songs);
    sumMap(artists, d?.artists);
    sumMap(countries, d?.countries);
    sumMap(devices, d?.devices);
    for (const [h, v] of Object.entries((d?.hours as Record<string, number> | undefined) ?? {})) hours[Number(h)] += v;
    return { day, plays: (d?.plays as number | undefined) ?? 0, singers: uids.length, signups: signupsByDay.get(day) ?? 0 };
  });
  const lastNd = series.reduce((a, s) => a + s.plays, 0);
  const last7d = series.slice(-7).reduce((a, s) => a + s.plays, 0);

  // Noms des chansons / artistes cités (une seule lecture groupée chacun)
  const songIds = new Set<string>([...top(songs, 15).map(([k]) => k), ...(allTime?.docs.map((d) => d.id) ?? [])]);
  const artistSlugs = top(artists, 15).map(([k]) => k);
  const [songDocs, artistDocs] = await Promise.all([
    songIds.size ? safe(adminDb.getAll(...[...songIds].map((id) => adminDb.collection("songs").doc(id))), []) : [],
    artistSlugs.length ? safe(adminDb.getAll(...artistSlugs.map((s) => adminDb.collection("artists").doc(s))), []) : [],
  ]);
  const songInfo = new Map(songDocs.map((d) => [d.id, d.data() as { title?: string; artist?: { name?: string } | null } | undefined]));
  const artistName = new Map(artistDocs.map((d) => [d.id, (d.data() as { name?: string } | undefined)?.name]));
  const songRow = (id: string, value: number): Ranked => ({ key: id, label: songInfo.get(id)?.title ?? `Titre n° ${id}`, sub: songInfo.get(id)?.artist?.name ?? undefined, value });

  const authById = new Map(users.map((u) => [u.uid, u]));
  const providers: Record<string, number> = {};
  for (const u of users) for (const p of u.providerData) providers[PROVIDER_LABEL[p.providerId] ?? p.providerId] = (providers[PROVIDER_LABEL[p.providerId] ?? p.providerId] ?? 0) + 1;
  const age = (t: string | undefined) => (t ? now - Date.parse(t) : Infinity);

  return {
    generatedAt: now,
    days,
    plays: { today: series[series.length - 1]?.plays ?? 0, last7d, lastNd, total: totalPlays },
    series,
    singers: { today: series[series.length - 1]?.singers ?? 0, last7d: uids7.size, last30d: uidsN.size },
    accounts: {
      total: users.length,
      new7d: users.filter((u) => age(u.metadata.creationTime) < 7 * 86_400_000).length,
      newNd: users.filter((u) => age(u.metadata.creationTime) < days * 86_400_000).length,
      active7d: users.filter((u) => age(u.metadata.lastRefreshTime ?? undefined) < 7 * 86_400_000).length,
      active30d: users.filter((u) => age(u.metadata.lastRefreshTime ?? undefined) < 30 * 86_400_000).length,
      verified: users.filter((u) => u.emailVerified).length,
      providers,
      withPlays,
    },
    library: { favorites, playlists },
    topSongs: top(songs, 15).map(([id, v]) => songRow(id, v)),
    topSongsAllTime: (allTime?.docs ?? []).map((d) => songRow(d.id, Number(d.get("plays") ?? 0))),
    topArtists: top(artists, 15).map(([slug, v]) => ({ key: slug, label: artistName.get(slug) ?? slug, value: v })),
    topSingers: (topUsers?.docs ?? []).map((d) => {
      const au = authById.get(d.id);
      const name = (d.get("name") as string) || au?.displayName || "";
      const email = (d.get("email") as string) || au?.email || "";
      return { key: d.id, label: name || email || d.id, sub: name ? email || undefined : undefined, value: Number(d.get("stats.plays") ?? 0) };
    }),
    hours,
    devices: Object.fromEntries(devices),
    countries: top(countries, 12).map(([c, v]) => ({ key: c, label: c, value: v })),
  };
}
