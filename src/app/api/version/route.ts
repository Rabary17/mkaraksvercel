import { NextResponse } from "next/server";
import { CURRENT_VERSION } from "@/lib/version";

// Toujours la version du déploiement en ligne : jamais de cache (le service worker ne met pas /api/ en cache non plus).
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(CURRENT_VERSION, { headers: { "Cache-Control": "no-store" } });
}
