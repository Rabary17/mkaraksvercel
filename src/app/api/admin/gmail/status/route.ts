import { NextResponse } from "next/server";
import { adminGuard, getAdmin } from "@/lib/admin";
import { getGmailLink, gmailClientConfigured } from "@/lib/gmail-oauth";
import { brandedEmail, sendMail } from "@/lib/mailer";

export const runtime = "nodejs";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;
  const link = await getGmailLink().catch(() => null);
  return NextResponse.json({ clientConfigured: gmailClientConfigured(), connected: Boolean(link), email: link?.email ?? null, connectedAt: link?.connectedAt ?? null });
}

/** POST : envoie un e-mail de test à l'admin connecté. */
export async function POST() {
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    const via = await sendMail({
      to: admin.email,
      subject: "Test d'envoi · Mkaraks",
      text: "Si tu lis ceci, les e-mails de Mkaraks partent bien.",
      html: brandedEmail({ title: "Les e-mails partent bien 🎉", body: "<p style=\"margin:0\">Si tu lis ceci, le formulaire de contact de Mkaraks t'enverra bien ses messages.</p>" }),
    });
    return NextResponse.json({ ok: true, via, to: admin.email });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Échec" }, { status: 500 });
  }
}
