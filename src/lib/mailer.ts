import "server-only";

/**
 * Envoi d'e-mails transactionnels (formulaire de contact).
 *  1. Resend si RESEND_API_KEY est défini (expéditeur : MAIL_FROM, domaine vérifié chez Resend) ;
 *  2. sinon SMTP Gmail si GMAIL_USER + GMAIL_APP_PASSWORD (mot de passe d'application Google).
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

export async function sendMail(mail: Mail): Promise<"resend" | "gmail"> {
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

  throw new Error("Aucun service d'e-mail configuré (RESEND_API_KEY ou GMAIL_USER + GMAIL_APP_PASSWORD).");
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
