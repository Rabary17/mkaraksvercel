import "server-only";
import { adminDb } from "@/lib/firebase-admin";
import { SONGS, type SongDoc } from "@/lib/catalogue";
import { visualPath } from "@/lib/song-visual";

/**
 * Publication automatique sur la page Facebook de Mkaraks à la sortie d'un karaoké.
 * Variable : FACEBOOK_PAGE_TOKEN (jeton de PAGE longue durée, droit pages_manage_posts). Le jeton désigne déjà la page :
 * FACEBOOK_PAGE_ID est facultatif.
 * Sans elles, rien n'est publié et l'enregistrement de la chanson n'est jamais bloqué.
 * La publication automatique se coupe d'un clic dans le back-office (voir getFacebookSettings).
 */
const GRAPH = process.env.FACEBOOK_GRAPH_URL || "https://graph.facebook.com";
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://mkaraks.com").replace(/\/$/, "");

export interface FacebookStatus {
  postId?: string;
  url?: string;
  at: number;
  error?: string;
}
export type SongWithSocial = SongDoc & { social?: { facebook?: FacebookStatus } };

export const facebookConfigured = () => Boolean(process.env.FACEBOOK_PAGE_TOKEN);

/**
 * Interrupteur de la publication AUTOMATIQUE (back-office → tableau de bord ou fiche d'un karaoké).
 * Stocké dans Firestore (meta/facebook) : on le change sans redéployer. Sans réglage enregistré, la publication
 * automatique est active (comportement d'origine). La publication manuelle depuis la fiche reste possible dans les deux cas.
 */
export interface FacebookSettings {
  autopost: boolean;
  updatedAt?: number;
  updatedBy?: string;
}
const SETTINGS = () => adminDb.collection("meta").doc("facebook");

export async function getFacebookSettings(): Promise<FacebookSettings> {
  const d = (await SETTINGS().get()).data() as Partial<FacebookSettings> | undefined;
  return { autopost: d?.autopost !== false, updatedAt: d?.updatedAt, updatedBy: d?.updatedBy };
}

export async function setFacebookAutopost(autopost: boolean, by?: string): Promise<FacebookSettings> {
  const next: FacebookSettings = { autopost, updatedAt: Date.now(), ...(by ? { updatedBy: by } : {}) };
  await SETTINGS().set({ autopost, updatedAt: next.updatedAt, updatedBy: by ?? null }, { merge: true });
  return next;
}

/** Un karaoké est « publié » quand il a son audio ET ses paroles synchronisées. */
export const isPublished = (s: Pick<SongDoc, "audio" | "lyrics">) => Boolean(s.audio && s.lyrics);

const TEXTS = [
  (t: string, a: string) => `🎤 Nouveau karaoké sur Mkaraks !\n\n« ${t} »${a} est prêt à être chanté, avec les paroles qui défilent au bon rythme.\n\nÀ toi le micro 👇`,
  (t: string, a: string) => `🎶 Ça y est : « ${t} »${a} arrive en karaoké.\n\nSeul, en famille ou entre amis, lance-le et chante à pleine voix.\n\nC’est par ici 👇`,
  (t: string, a: string) => `✨ Tu la connais par cœur ? Prouve-le !\n\n« ${t} »${a} vient de sortir en karaoké sur Mkaraks.\n\nChante-la maintenant 👇`,
  (t: string, a: string) => `🔥 Nouveauté de la semaine : « ${t} »${a}.\n\nInstrumental, paroles synchronisées, et même hors connexion une fois téléchargée.\n\nOn chante ? 👇`,
  (t: string, a: string) => `🎉 Un karaoké de plus au répertoire : « ${t} »${a}.\n\nMonte le son, les paroles s’occupent du reste.\n\nÀ chanter ici 👇`,
];

const tag = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "");

/** Texte du post : la formule tourne d'une chanson à l'autre. */
export function facebookMessage(song: Pick<SongDoc, "id" | "title" | "slug" | "artist">): string {
  const artist = song.artist?.name ? ` de ${song.artist.name}` : "";
  const url = `${SITE}/artist/${song.artist?.slug ?? "inconnu"}/${song.slug}`;
  const tags = ["#Mkaraks", "#Karaoke", "#KaraokeMalagasy", "#MozikaGasy", song.artist?.name ? `#${tag(song.artist.name)}` : ""].filter((x) => x.length > 1);
  return `${TEXTS[song.id % TEXTS.length](song.title, artist)}\n${url}\n\n${tags.join(" ")}`;
}

/** Publie le visuel + le texte sur la page, et note le résultat sur la fiche de la chanson. */
export async function postSongToFacebook(song: SongDoc): Promise<FacebookStatus> {
  let status: FacebookStatus;
  try {
    if (!facebookConfigured()) throw new Error("Facebook n’est pas configuré (FACEBOOK_PAGE_TOKEN).");
    const body = new URLSearchParams({
      url: `${SITE}${visualPath(song.id)}`,
      caption: facebookMessage(song),
      access_token: process.env.FACEBOOK_PAGE_TOKEN!,
    });
    const r = await fetch(`${GRAPH}/${process.env.FACEBOOK_PAGE_ID || "me"}/photos`, { method: "POST", body, signal: AbortSignal.timeout(25_000) });
    const j = (await r.json().catch(() => ({}))) as { id?: string; post_id?: string; error?: { message?: string } };
    if (!r.ok || j.error) throw new Error(j.error?.message || `Facebook a répondu ${r.status}.`);
    const postId = j.post_id ?? j.id ?? "";
    status = { postId, url: postId ? `https://www.facebook.com/${postId}` : undefined, at: Date.now() };
    if (!status.url) delete status.url;
  } catch (e) {
    status = { at: Date.now(), error: (e instanceof Error ? e.message : "Publication impossible.").slice(0, 300) };
    console.error("[facebook] publication impossible :", status.error);
  }
  await adminDb.collection(SONGS).doc(String(song.id)).update({ "social.facebook": status }).catch((e) => console.error("[facebook] statut non enregistré :", e));
  return status;
}

/** À appeler après chaque enregistrement : publie une seule fois, quand le karaoké devient complet. */
export async function autoPostIfPublished(before: SongWithSocial | null, after: SongWithSocial): Promise<FacebookStatus | null> {
  if (!facebookConfigured() || !isPublished(after)) return null;
  if (before && isPublished(before)) return null; // déjà sorti : on ne republie pas à chaque modification
  if (after.social?.facebook?.postId) return null;
  // Interrupteur du back-office. Si on ne peut pas lire le réglage, on ne publie pas : mieux vaut un post manqué
  // (publiable à la main depuis la fiche) qu'un post parti alors que l'administrateur l'avait coupé.
  const settings = await getFacebookSettings().catch((e) => {
    console.error("[facebook] réglage illisible, pas de publication automatique :", e);
    return null;
  });
  if (!settings?.autopost) return null;
  return postSongToFacebook(after);
}
