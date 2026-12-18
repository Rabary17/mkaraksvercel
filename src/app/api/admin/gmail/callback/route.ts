import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { GMAIL_SCOPE, callbackUrl, saveGmailLink } from "@/lib/gmail-oauth";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;
  const url = new URL(req.url);
  const back = (status: string) => NextResponse.redirect(new URL(`/admin/messages?gmail=${status}`, url.origin));
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return back("refuse");
  if (!code || !state || state !== req.cookies.get("gmail_oauth_state")?.value) return back("etat");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GMAIL_CLIENT_ID!,
      client_secret: process.env.GMAIL_CLIENT_SECRET!,
      redirect_uri: callbackUrl(url.origin),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  const data = (await res.json()) as { refresh_token?: string; id_token?: string; scope?: string };
  if (!res.ok || !data.refresh_token || !data.scope?.includes(GMAIL_SCOPE)) return back("echec");

  // Adresse du compte autorisé, lue dans l'id_token (signé par Google, reçu en direct de Google).
  let email = "";
  try {
    email = (JSON.parse(Buffer.from((data.id_token ?? "").split(".")[1], "base64url").toString()) as { email?: string }).email ?? "";
  } catch {}
  await saveGmailLink({ email, refreshToken: data.refresh_token, connectedAt: Date.now() });
  const out = back("ok");
  out.cookies.delete("gmail_oauth_state");
  return out;
}
