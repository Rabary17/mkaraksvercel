import "server-only";
import { getGmailLink } from "@/lib/gmail-oauth";

/**
 * Envoi d'e-mails (formulaire de contact), par ordre de priorité :
 *  1. API Gmail, au nom de mkaraks.com@gmail.com : GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET
 *     dans Vercel, compte connecté une fois depuis /admin/messages (jeton dans Firestore) ;
 *  2. Resend si RESEND_API_KEY ;
 *  3. SMTP Gmail si GMAIL_USER + GMAIL_APP_PASSWORD.
 * Sans configuration, l'appel échoue : le message reste néanmoins enregistré
 * dans Firestore et visible dans /admin/messages.
 */
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export const CONTACT_TO = process.env.CONTACT_TO || "andrianina.rabarivelo@gmail.com";

/* ------------------------------- API Gmail ------------------------------- */

let gmailToken: { value: string; exp: number } | null = null;

async function gmailAccessToken(refreshToken: string): Promise<string> {
  if (gmailToken && Date.now() < gmailToken.exp - 60_000) return gmailToken.value;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID!,
      client_secret: process.env.GMAIL_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(`Gmail OAuth : ${data.error ?? res.status} ${data.error_description ?? ""}`.trim());
  gmailToken = { value: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return gmailToken.value;
}

/** En-tête encodé (RFC 2047) : accents et emojis dans le sujet ou le nom. */
const encodeHeader = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`);
const b64Lines = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");

function mimeMessage(mail: Mail, from: string): string {
  const boundary = `mk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const headers = [
    `From: ${encodeHeader("Mkaraks")} <${from}>`,
    `To: ${mail.to}`,
    mail.replyTo ? `Reply-To: ${mail.replyTo}` : "",
    `Subject: ${encodeHeader(mail.subject)}`,
    "MIME-Version: 1.0",
  ].filter(Boolean);
  if (!mail.html) {
    return [...headers, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64Lines(mail.text)].join("\r\n");
  }
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64Lines(mail.text),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64Lines(mail.html),
    `--${boundary}--`,
  ].join("\r\n");
}

async function sendWithGmailApi(mail: Mail, link: { email: string; refreshToken: string }): Promise<void> {
  const from = link.email || process.env.GMAIL_SENDER || "mkaraks.com@gmail.com";
  const raw = Buffer.from(mimeMessage(mail, from), "utf8").toString("base64url");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${await gmailAccessToken(link.refreshToken)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Gmail API ${res.status} : ${(await res.text()).slice(0, 300)}`);
}

export async function sendMail(mail: Mail): Promise<"gmail-api" | "resend" | "gmail"> {
  if (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET) {
    const link = await getGmailLink().catch(() => null);
    if (link) {
      await sendWithGmailApi(mail, link);
      return "gmail-api";
    }
  }
  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || "Mkaraks <contact@mkaraks.com>",
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        reply_to: mail.replyTo,
      }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Resend ${res.status} : ${(await res.text()).slice(0, 300)}`);
    return "resend";
  }

  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    const nodemailer = await import("nodemailer");
    const transport = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "") },
    });
    await transport.sendMail({
      from: `Mkaraks <${process.env.GMAIL_USER}>`,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      replyTo: mail.replyTo,
    });
    return "gmail";
  }

  throw new Error("Aucun service d'e-mail configuré (GMAIL_REFRESH_TOKEN, RESEND_API_KEY ou GMAIL_APP_PASSWORD).");
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Gabarit HTML des e-mails Mkaraks (compatible clients mail : tableaux, styles en ligne).
 * Couleurs du site : crème #FFF8EF, encre #1D1033, rose #FF2E7E, jaune #FFD23F.
 */
export function brandedEmail({ title, body, cta, footer }: { title: string; body: string; cta?: { label: string; url: string }; footer?: string }) {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://mkaraks.com";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#FFF8EF;font-family:Arial,Helvetica,sans-serif;color:#1D1033">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8EF;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 16px"><a href="${site}" style="text-decoration:none;color:#1D1033;font-weight:900;font-size:22px">
<span style="display:inline-block;background:#1D1033;color:#FFD23F;border-radius:10px;padding:6px 10px;margin-right:8px">🎤</span>Mkaraks</a></td></tr>
<tr><td style="background:#ffffff;border-radius:24px;padding:32px 28px">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">${escapeHtml(title)}</h1>
<div style="font-size:16px;line-height:1.6">${body}</div>
${cta ? `<p style="margin:28px 0 4px"><a href="${cta.url}" style="display:inline-block;background:#FF2E7E;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:14px 26px;box-shadow:0 4px 0 #C8155C">${escapeHtml(cta.label)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:16px 8px;font-size:12px;color:#7a6f86;line-height:1.5">${footer ?? `Karaoké 100% malagasy · <a href="${site}" style="color:#7a6f86">mkaraks.com</a>`}</td></tr>
</table></td></tr></table></body></html>`;
}
