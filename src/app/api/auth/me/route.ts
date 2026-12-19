import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export async function GET(req: NextRequest) {
  const sessionCookie = req.cookies.get("__session")?.value;
  if (!sessionCookie) {
    return NextResponse.json({ user: null });
  }

  try {
    const decodedCookie = await adminAuth.verifySessionCookie(sessionCookie, true);
    const uid = decodedCookie.uid;

    // Session valide = connecté, même si la fiche Firestore est absente ou illisible (quota, panne).
    const fallback = { id: uid, email: decodedCookie.email ?? "", name: (decodedCookie.name as string | undefined) ?? "" };
    // Fiche gardée 1 h : sinon chaque page vue par un membre connecté coûterait une lecture Firestore.
    const user = await unstable_cache(async () => (await adminDb.collection("users").doc(uid).get()).data() ?? null, ["user", uid], {
      revalidate: 3600,
      tags: [`user:${uid}`],
    })()
      .then((d) => d ?? fallback)
      .catch(() => fallback);

    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ user: null });
  }
}
