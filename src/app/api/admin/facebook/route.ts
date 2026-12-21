import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/admin";
import { facebookConfigured, getFacebookSettings, setFacebookAutopost } from "@/lib/facebook";

export const runtime = "nodejs";

/** État de la publication automatique sur Facebook. */
export async function GET() {
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Accès réservé." }, { status: 403 });
  try {
    return NextResponse.json({ configured: facebookConfigured(), ...(await getFacebookSettings()) });
  } catch (e) {
    console.error("[facebook] réglage illisible :", e);
    return NextResponse.json({ error: "Réglage illisible pour le moment." }, { status: 500 });
  }
}

/** PUT { autopost: boolean } : active ou coupe la publication automatique. La publication manuelle reste disponible. */
export async function PUT(req: Request) {
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Accès réservé." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { autopost?: unknown };
  if (typeof b.autopost !== "boolean") return NextResponse.json({ error: "Valeur manquante." }, { status: 400 });
  try {
    return NextResponse.json({ configured: facebookConfigured(), ...(await setFacebookAutopost(b.autopost, admin.email)) });
  } catch (e) {
    console.error("[facebook] réglage non enregistré :", e);
    return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
}
