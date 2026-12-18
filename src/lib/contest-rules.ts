/**
 * Le vote de la semaine — règles pures (aucune dépendance serveur ni navigateur),
 * partagées par les routes, les pages et les tests.
 *
 *   dimanche 18:00 → lundi 08:00   propositions (fermées dès que la liste atteint 10 titres)
 *   lundi 08:00    → mardi 08:00   vote
 *   mardi 08:00                    les 5 plus votées sont retenues ; demande d'autorisation aux artistes
 *   vendredi 07:00                 sortie
 *
 * Toutes les heures sont celles de Madagascar (UTC+3, sans heure d'été). Aucune tâche
 * planifiée : la phase se déduit de l'heure, et les écritures hors phase sont refusées.
 */
export const CONTEST = {
  maxProposals: 10,
  winners: 5,
  /** Voix par personne (une seule par chanson). */
  maxVotes: 3,
  proposalsPerUser: 1,
  open: { day: 0, hour: 18 }, // dimanche
  vote: { day: 1, hour: 8 }, // lundi
  close: { day: 2, hour: 8 }, // mardi
  release: { day: 5, hour: 7 }, // vendredi
} as const;

const H = 3_600_000;
const D = 24 * H;
export const CONTEST_TZ = "Indian/Antananarivo";
const TZ = 3 * H;

export interface Timeline {
  /** Semaine ISO du vendredi de sortie, ex. "2026-W52". */
  id: string;
  openAt: number;
  voteAt: number;
  closeAt: number;
  releaseAt: number;
  nextOpenAt: number;
}

const after = (p: { day: number; hour: number }) => (((p.day - CONTEST.open.day + 7) % 7) * 24 + p.hour - CONTEST.open.hour) * H;

