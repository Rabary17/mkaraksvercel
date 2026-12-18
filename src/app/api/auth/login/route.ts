import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { FirebaseError } from "firebase-admin";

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

    const userRef = adminDb.collection("users").doc(uid);
    const userDoc = await userRef.get();
    let user = userDoc.data();

    // Première connexion (inscription email/mdp ou Google) : le document
    // Firestore n'existe pas encore, on le crée à partir du token décodé.
    // Fiche utilisateur tenue à jour à chaque connexion : c'est elle que liste /admin/utilisateurs.
    const provider = (decodedToken.firebase?.sign_in_provider as string | undefined) ?? "password";
    const now = Date.now();
    if (!user) {
      user = {
        id: uid,
        email: decodedToken.email || "",
        name: decodedToken.name || "",
        photo: decodedToken.picture || null,
        providers: [provider],
        createdAt: now,
        lastLoginAt: now,
      };
      await userRef.set(user);
    } else {
      const providers = Array.from(new Set([...((user.providers as string[] | undefined) ?? []), provider]));
      const patch: Record<string, unknown> = { lastLoginAt: now, providers };
      if (!user.name && decodedToken.name) patch.name = decodedToken.name;
      if (!user.email && decodedToken.email) patch.email = decodedToken.email;
      if (decodedToken.picture) patch.photo = decodedToken.picture;
      await userRef.set(patch, { merge: true });
      user = { ...user, ...patch };
    }

    const sessionCookie = await adminAuth.createSessionCookie(body.idToken, {
      expiresIn: 60 * 60 * 24 * 7 * 1000,
    });

    const response = NextResponse.json({ user });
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
