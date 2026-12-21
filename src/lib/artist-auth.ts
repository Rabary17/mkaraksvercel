import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase-admin";
import { CONTACT_TO, brandedEmail, escapeHtml, sendMail } from "@/lib/mailer";
import { requestSubject, requestText, titlesBlock } from "@/lib/artist-auth-text";

/**
 * Autorisations des artistes : collection `artistAuth/{slug}`, une fiche par artiste.
 * Suivi seulement : une réponse ne retire ni n'ajoute aucune chanson toute seule.
 */
export type AuthStatus = "none" | "pending" | "granted" | "refused";

export interface AuthEvent {
  at: number;
  type: "email" | "lien" | "granted" | "refused" | "note";
  text?: string;
}

export interface ArtistAuthDoc {
  slug: string;
  name: string;
  email: string | null;
  status: AuthStatus;
  token: string; // ne quitte jamais le serveur, sauf dans le lien envoyé à l'artiste et affiché à l'admin
  songs: { id: number; title: string }[];
  requestedAt: number | null;
  lastSentAt: number | null;
  sentCount: number;
  respondedAt: number | null;
  respondent: string | null;
  note: string | null;
  history: AuthEvent[];
  updatedAt: number;
}

const COL = "artistAuth";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://mkaraks.com";
export const authLink = (slug: string, token: string) => `${site()}/autorisation/${slug}/${token}`;

export async function getAuth(slug: string): Promise<ArtistAuthDoc | null> {
  const s = await adminDb.collection(COL).doc(slug).get();
  return s.exists ? (s.data() as ArtistAuthDoc) : null;
}

export async function listAuths(): Promise<Omit<ArtistAuthDoc, "token">[]> {
  const snap = await adminDb.collection(COL).orderBy("updatedAt", "desc").limit(500).get();
  return snap.docs.map((d) => {
    const { token: _t, ...rest } = d.data() as ArtistAuthDoc; // eslint-disable-line @typescript-eslint/no-unused-vars
    return rest;
  });
}

/** Titres de l'artiste au catalogue (jouables ou non). */
export async function artistSongs(slug: string): Promise<{ id: number; title: string; jouable: boolean }[]> {
  const snap = await adminDb.collection("songs").where("artistSlug", "==", slug).get();
  return snap.docs
    .map((d) => ({ id: Number(d.get("id")), title: String(d.get("title") ?? ""), jouable: Boolean(d.get("jouable")) }))
    .sort((a, b) => a.title.localeCompare(b.title, "fr"));
}

async function artistName(slug: string): Promise<string | null> {
  const a = await adminDb.collection("artists").doc(slug).get();
  return a.exists ? String(a.get("name")) : null;
}

const blank = (slug: string, name: string): ArtistAuthDoc => ({
  slug,
  name,
  email: null,
  status: "none",
  token: "",
  songs: [],
  requestedAt: null,
  lastSentAt: null,
  sentCount: 0,
  respondedAt: null,
  respondent: null,
  note: null,
  history: [],
  updatedAt: Date.now(),
});

export async function saveEmail(slug: string, email: string | null): Promise<ArtistAuthDoc> {
  const clean = email?.trim().toLowerCase() || null;
  if (clean && !EMAIL.test(clean)) throw new Error("Adresse e-mail invalide.");
  const name = await artistName(slug);
  if (!name) throw new Error("Artiste introuvable.");
  const doc = (await getAuth(slug)) ?? blank(slug, name);
  doc.email = clean;
  doc.updatedAt = Date.now();
  await adminDb.collection(COL).doc(slug).set(doc);
  return doc;
}

/**
 * Crée (ou renouvelle) la demande : titres concernés + lien personnel. `channel: "email"` envoie le message
 * AVANT d'enregistrer quoi que ce soit : si l'envoi échoue, rien n'est marqué comme demandé.
 */
