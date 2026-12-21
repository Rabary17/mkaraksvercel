import "server-only";
import type { UserRecord } from "firebase-admin/auth";
import { adminAuth } from "@/lib/firebase-admin";

/** Tous les comptes Firebase Auth (par lots de 1000), plafonnés à 20 000. */
export async function allAuthUsers(): Promise<UserRecord[]> {
  const out: UserRecord[] = [];
  let token: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, token);
    out.push(...page.users);
    token = page.pageToken;
  } while (token && out.length < 20_000);
  return out;
}
