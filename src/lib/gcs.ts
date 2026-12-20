import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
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
 * GCS_WRITER_PRIVATE_KEY, sinon le compte de service Firebase Admin (rôle « Administrateur
 * des objets Storage » accordé sur le bucket mkaraksbucket, projet karaoke-433713).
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
  method: "GET" | "HEAD" | "PUT" | "POST" = "GET",
  creds: GcsCreds = readerCreds(),
  /** En-têtes x-goog-* envoyés avec la requête : ils doivent être signés. */
  extraHeaders: Record<string, string> = {},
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
    "X-Goog-SignedHeaders": "",
  };
  const headers: Record<string, string> = { host, ...Object.fromEntries(Object.entries(extraHeaders).map(([k, v]) => [k.toLowerCase(), v.trim()])) };
  const headerNames = Object.keys(headers).sort();
  query["X-Goog-SignedHeaders"] = headerNames.join(";");
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
    .join("&");

  const canonicalHeaders = headerNames.map((h) => `${h}:${headers[h]}`).join("\n");
  const canonicalRequest = [method, path, canonicalQuery, canonicalHeaders, "", headerNames.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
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

/**
 * Ouvre une session d'upload REPRISABLE pour le navigateur. Démarrée avec l'en-tête
 * Origin du backoffice, la session accepte ensuite les PUT de cette origine :
 * aucune règle CORS n'est nécessaire sur le bucket.
 */
export async function gcsResumableSession(objectName: string, contentType: string, origin: string): Promise<string> {
  const url = signGcsUrl(objectName, 600, "POST", writerCreds(), { "x-goog-resumable": "start" });
  const res = await fetch(url, {
    method: "POST",
    headers: { "x-goog-resumable": "start", "Content-Type": contentType, Origin: origin },
    cache: "no-store",
  });
  const location = res.headers.get("location");
  if (res.status !== 201 || !location) throw new Error(`GCS session ${res.status} : ${(await res.text()).slice(0, 300)}`);
  return location;
}

/** Lit un objet du bucket (côté serveur). */
export async function gcsGet(objectName: string): Promise<Buffer> {
  const buf = await gcsGetMaybe(objectName);
  if (!buf) throw new Error(`GCS GET 404 sur ${objectName}`);
  return buf;
}

/** Comme gcsGet, mais null si l'objet n'existe pas. */
/**
 * Lecture brute, sans passer par `fetch`. Next.js surveille `fetch` : une lecture « no-store » faite
 * pendant la génération d'une page mise en cache (artiste, chanson…) la fait échouer avec
 * DYNAMIC_SERVER_USAGE. L'index du catalogue est lu depuis ces pages : on passe donc par node:https.
 */
export function rawGet(url: string): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const get = url.startsWith("http://") ? httpGet : httpsGet;
    const req = get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.setTimeout(20_000, () => req.destroy(new Error("GCS : délai dépassé")));
    req.on("error", reject);
  });
}

export async function gcsGetMaybe(objectName: string): Promise<Buffer | null> {
  const res = await rawGet(signGcsUrl(objectName, 120, "GET", writerCreds()));
  if (res.status === 404) return null;
  if (res.status < 200 || res.status >= 300) throw new Error(`GCS GET ${res.status} sur ${objectName}`);
  return res.body;
}
