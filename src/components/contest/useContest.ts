"use client";
import { useCallback, useEffect, useState } from "react";
import { useUser } from "@/components/providers/UserProvider";
import { CONTEST_TZ, type Phase, type PublicContest, phaseAt } from "@/lib/contest-rules";

export const PHASE_LABEL: Record<Phase, string> = {
  proposals: "Propositions ouvertes",
  full: "Liste complète",
  voting: "Vote ouvert",
  preparing: "Résultats",
  released: "Sortie de la semaine",
};

/** « lundi 08:00 », toujours à l'heure de Madagascar. */
export const fmtWhen = (t: number) =>
  new Date(t).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: CONTEST_TZ });

export function fmtLeft(ms: number) {
  if (ms <= 0) return "maintenant";
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d) return `${d} j ${h} h`;
  if (h) return `${h} h ${String(m % 60).padStart(2, "0")}`;
  return m ? `${m} min` : "moins d’une minute";
}

/** État du vote + horloge calée sur le serveur (l'heure du téléphone peut être fausse). */
export function useContest(pollMs = 20_000) {
  const { user } = useUser();
  const [data, setData] = useState<PublicContest | null>(null);
  const [mine, setMine] = useState<{ keys: string[]; proposed: string[] }>({ keys: [], proposed: [] });
  const [error, setError] = useState<string | null>(null);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(0);

  const reload = useCallback(async () => {
    try {
      const r = await fetch("/api/contest", { cache: "no-store" });
      const j = (await r.json()) as PublicContest & { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Indisponible");
      setData(j);
      setSkew(j.now - Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Pas de connexion : le vote se fait en ligne.");
    }
  }, []);

  const reloadMine = useCallback(async () => {
    if (!user) return setMine({ keys: [], proposed: [] });
    try {
      const r = await fetch("/api/contest/me", { cache: "no-store" });
      if (r.ok) setMine(await r.json());
    } catch {}
  }, [user]);

  useEffect(() => {
    void reload();
    const poll = window.setInterval(() => document.visibilityState === "visible" && void reload(), pollMs);
    return () => window.clearInterval(poll);
  }, [reload, pollMs]);
  useEffect(() => void reloadMine(), [reloadMine, data?.id]);
  useEffect(() => {
    const tick = () => setNow(Date.now() + skew);
    tick();
    const t = window.setInterval(tick, 15_000);
    return () => window.clearInterval(t);
  }, [skew]);

  const phase = data && now ? phaseAt(now, data, data.proposals.length) : null;
  // À chaque changement de phase (ou de semaine), on relit l'état.
  const cycleOver = data && now ? now >= data.nextOpenAt : false;
  useEffect(() => {
    if (phase || cycleOver) void reload();
  }, [phase, cycleOver, reload]);

  return { data, mine, setMine, error, now, phase, loggedIn: user ? true : user === null ? false : null, reload, reloadMine };
}
