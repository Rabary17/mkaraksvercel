import { NextResponse } from "next/server";
import type { UserRecord } from "firebase-admin/auth";
import { adminGuard } from "@/lib/admin";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const maxDuration = 30;

export interface AdminUserRow {
  uid: string;
  email: string;
  name: string;
  providers: string[];
  verified: boolean;
  disabled: boolean;
  createdAt: number;
  lastSignInAt: number | null;
  lastActiveAt: number | null;
}

/** Tous les comptes Firebase Auth (par lots de 1000), plafonnés à 20 000. */
async function allAuthUsers(): Promise<UserRecord[]> {
  const out: UserRecord[] = [];
  let token: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, token);
    out.push(...page.users);
    token = page.pageToken;
  } while (token && out.length < 20_000);
  return out;
}

const PROVIDER_LABEL: Record<string, string> = { "google.com": "Google", "facebook.com": "Facebook", password: "E-mail" };

/**
 * GET ?q=texte&page=1&format=csv
 * Recherche sur e-mail, nom et uid ; tri par inscription la plus récente.
 */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const per = 50;

  const users = await allAuthUsers();
  let rows: AdminUserRow[] = users.map((u) => ({
    uid: u.uid,
    email: u.email ?? "",
    name: u.displayName ?? "",
    providers: u.providerData.map((p) => PROVIDER_LABEL[p.providerId] ?? p.providerId),
    verified: u.emailVerified,
    disabled: u.disabled,
    createdAt: Date.parse(u.metadata.creationTime),
    lastSignInAt: u.metadata.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : null,
    lastActiveAt: u.metadata.lastRefreshTime ? Date.parse(u.metadata.lastRefreshTime) : null,
  }));
  if (q) rows = rows.filter((r) => r.email.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.uid.toLowerCase() === q);
  rows.sort((a, b) => b.createdAt - a.createdAt);

  const now = Date.now();
  const stats = {
    total: users.length,
    last7d: users.filter((u) => now - Date.parse(u.metadata.creationTime) < 7 * 86_400_000).length,
    active30d: users.filter((u) => u.metadata.lastRefreshTime && now - Date.parse(u.metadata.lastRefreshTime) < 30 * 86_400_000).length,
  };

  if (url.searchParams.get("format") === "csv") {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const iso = (t: number | null) => (t ? new Date(t).toISOString() : "");
    const csv = [
      "uid,email,nom,methodes,verifie,inscrit_le,derniere_connexion,derniere_activite",
      ...rows.map((r) => [r.uid, r.email, r.name, r.providers.join("+"), r.verified, iso(r.createdAt), iso(r.lastSignInAt), iso(r.lastActiveAt)].map(esc).join(",")),
    ].join("\n");
    return new Response("\uFEFF" + csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="mkaraks-utilisateurs.csv"` },
    });
  }

  const slice = rows.slice((page - 1) * per, page * per);
  // Favoris et playlists des comptes affichés (2 agrégations par compte, 50 comptes max).
  const counts = await Promise.all(
    slice.map(async (r) => {
      const ref = adminDb.collection("users").doc(r.uid);
      const [f, p] = await Promise.all([ref.collection("favorites").count().get(), ref.collection("playlists").count().get()]);
      return { favorites: f.data().count, playlists: p.data().count };
    }),
  );

  return NextResponse.json({
    stats,
    total: rows.length,
    page,
    pages: Math.max(1, Math.ceil(rows.length / per)),
    users: slice.map((r, i) => ({ ...r, ...counts[i] })),
  });
}

/** PATCH { uid, disabled } : suspendre / réactiver un compte. */
export async function PATCH(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { uid, disabled } = (await req.json().catch(() => ({}))) as { uid?: string; disabled?: boolean };
  if (!uid || typeof disabled !== "boolean") return NextResponse.json({ error: "Paramètres manquants." }, { status: 400 });
  await adminAuth.updateUser(uid, { disabled });
  if (disabled) await adminAuth.revokeRefreshTokens(uid);
  return NextResponse.json({ ok: true });
}