function isoWeek(ts: number): string {
  const local = new Date(ts + TZ);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const week = Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / D + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Cycle en cours à l'instant `now` : celui dont l'ouverture (dimanche 18:00) est la plus récente. */
export function timelineAt(now = Date.now()): Timeline {
  const local = new Date(now + TZ);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  let open = midnight - ((local.getUTCDay() - CONTEST.open.day + 7) % 7) * D + CONTEST.open.hour * H;
  if (open > now + TZ) open -= 7 * D;
  const openAt = open - TZ;
  const releaseAt = openAt + after(CONTEST.release);
  return { id: isoWeek(releaseAt), openAt, voteAt: openAt + after(CONTEST.vote), closeAt: openAt + after(CONTEST.close), releaseAt, nextOpenAt: openAt + 7 * D };
}

export type Phase = "proposals" | "full" | "voting" | "preparing" | "released";

export function phaseAt(now: number, t: Pick<Timeline, "voteAt" | "closeAt" | "releaseAt">, activeCount: number): Phase {
  if (now < t.voteAt) return activeCount >= CONTEST.maxProposals ? "full" : "proposals";
  if (now < t.closeAt) return "voting";
  if (now < t.releaseAt) return "preparing";
  return "released";
}

export type AuthStatus = "todo" | "sent" | "granted" | "refused";
export const AUTH_LABEL: Record<AuthStatus, string> = {
  todo: "Autorisation à demander",
  sent: "Autorisation demandée à l’artiste",
  granted: "Autorisation accordée",
  refused: "Refusée par l’artiste",
};

export interface Person {
  uid: string;
  name: string;
  email: string;
}

export interface Proposal {
  key: string;
  title: string;
  artist: string;
  /** Fiche du catalogue (paroles déjà en ligne), si la chanson en vient. */
  songId?: number;
  url?: string;
  by: Person;
  at: number;
  votes: number;
  removed?: { at: number; by: string; reason: string };
  auth: { status: AuthStatus; contact?: string; note?: string; sentAt?: number; answeredAt?: number; by?: string };
  /** Karaoké publié correspondant, une fois produit. */
  released?: { songId: number; title: string; artist: string; artistSlug?: string; url: string };
}

export interface LogEntry {
  at: number;
  by: string;
  text: string;
}

export interface ContestDoc extends Omit<Timeline, "nextOpenAt"> {
  proposals: Proposal[];
  voters: number;
  log: LogEntry[];
  updatedAt: number;
}

export interface VoteDoc extends Person {
  keys: string[];
  createdAt: number;
  updatedAt: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): Result<never> => ({ ok: false, error });

export const emptyContest = (t: Timeline): ContestDoc => ({
  id: t.id, openAt: t.openAt, voteAt: t.voteAt, closeAt: t.closeAt, releaseAt: t.releaseAt, proposals: [], voters: 0, log: [], updatedAt: 0,
});

export const active = (d: Pick<ContestDoc, "proposals">) => d.proposals.filter((p) => !p.removed);

/** Minuscules, sans accents ni ponctuation : sert à repérer les doublons. */
export const normKey = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

const log = (d: ContestDoc, at: number, by: string, text: string): LogEntry[] => [...d.log, { at, by, text }].slice(-300);

export interface ProposalInput {
  title: unknown;
  artist: unknown;
  songId?: number;
  url?: string;
}

/** Ajoute une proposition (appelé dans une transaction). */
export function applyProposal(prev: ContestDoc | null, t: Timeline, now: number, user: Person, input: ProposalInput): Result<ContestDoc> {
  const doc = prev ?? emptyContest(t);
  const title = clean(input.title, 80);
  const artist = clean(input.artist, 60);
  if (title.length < 2 || artist.length < 2) return fail("Indique le titre et l’artiste.");
  if (now < doc.openAt || now >= doc.voteAt) return fail("Les propositions sont fermées pour cette semaine.");
  const list = active(doc);
  if (list.length >= CONTEST.maxProposals) return fail("La liste est complète : les 10 chansons sont choisies.");
  if (list.filter((p) => p.by.uid === user.uid).length >= CONTEST.proposalsPerUser) return fail("Tu as déjà proposé une chanson cette semaine.");
  const dk = `${normKey(artist)}|${normKey(title)}`;
  if (list.some((p) => (input.songId && p.songId === input.songId) || `${normKey(p.artist)}|${normKey(p.title)}` === dk))
    return fail("Cette chanson est déjà dans la liste.");
  const key = `p${doc.proposals.length + 1}`;
  const proposal: Proposal = { key, title, artist, by: user, at: now, votes: 0, auth: { status: "todo" } };
  if (input.songId) {
    proposal.songId = input.songId;
    if (input.url) proposal.url = input.url;
  }
  return {
    ok: true,
    value: { ...doc, proposals: [...doc.proposals, proposal], log: log(doc, now, user.email || user.name, `Proposition : ${title} — ${artist}`), updatedAt: now },
  };
}

/** Remplace le choix d'un votant (`before` → `keys`) et met les compteurs à jour. */
export function applyVote(doc: ContestDoc | null, now: number, before: string[], keys: unknown): Result<{ doc: ContestDoc; keys: string[] }> {
  if (!doc || now < doc.voteAt) return fail("Le vote n’est pas encore ouvert.");
  if (now >= doc.closeAt) return fail("Le vote est clos.");
  if (!Array.isArray(keys) || keys.some((k) => typeof k !== "string")) return fail("Vote invalide.");
  const wanted = [...new Set(keys as string[])];
  if (wanted.length > CONTEST.maxVotes) return fail(`Tu as ${CONTEST.maxVotes} voix au maximum.`);
  const valid = new Set(active(doc).map((p) => p.key));
  if (wanted.some((k) => !valid.has(k))) return fail("Cette chanson n’est plus dans la liste.");
  const prev = new Set(before);
  const next = new Set(wanted);
  const proposals = doc.proposals.map((p) => {
    const delta = (next.has(p.key) ? 1 : 0) - (prev.has(p.key) ? 1 : 0);
    return delta ? { ...p, votes: Math.max(0, p.votes + delta) } : p;
  });
  const voters = Math.max(0, doc.voters + (wanted.length ? 1 : 0) - (before.length ? 1 : 0));
  return { ok: true, value: { doc: { ...doc, proposals, voters, updatedAt: now }, keys: wanted } };
}

export interface Ranked extends Proposal {
  rank: number;
  /** Fait partie des 5 retenues (les refus d'artiste sont remplacés par la suivante). */
  winner: boolean;
}

/** Classement : plus de voix d'abord ; à égalité, la première proposée passe devant. */
export function ranking(doc: Pick<ContestDoc, "proposals">): Ranked[] {
  let kept = 0;
  return active(doc)
    .sort((a, b) => b.votes - a.votes || a.at - b.at)
    .map((p, i) => {
      const winner = p.auth.status !== "refused" && kept < CONTEST.winners;
      if (winner) kept++;
      return { ...p, rank: i + 1, winner };
    });
}

export type AdminAction =
  | { type: "remove"; key: string; reason?: string }
  | { type: "restore"; key: string }
  | { type: "auth"; key: string; status: AuthStatus; contact?: string; note?: string }
  | { type: "link"; key: string; released: Proposal["released"] | null };

/** Actions du back-office : chacune laisse une ligne dans le journal. */
export function applyAdmin(doc: ContestDoc | null, now: number, admin: string, a: AdminAction): Result<ContestDoc> {
  if (!doc) return fail("Semaine introuvable.");
  const p = doc.proposals.find((x) => x.key === a.key);
  if (!p) return fail("Proposition introuvable.");
  const name = `${p.title} — ${p.artist}`;
  let next: Proposal;
  let text: string;
  if (a.type === "remove") {
    if (p.removed) return fail("Déjà retirée.");
    const reason = clean(a.reason, 200) || "sans motif";
    next = { ...p, removed: { at: now, by: admin, reason } };
    text = `Retirée : ${name} (${reason})`;
  } else if (a.type === "restore") {
    if (!p.removed) return fail("Cette proposition n’est pas retirée.");
    if (active(doc).length >= CONTEST.maxProposals) return fail("La liste est déjà complète.");
    next = { ...p };
    delete next.removed;
    text = `Rétablie : ${name}`;
  } else if (a.type === "auth") {
    if (!(a.status in AUTH_LABEL)) return fail("Statut invalide.");
    const auth: Proposal["auth"] = { ...p.auth, status: a.status, by: admin };
    const contact = clean(a.contact, 120);
    const note = clean(a.note, 500);
    if (contact) auth.contact = contact;
    else delete auth.contact;
    if (note) auth.note = note;
    else delete auth.note;
    if (a.status !== p.auth.status) {
      if (a.status === "sent") auth.sentAt = now;
      if (a.status === "granted" || a.status === "refused") auth.answeredAt = now;
    }
    next = { ...p, auth };
    text = `Autorisation « ${AUTH_LABEL[a.status]} » : ${name}${note ? ` (${note})` : ""}`;
  } else {
    next = { ...p };
    if (a.released) next.released = a.released;
    else delete next.released;
    text = a.released ? `Karaoké associé : ${name} → n° ${a.released.songId}` : `Karaoké dissocié : ${name}`;
  }
  // Une chanson retirée perd ses voix dans le classement, mais on garde le compteur pour l'historique.
  return { ok: true, value: { ...doc, proposals: doc.proposals.map((x) => (x.key === a.key ? next : x)), log: log(doc, now, admin, text), updatedAt: now } };
}

/** Ce que voit le public : ni e-mail, ni identifiant, ni chansons retirées. */
export interface PublicProposal {
  key: string;
  title: string;
  artist: string;
  url?: string;
  by: string;
  votes: number;
  rank: number;
  winner: boolean;
  auth: AuthStatus;
  released?: Proposal["released"];
}
export interface PublicContest extends Timeline {
  proposals: PublicProposal[];
  voters: number;
  now: number;
}

export function publicView(doc: ContestDoc | null, t: Timeline, now: number): PublicContest {
  const d = doc ?? emptyContest(t);
  const closed = now >= d.closeAt;
  const released = now >= d.releaseAt;
  const proposals = ranking(d).map((p) => {
    const out: PublicProposal = {
      key: p.key, title: p.title, artist: p.artist, by: p.by.name.split(/\s+/)[0] || "Quelqu’un",
      votes: now >= d.voteAt ? p.votes : 0, rank: p.rank, winner: closed && p.winner, auth: closed ? p.auth.status : "todo",
    };
    if (p.url) out.url = p.url;
    if (released && p.released) out.released = p.released;
    return out;
  });
  // Avant la clôture, l'ordre d'arrivée : le classement ne se dévoile qu'avec les voix.
  if (now < d.voteAt) proposals.sort((a, b) => Number(a.key.slice(1)) - Number(b.key.slice(1)));
  return { id: d.id, openAt: d.openAt, voteAt: d.voteAt, closeAt: d.closeAt, releaseAt: d.releaseAt, nextOpenAt: d.openAt + 7 * D, proposals, voters: d.voters, now };
}
