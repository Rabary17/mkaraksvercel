import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { getUid } from "@/lib/firebase-session";
import { CONTACT_TO, escapeHtml, sendMail } from "@/lib/mailer";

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
  // Formulaire envoyé en moins de 3 s après l'affichage : robot.
  if (typeof body.startedAt === "number" && Date.now() - body.startedAt < 3000) return NextResponse.json({ ok: true });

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

  try {
    const via = await sendMail({
      to: CONTACT_TO,
      replyTo: email,
      subject: `[Mkaraks] ${subject}`,
      text: `De : ${name} <${email}>${uid ? ` (compte ${uid})` : ""}\n\n${message}\n\n— Formulaire de contact mkaraks.com`,
      html: `<p><strong>De :</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;${uid ? ` · compte <code>${uid}</code>` : ""}</p>
<p style="white-space:pre-wrap">${escapeHtml(message)}</p>
<hr><p style="color:#888;font-size:12px">Formulaire de contact mkaraks.com — répondre à cet e-mail écrit directement à l'expéditeur.</p>`,
    });
    await ref.update({ mailStatus: `sent:${via}` });
  } catch (e) {
    // Le message est enregistré : il reste lisible dans /admin/messages.
    console.error("[contact] envoi impossible :", e);
    await ref.update({ mailStatus: `error:${e instanceof Error ? e.message.slice(0, 200) : "inconnue"}` });
  }

  return NextResponse.json({ ok: true });
}
