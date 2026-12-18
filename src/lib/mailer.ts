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
