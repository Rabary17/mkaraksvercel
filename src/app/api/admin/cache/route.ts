import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { invalidateFullCatalogue } from "@/lib/catalogue";

/**
 * « Vider le cache » : à utiliser après une modification faite hors du back-office
 * (console Firebase, script). Tout sera relu dans Firestore à la prochaine visite de chaque page.
 */
export async function POST() {
  const denied = await adminGuard();
  if (denied) return denied;
  ["catalogue", "songs", "artists", "weekly", "contest"].forEach((t) => revalidateTag(t));
  invalidateFullCatalogue();
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
