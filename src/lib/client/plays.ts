/** Secondes de lecture avant de compter une chanson comme « chantée » (même valeur que côté serveur). */
export const LISTEN_SECONDS = 30;

const KEY = "mk-plays-pending";

function pending(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)).slice(-50) : [];
  } catch {
    return [];
  }
}
function savePending(list: number[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-50)));
  } catch {}
}

async function send(songId: number): Promise<boolean> {
  try {
    const res = await fetch("/api/plays", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ songId }), keepalive: true });
    return res.ok || res.status === 401 || res.status === 400; // 401/400 : inutile de réessayer
  } catch {
    return false;
  }
}

/** Signale une écoute ; si le réseau manque (titre chanté hors ligne), elle est renvoyée plus tard. */
export async function reportPlay(songId: number): Promise<void> {
  if (await send(songId)) {
    void flushPending();
    return;
  }
  savePending([...pending(), songId]);
}

export async function flushPending(): Promise<void> {
  const list = pending();
  if (!list.length || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  savePending([]);
  const failed: number[] = [];
  for (const id of list) if (!(await send(id))) failed.push(id);
  if (failed.length) savePending([...failed, ...pending()]);
}
