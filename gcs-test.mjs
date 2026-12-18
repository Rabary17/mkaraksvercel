// Test d'écriture du backoffice : session reprisable + PUT + suppression d'un fichier témoin.
import { createHash, createSign } from "node:crypto";
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(process.argv[2], "utf8").split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const sa = JSON.parse(Buffer.from(env.FIREBASE_ADMIN_SDK_B64, "base64").toString());
const bucket = env.GCS_BUCKET || "mkaraksbucket";
function sign(obj, method, extra = {}) {
  const host = "storage.googleapis.com", dt = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""), scope = `${dt.slice(0, 8)}/auto/storage/goog4_request`;
  const path = `/${bucket}/${obj.split("/").map(encodeURIComponent).join("/")}`;
  const headers = { host, ...extra }, names = Object.keys(headers).sort();
  const q = { "X-Goog-Algorithm": "GOOG4-RSA-SHA256", "X-Goog-Credential": `${sa.client_email}/${scope}`, "X-Goog-Date": dt, "X-Goog-Expires": "300", "X-Goog-SignedHeaders": names.join(";") };
  const cq = Object.keys(q).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(q[k])}`).join("&");
  const cr = [method, path, cq, names.map(h => `${h}:${headers[h]}`).join("\n"), "", names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const sts = ["GOOG4-RSA-SHA256", dt, scope, createHash("sha256").update(cr).digest("hex")].join("\n");
  return `https://${host}${path}?${cq}&X-Goog-Signature=${createSign("RSA-SHA256").update(sts).sign(sa.private_key, "hex")}`;
}
const obj = "file/_test-backoffice/ping.txt", origin = "https://mkaraks.com";
const s = await fetch(sign(obj, "POST", { "x-goog-resumable": "start" }), { method: "POST", headers: { "x-goog-resumable": "start", "Content-Type": "text/plain", Origin: origin } });
console.log("session", s.status, s.status === 201 ? "OK" : (await s.text()).slice(0, 300));
if (s.status !== 201) process.exit(1);
const put = await fetch(s.headers.get("location"), { method: "PUT", headers: { "Content-Type": "text/plain", Origin: origin }, body: "ok" });
console.log("put", put.status, "CORS:", put.headers.get("access-control-allow-origin"));
const del = await fetch(sign(obj, "DELETE"), { method: "DELETE" });
console.log("delete", del.status);
