import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase-admin";
import { getUid } from "@/lib/firebase-session";

/**
 * Accès au backoffice : e-mails listés dans ADMIN_EMAILS (séparés par des virgules).
 * L'e-mail doit être VÉRIFIÉ (toujours le cas avec Google/Facebook) : sans ça,
 * n'importe qui pourrait s'inscrire par mot de passe avec l'adresse d'un admin.
 */
const DEFAULT_ADMINS = "andrianina.rabarivelo@gmail.com,andrianina@publithings.com";

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || DEFAULT_ADMINS)
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export interface AdminUser {
  uid: string;
  email: string;
  name: string;
}

export async function getAdmin(): Promise<AdminUser | null> {
  const cookie = (await cookies()).get("__session")?.value;
  if (!cookie) return null;
  try {
    const decoded = await adminAuth.verifySessionCookie(cookie, true);
    const user = await adminAuth.getUser(decoded.uid);
    const email = user.email?.toLowerCase();
    if (!email || !user.emailVerified || !adminEmails().includes(email)) return null;
    return { uid: user.uid, email, name: user.displayName ?? email };
  } catch {
    return null;
  }
}

/**
 * Pour les pages /admin : renvoie vers la connexion si besoin.
 * Si une session valide existe mais que le compte n'est pas administrateur, on le dit
 * (acces=refuse) : sans ça, la page de connexion renvoyait aussitôt vers /admin, qui
 * renvoyait vers la connexion, et la page se rafraîchissait sans fin.
 */
export async function requireAdminPage(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (admin) return admin;
  const refuse = (await getUid()) !== null;
  redirect(refuse ? "/connexion?suite=/admin&acces=refuse" : "/connexion?suite=/admin");
}

/** Pour les routes /api/admin : null si autorisé, sinon la réponse 403 à renvoyer. */
export async function adminGuard(): Promise<NextResponse | null> {
  return (await getAdmin()) ? null : NextResponse.json({ error: "forbidden" }, { status: 403 });
}
