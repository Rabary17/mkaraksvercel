import "server-only";
import { createHash, createSign } from "node:crypto";
import { env } from "./env";

/**
 * URL signée GCS V4, utilisée UNIQUEMENT côté serveur (le navigateur ne la voit jamais).
 * Durée très courte : elle ne sert qu'au fetch immédiat fait par la route /media.
 */
export interface GcsCreds {
  clientEmail: string;
  privateKey: string;
}

const readerCreds = (): GcsCreds => ({ clientEmail: env.gcsClientEmail, privateKey: env.gcsPrivateKey });

/**
 * Compte autorisé à ÉCRIRE dans le bucket (backoffice) : GCS_WRITER_CLIENT_EMAIL /
 * GCS_WRITER_PRIVATE_KEY, sinon le compte de service Firebase Admin (même projet).
 */
export function writerCreds(): GcsCreds {
  if (process.env.GCS_WRITER_CLIENT_EMAIL && process.env.GCS_WRITER_PRIVATE_KEY) {
    return {
      clientEmail: process.env.GCS_WRITER_CLIENT_EMAIL,
      privateKey: process.env.GCS_WRITER_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }
  const b64 = process.env.FIREBASE_ADMIN_SDK_B64;
  if (!b64) throw new Error("Aucun compte d'écriture GCS (GCS_WRITER_* ou FIREBASE_ADMIN_SDK_B64)");
  const raw = JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as { client_email: string; private_key: string };
  return { clientEmail: raw.client_email, privateKey: raw.private_key };
}

export function signGcsUrl(
  objectName: string,
  ttlSeconds = 60,
  method: "GET" | "HEAD" | "PUT" = "GET",
  creds: GcsCreds = readerCreds(),
): string {
  const host = "storage.googleapis.com";
  const now = new Date();
  const datetime = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // YYYYMMDDTHHMMSSZ
  const date = datetime.slice(0, 8);
  const scope = `${date}/auto/storage/goog4_request`;

  const path = `/${env.gcsBucket}/${objectName.split("/").map(encodeURIComponent).join("/")}`;

  const query: Record<string, string> = {
    "X-Goog-Algorithm": "GOOG4-RSA-SHA256",
    "X-Goog-Credential": `${creds.clientEmail}/${scope}`,
    "X-Goog-Date": datetime,
    "X-Goog-Expires": String(ttlSeconds),
    "X-Goog-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
    .join("&");

  const canonicalRequest = [method, path, canonicalQuery, `host:${host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = [
    "GOOG4-RSA-SHA256",
    datetime,
    scope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");

  const signature = createSign("RSA-SHA256").update(stringToSign).sign(creds.privateKey, "hex");
  return `https://${host}${path}?${canonicalQuery}&X-Goog-Signature=${signature}`;
}

/** Génération de l'objet GCS : elle change à chaque écrasement, donc sert de version aux URL média. */
export async function gcsGeneration(objectName: string): Promise<string | null> {
  try {
    const res = await fetch(signGcsUrl(objectName, 60, "HEAD"), { method: "HEAD", cache: "no-store" });
    return res.ok ? res.headers.get("x-goog-generation") : null;
  } catch {
    return null;
  }
}

/** Écrit un objet dans le bucket (côté serveur, compte d'écriture). */
export async function gcsPut(objectName: string, body: Buffer, contentType = "application/octet-stream"): Promise<void> {
  const res = await fetch(signGcsUrl(objectName, 300, "PUT", writerCreds()), {
    method: "PUT",
    headers: { "Content-Type": contentType, "Cache-Control": "private, max-age=0" },
    body: new Uint8Array(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`GCS PUT ${res.status} : ${(await res.text()).slice(0, 300)}`);
}

/** Lit un objet du bucket (côté serveur). */
export async function gcsGet(objectName: string): Promise<Buffer> {
  const res = await fetch(signGcsUrl(objectName, 120, "GET", writerCreds()), { cache: "no-store" });
  if (!res.ok) throw new Error(`GCS GET ${res.status} sur ${objectName}`);
  return Buffer.from(await res.arrayBuffer());
}
