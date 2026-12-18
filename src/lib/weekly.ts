import "server-only";
import { unstable_cache, revalidateTag } from "next/cache";
import { adminDb } from "@/lib/firebase-admin";
import { getPlayableSongs, toLite } from "@/lib/catalogue";
import type { SongLite } from "@/lib/library-types";

/**
 * « Les 5 de la semaine » : 5 titres choisis dans /admin pour une semaine ISO
 * (lundi → dimanche, heure de Madagascar). Collection weekly/{2026-W51}.
 * Semaine non programmée : on reprend la dernière programmée, sinon les 5
 * derniers karaokés ajoutés — la vitrine n'est jamais vide.
 */
export const WEEKLY_SIZE = 5;
const TZ_OFFSET_MS = 3 * 3600_000; // Indian/Antananarivo, sans heure d'été

export function weekId(date = new Date()): string {
  const local = new Date(date.getTime() + TZ_OFFSET_MS);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // jeudi de la semaine ISO
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Lundi (date locale) d'une semaine ISO, pour l'affichage. */
export function weekMonday(id: string): Date {
  const [y, w] = id.split("-W").map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7);
  return monday;
}

export function shiftWeek(id: string, delta: number): string {
  return weekId(new Date(weekMonday(id).getTime() + delta * 7 * 86_400_000 + 12 * 3600_000));
}

export interface WeeklyDoc {
  weekId: string;
  title?: string;
  songs: SongLite[];
  updatedAt: number;
  /** Sortie différée (vote de la semaine) : la playlist n'apparaît qu'à cette heure. */
  releaseAt?: number;
}

export interface WeeklyView {
  weekId: string;
  title: string;
  songs: SongLite[];
  source: "programmée" | "précédente" | "automatique";
  /** Playlist programmée pour plus tard dans la semaine ; l'accueil bascule dessus à `releaseAt`. */
  upcoming?: { releaseAt: number; title: string; songs: SongLite[] };
}

export const getWeekly = unstable_cache(
  async (): Promise<WeeklyView> => {
    const id = weekId();
    const col = adminDb.collection("weekly");
    const own = await col.doc(id).get();
    let upcoming: WeeklyView["upcoming"];
    if (own.exists && (own.get("songs") as SongLite[])?.length) {
      const d = own.data() as WeeklyDoc;
      const title = d.title || "Les 5 de la semaine";
      if (!d.releaseAt || d.releaseAt <= Date.now()) return { weekId: id, title, songs: d.songs, source: "programmée" };
      upcoming = { releaseAt: d.releaseAt, title, songs: d.songs };
    }
    const prev = await col.where("weekId", "<", id).orderBy("weekId", "desc").limit(1).get();
    if (!prev.empty) {
      const d = prev.docs[0].data() as WeeklyDoc;
      if (d.songs?.length) return { weekId: id, title: d.title || "Les 5 de la semaine", songs: d.songs, source: "précédente", upcoming };
    }
    const latest = (await getPlayableSongs()).slice(0, WEEKLY_SIZE).map(toLite);
    return { weekId: id, title: "Les 5 de la semaine", songs: latest, source: "automatique", upcoming };
  },
  ["weekly:current"],
  // Une heure suffit : à minuit le lundi, la nouvelle semaine apparaît dans l'heure.
  { revalidate: 3600, tags: ["weekly", "songs"] },
);

export async function listWeeks(around: string): Promise<WeeklyDoc[]> {
  const ids = [-1, 0, 1, 2, 3].map((d) => shiftWeek(around, d));
  const snaps = await adminDb.getAll(...ids.map((id) => adminDb.collection("weekly").doc(id)));
  return snaps.map((s, i) => (s.exists ? (s.data() as WeeklyDoc) : { weekId: ids[i], songs: [], updatedAt: 0 }));
}

export async function saveWeek(id: string, songs: SongLite[], title?: string, releaseAt?: number) {
  if (!/^\d{4}-W\d{2}$/.test(id)) throw new Error("Semaine invalide.");
  const doc: WeeklyDoc = { weekId: id, songs: songs.slice(0, WEEKLY_SIZE), updatedAt: Date.now() };
  if (title?.trim()) doc.title = title.trim().slice(0, 60);
  if (releaseAt && releaseAt > Date.now()) doc.releaseAt = releaseAt;
  await adminDb.collection("weekly").doc(id).set(doc);
  revalidateTag("weekly");
}
