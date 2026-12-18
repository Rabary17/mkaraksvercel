import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { getSongById, songUrl, toLite } from "@/lib/catalogue";
import { saveWeek } from "@/lib/weekly";
import {
  type AdminAction, type ContestDoc, type Person, type PublicContest, type VoteDoc,
  applyAdmin, applyProposal, applyVote, publicView, ranking, timelineAt,
} from "@/lib/contest-rules";

/**
 * Le vote de la semaine — accès Firestore.
 *   contests/{2026-W52}             la semaine : propositions, compteurs, autorisations, journal
 *   contests/{2026-W52}/votes/{uid} le bulletin de chaque votant (qui, quoi, quand)
 * Rien n'est jamais supprimé : une proposition retirée reste dans le document, marquée « retirée ».
 */
const COL = "contests";
const ref = (id: string) => adminDb.collection(COL).doc(id);

export class ContestError extends Error {}

/** Horloge du vote. Décalable uniquement face à l'émulateur Firestore (tests locaux), jamais en production. */
export const contestNow = () => Date.now() + (process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.CONTEST_CLOCK_OFFSET_MS) || 0 : 0);

/** Lecture publique, mise en cache : un vote ou une proposition la rafraîchit aussitôt. */
const readContest = (id: string) =>
  unstable_cache(async () => ((await ref(id).get()).data() as ContestDoc | undefined) ?? null, ["contest", id], { revalidate: 300, tags: ["contest"] })();

export async function getPublicContest(now = contestNow()): Promise<PublicContest> {
  const t = timelineAt(now);
  return publicView(await readContest(t.id), t, now);
}

export async function person(uid: string): Promise<Person> {
  const u = await adminAuth.getUser(uid);
  return { uid, name: u.displayName || u.email?.split("@")[0] || "Membre", email: u.email ?? "" };
}

export async function getMyVote(uid: string, now = contestNow()) {
  const t = timelineAt(now);
  const [vote, doc] = await Promise.all([ref(t.id).collection("votes").doc(uid).get(), readContest(t.id)]);
  return {
    keys: ((vote.data() as VoteDoc | undefined)?.keys ?? []) as string[],
    proposed: (doc?.proposals ?? []).filter((p) => !p.removed && p.by.uid === uid).map((p) => p.key),
  };
}

export async function propose(uid: string, input: { title?: unknown; artist?: unknown; songId?: unknown }) {
  const now = contestNow();
  const t = timelineAt(now);
  const user = await person(uid);
  let title = input.title;
  let artist = input.artist;
  let songId: number | undefined;
  let url: string | undefined;
  if (Number.isInteger(input.songId) && (input.songId as number) > 0) {
    const song = await getSongById(input.songId as number);
    if (!song) throw new ContestError("Chanson introuvable dans le catalogue.");
    if (song.media.audio) throw new ContestError("Cette chanson existe déjà en karaoké : tu peux la chanter tout de suite.");
    songId = song.id;
    title = song.title;
    artist = song.media.artist?.name ?? artist;
    url = songUrl(song);
  }
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref(t.id));
    const r = applyProposal((snap.data() as ContestDoc | undefined) ?? null, t, now, user, { title, artist, songId, url });
    if (!r.ok) throw new ContestError(r.error);
    tx.set(ref(t.id), r.value);
  });
  revalidateTag("contest");
}

export async function vote(uid: string, keys: unknown): Promise<string[]> {
  const now = contestNow();
  const t = timelineAt(now);
  const user = await person(uid);
  const voteRef = ref(t.id).collection("votes").doc(uid);
  const saved = await adminDb.runTransaction(async (tx) => {
    const [snap, mine] = await Promise.all([tx.get(ref(t.id)), tx.get(voteRef)]);
    const before = mine.data() as VoteDoc | undefined;
    const r = applyVote((snap.data() as ContestDoc | undefined) ?? null, now, before?.keys ?? [], keys);
    if (!r.ok) throw new ContestError(r.error);
    tx.set(ref(t.id), r.value.doc);
    const ballot: VoteDoc = { ...user, keys: r.value.keys, createdAt: before?.createdAt ?? now, updatedAt: now };
    tx.set(voteRef, ballot);
    return r.value.keys;
  });
  revalidateTag("contest");
  return saved;
}

/* ------------------------------ back-office ------------------------------ */

export async function listContests(limit = 26): Promise<ContestDoc[]> {
  const snap = await adminDb.collection(COL).orderBy("openAt", "desc").limit(limit).get();
  return snap.docs.map((d) => d.data() as ContestDoc);
}

export async function listVotes(id: string): Promise<VoteDoc[]> {
  const snap = await ref(id).collection("votes").orderBy("updatedAt", "desc").limit(2000).get();
  return snap.docs.map((d) => d.data() as VoteDoc);
}

export async function adminAction(id: string, admin: string, action: AdminAction & { songId?: number }) {
  let a: AdminAction = action;
  if (action.type === "link") {
    const song = action.songId ? await getSongById(action.songId) : null;
    if (action.songId && !song) throw new ContestError("Karaoké introuvable.");
    if (song && !song.media.audio) throw new ContestError("Ce titre n’a pas encore d’audio : ajoute d’abord le karaoké.");
    a = { type: "link", key: action.key, released: song ? toLite(song) : null };
  }
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref(id));
    const r = applyAdmin((snap.data() as ContestDoc | undefined) ?? null, contestNow(), admin, a);
    if (!r.ok) throw new ContestError(r.error);
    tx.set(ref(id), r.value);
  });
  revalidateTag("contest");
}

/** Programme les gagnantes déjà produites dans « Les 5 de la semaine », visibles à partir du vendredi 7 h. */
export async function publishWinners(id: string, admin: string): Promise<number> {
  const snap = await ref(id).get();
  const doc = snap.data() as ContestDoc | undefined;
  if (!doc) throw new ContestError("Semaine introuvable.");
  const songs = ranking(doc).filter((p) => p.winner && p.released).map((p) => p.released!);
  if (!songs.length) throw new ContestError("Associe d’abord au moins un karaoké publié à une chanson retenue.");
  await saveWeek(id, songs, "Vos 5 de la semaine", doc.releaseAt);
  await ref(id).update({
    log: [...doc.log, { at: contestNow(), by: admin, text: `Programmé dans « Les 5 de la semaine » : ${songs.length} titre(s), sortie vendredi 7 h` }].slice(-300),
    updatedAt: contestNow(),
  });
  revalidateTag("contest");
  return songs.length;
}
