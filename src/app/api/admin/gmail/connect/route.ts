import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { GMAIL_SCOPE, callbackUrl, gmailClientConfigured } from "@/lib/gmail-oauth";

export const runtime = "nodejs";

/** Redirige vers Google pour autoriser l'envoi d'e-mails depuis mkaraks.com@gmail.com. */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  if (!gmailClientConfigured()) {
    return NextResponse.json({ error: "GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET manquants dans Vercel." }, { status: 400 });
  }
  const origin = new URL(req.url).origin;
  const state = randomBytes(16).toString("hex");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.GMAIL_CLIENT_ID!,
    redirect_uri: callbackUrl(origin),
    response_type: "code",
    scope: `openid email ${GMAIL_SCOPE}`,
    access_type: "offline",
    prompt: "consent", // garantit un jeton de rafraîchissement
    login_hint: process.env.GMAIL_SENDER || "mkaraks.com@gmail.com",
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/admin/gmail" });
  return res;
}