export async function createRequest(input: { slug: string; songIds: number[]; channel: "email" | "lien"; message?: string }): Promise<{ doc: ArtistAuthDoc; link: string }> {
  const name = await artistName(input.slug);
  if (!name) throw new Error("Artiste introuvable.");
  const all = await artistSongs(input.slug);
  const chosen = all.filter((s) => input.songIds.includes(s.id));
  if (!chosen.length) throw new Error("Choisis au moins un titre.");
  const doc = (await getAuth(input.slug)) ?? blank(input.slug, name);
  doc.name = name;
  if (!doc.token) doc.token = randomBytes(24).toString("base64url");
  const link = authLink(input.slug, doc.token);
  const titles = chosen.map((s) => s.title);

  if (input.channel === "email") {
    if (!doc.email) throw new Error("Renseigne d'abord l'adresse e-mail de l'artiste.");
    const text = requestText({ artistName: name, titles, link, message: input.message });
    const msg = input.message?.trim();
    await sendMail({
      to: doc.email,
      replyTo: CONTACT_TO,
      subject: requestSubject(name),
      text,
      html: brandedEmail({
        title: `Autorisation pour ${name}`,
        body: [
          `<p>Bonjour ${escapeHtml(name)},</p>`,
          msg ? `<p>${escapeHtml(msg).replace(/\n/g, "<br>")}</p>` : "",
          `<p>Nous gérons <strong>Mkaraks</strong> (mkaraks.com), un site de karaoké en ligne consacré à la musique malagasy : on y chante sur une version instrumentale, avec les paroles qui défilent en rythme.</p>`,
          `<p>Nous souhaitons ajouter ${titles.length > 1 ? "les chansons suivantes" : "la chanson suivante"} à la liste des morceaux jouables, et nous vous demandons <strong>votre autorisation</strong> :</p>`,
          `<div style="background:#FFF8EF;border-radius:14px;padding:12px 16px">${escapeHtml(titlesBlock(titles)).replace(/\n/g, "<br>")}</div>`,
          `<p>Vous pouvez répondre en un clic, et changer votre réponse à tout moment avec le même lien.</p>`,
          `<p style="font-size:13px;color:#7a6f86">Si vous n'êtes ni l'artiste ni son représentant, ignorez ce message ou répondez-nous pour nous indiquer la bonne personne.</p>`,
        ].join(""),
        cta: { label: "Répondre à la demande", url: link },
      }),
    });
  }

  const now = Date.now();
  doc.songs = chosen.map((s) => ({ id: s.id, title: s.title }));
  doc.status = "pending";
  doc.requestedAt = now;
  doc.lastSentAt = now;
  doc.sentCount += 1;
  doc.respondedAt = null;
  doc.respondent = null;
  doc.note = null;
  doc.history = [...doc.history, { at: now, type: input.channel, text: `${chosen.length} titre(s)` }].slice(-50);
  doc.updatedAt = now;
  await adminDb.collection(COL).doc(input.slug).set(doc);
  return { doc, link };
}

/** Vérifie le lien reçu par l'artiste (comparaison à temps constant). */
export async function findByToken(slug: string, token: string): Promise<ArtistAuthDoc | null> {
  if (!/^[a-z0-9-]{1,120}$/.test(slug) || !/^[A-Za-z0-9_-]{20,60}$/.test(token)) return null;
  const doc = await getAuth(slug);
  if (!doc?.token) return null;
  const a = Buffer.from(doc.token);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b) ? doc : null;
}

export async function respond(input: { slug: string; token: string; decision: "granted" | "refused"; name: string; note?: string; certify: boolean }): Promise<ArtistAuthDoc> {
  const doc = await findByToken(input.slug, input.token);
  if (!doc) throw new Error("Lien invalide.");
  const name = input.name.trim().slice(0, 120);
  if (name.length < 2) throw new Error("Indiquez votre nom.");
  if (input.decision === "granted" && !input.certify) throw new Error("Cochez la case qui confirme que vous pouvez donner cette autorisation.");
  const now = Date.now();
  const note = input.note?.trim().slice(0, 1000) || null;
  doc.status = input.decision;
  doc.respondedAt = now;
  doc.respondent = name;
  doc.note = note;
  doc.history = [...doc.history, { at: now, type: input.decision, text: name }].slice(-50);
  doc.updatedAt = now;
  await adminDb.collection(COL).doc(doc.slug).set(doc);
  // Prévient l'équipe (au mieux : une panne d'e-mail ne doit pas perdre la réponse, déjà enregistrée).
  try {
    const verdict = input.decision === "granted" ? "AUTORISE" : "REFUSE";
    await sendMail({
      to: CONTACT_TO,
      subject: `${doc.name} : ${verdict} (${doc.songs.length} titre(s))`,
      text: `${name} répond pour ${doc.name} : ${verdict}.\n\nTitres : ${doc.songs.map((s) => s.title).join(", ")}\n${note ? `Commentaire : ${note}\n` : ""}\n${site()}/admin/autorisations/${doc.slug}`,
    });
  } catch (e) {
    console.error("[autorisation] e-mail d'information non envoyé :", e);
  }
  return doc;
}

export function publicView(doc: ArtistAuthDoc) {
  const { token: _t, ...rest } = doc; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest;
}
