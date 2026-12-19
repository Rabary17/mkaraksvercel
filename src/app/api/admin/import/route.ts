import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { adminGuard } from "@/lib/admin";
import { importArtistsPage, importSongsPage } from "@/lib/wp-import";
import { rebuildCatalogueIndex } from "@/lib/catalogue";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST { what: "songs" | "artists" | "done", page } — une page de 100 éléments par appel. */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { what, page } = (await req.json().catch(() => ({}))) as { what?: string; page?: number };
  try {
    if (what === "done") {
      // Une seule relecture complète de Firestore, pour (re)créer l'index du bucket.
      await rebuildCatalogueIndex();
      ["catalogue", "songs", "artists", "weekly"].forEach((t) => revalidateTag(t));
      revalidatePath("/sitemap.xml");
      return NextResponse.json({ ok: true });
    }
    const p = Math.max(1, Number(page) || 1);
    const r = what === "artists" ? await importArtistsPage(p) : await importSongsPage(p);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import impossible." }, { status: 500 });
  }
}
