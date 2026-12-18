import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin";
import { adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;
  const snap = await adminDb.collection("contactMessages").orderBy("createdAt", "desc").limit(200).get();
  return NextResponse.json({ messages: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
}

export async function PATCH(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const { id, read } = (await req.json().catch(() => ({}))) as { id?: string; read?: boolean };
  if (!id) return NextResponse.json({ error: "id requis" }, { status: 400 });
  await adminDb.collection("contactMessages").doc(id).update({ read: read !== false });
  return NextResponse.json({ ok: true });
}
