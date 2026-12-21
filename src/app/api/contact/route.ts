import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { getUid } from "@/lib/firebase-session";
import { CONTACT_TO, brandedEmail, escapeHtml, sendMail } from "@/lib/mailer";

export const runtime = "nodejs";

/** Anti-abus simple : 5 messages / 10 min par adresse IP (par instance). */
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 600_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 5;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });

  // Champ piège invisible : rempli = robot. On répond « ok » sans rien faire.
  if (typeof body.website === "string" && body.website.trim()) return NextResponse.json({ ok: true });
  // Formulaire envoyé en moins de 3 s après l'affichage : robot. La durée est mesurée par le navigateur :
  // comparer son horloge à celle du serveur écartait à tort les visiteurs dont le PC avance.
  if (typeof body.elapsedMs === "number" && body.elapsedMs >= 0 && body.elapsedMs < 3000) return NextResponse.json({ ok: true });

  const name = String(body.name ?? "").trim().slice(0, 100);
  const email = String(body.email ?? "").trim().slice(0, 200);
  const subject = String(body.subject ?? "").trim().slice(0, 150) || "Message depuis mkaraks.com";
  const message = String(body.message ?? "").trim().slice(0, 5000);

  if (!name || !EMAIL.test(email) || message.length < 10) {
    return NextResponse.json({ error: "Nom, e-mail valide et message (10 caractères min.) requis." }, { status: 400 });
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnue";
  if (limited(ip)) return NextResponse.json({ error: "Trop de messages, réessaie dans quelques minutes." }, { status: 429 });

  const uid = await getUid().catch(() => null);
  const ref = await adminDb.collection("contactMessages").add({
    name,
    email,
    subject,
    message,
    uid,
    ip,
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    createdAt: Date.now(),
    read: false,
    mailStatus: "pending",
  });

  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://mkaraks.com";
  try {
    const via = await sendMail({
      to: CONTACT_TO,
      replyTo: email,
      subject: `[Mkaraks] ${subject}`,
      text: `De : ${name} <${email}>${uid ? ` (compte ${uid})` : ""}\n\n${message}\n\n— Formulaire de contact mkaraks.com`,
      html: brandedEmail({
        title: subject,
        body: `<p style="margin:0 0 12px"><strong>${escapeHtml(name)}</strong> &lt;${escapeHtml(email)}&gt;${uid ? ` · compte <code>${uid}</code>` : ""}</p>
<p style="margin:0;white-space:pre-wrap;background:#FFF8EF;border-radius:16px;padding:16px">${escapeHtml(message)}</p>`,
        cta: { label: "Voir dans le backoffice", url: `${site}/admin/messages` },
        footer: "Répondre à cet e-mail écrit directement à l'expéditeur.",
      }),
    });
    await ref.update({ mailStatus: `sent:${via}` });
  } catch (e) {
    // Le message est enregistré : il reste lisible dans /admin/messages.
    console.error("[contact] envoi impossible :", e);
    await ref.update({ mailStatus: `error:${e instanceof Error ? e.message.slice(0, 200) : "inconnue"}` });
  }

  // Accusé de réception à l'expéditeur (sans bloquer la réponse si l'envoi échoue).
  await sendMail({
    to: email,
    subject: "On a bien reçu ton message · Mkaraks",
    text: `Misaotra ${name} !\n\nOn a bien reçu ton message (« ${subject} ») et on te répond vite, en général sous 48 h.\n\nL'équipe Mkaraks\n${site}`,
    html: brandedEmail({
      title: `Misaotra ${name} !`,
      body: `<p style="margin:0 0 12px">On a bien reçu ton message « ${escapeHtml(subject)} » et on te répond vite, en général sous 48 h.</p>
<p style="margin:0">En attendant, il y a des chansons qui t'attendent 🎶</p>`,
      cta: { label: "Chanter maintenant", url: site },
    }),
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
