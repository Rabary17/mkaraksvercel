import "server-only";
import { adminDb } from "@/lib/firebase-admin";

/**
 * Connexion du compte Gmail expéditeur (mkaraks.com@gmail.com) depuis /admin :
 * on obtient une fois l'autorisation « gmail.send », et le jeton de
 * rafraîchissement est rangé dans Firestore (meta/gmail), jamais dans le code ni
 * dans le navigateur. Seuls GMAIL_CLIENT_ID et GMAIL_CLIENT_SECRET sont dans Vercel.
 */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const DOC = () => adminDb.collection("meta").doc("gmail");

export interface GmailLink {
  email: string;
  refreshToken: string;
  connectedAt: number;
}

export function gmailClientConfigured() {
  return Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET);
}

export function callbackUrl(origin: string) {
  return `${origin}/api/admin/gmail/callback`;
}

let cache: { at: number; value: GmailLink | null } | null = null;

export async function getGmailLink(): Promise<GmailLink | null> {
  if (process.env.GMAIL_REFRESH_TOKEN) {
    return { email: process.env.GMAIL_SENDER || "mkaraks.com@gmail.com", refreshToken: process.env.GMAIL_REFRESH_TOKEN, connectedAt: 0 };
  }
  if (cache && Date.now() - cache.at < 600_000) return cache.value;
  const snap = await DOC().get();
  const value = snap.exists ? (snap.data() as GmailLink) : null;
  cache = { at: Date.now(), value };
  return value;
}

export async function saveGmailLink(link: GmailLink) {
  await DOC().set(link);
  cache = { at: Date.now(), value: link };
}
