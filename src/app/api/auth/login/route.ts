import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { FirebaseError } from "firebase-admin";
import { adminEmails } from "@/lib/admin";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body?.idToken) {
      return NextResponse.json(
        { error: "ID token requis (utilisez Firebase Auth côté client)." },
        { status: 400 }
      );
    }

    const decodedToken = await adminAuth.verifyIdToken(body.idToken);
    const uid = decodedToken.uid;

    // Fiche utilisateur tenue à jour à chaque connexion (c'est elle que liste /admin/utilisateurs).
    // Une panne ou un quota Firestore ne doit JAMAIS empêcher de se connecter : en cas
    // d'échec, on continue avec les informations du jeton.
    const provider = (decodedToken.firebase?.sign_in_provider as string | undefined) ?? "password";
    const now = Date.now();
    let user: Record<string, unknown> = {
      id: uid,
      email: decodedToken.email || "",
      name: decodedToken.name || "",
      photo: decodedToken.picture || null,
      providers: [provider],
      createdAt: now,
      lastLoginAt: now,
    };
    try {
      const userRef = adminDb.collection("users").doc(uid);
      const existing = (await userRef.get()).data();
      if (!existing) {
        await userRef.set(user);
      } else {
        const providers = Array.from(new Set([...((existing.providers as string[] | undefined) ?? []), provider]));
        const patch: Record<string, unknown> = { lastLoginAt: now, providers };
        if (!existing.name && decodedToken.name) patch.name = decodedToken.name;
        if (!existing.email && decodedToken.email) patch.email = decodedToken.email;
        if (decodedToken.picture) patch.photo = decodedToken.picture;
        user = { ...existing, ...patch };
        await userRef.set(patch, { merge: true });
      }
      revalidateTag(`user:${uid}`);
    } catch (e) {
      console.error("[login] fiche utilisateur non mise à jour :", e);
    }

    const sessionCookie = await adminAuth.createSessionCookie(body.idToken, {
      expiresIn: 60 * 60 * 24 * 7 * 1000,
    });

    // Sert uniquement à choisir la page d'arrivée après connexion (la vraie vérification reste côté serveur, sur /admin).
    const email = (decodedToken.email || "").toLowerCase();
    const admin = !!email && decodedToken.email_verified === true && adminEmails().includes(email);

    const response = NextResponse.json({ user, admin });
    response.cookies.set("__session", sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error: unknown) {
    console.error("Login error:", error);
    const message = error instanceof FirebaseError ? error.message : "Erreur lors de la connexion.";
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
