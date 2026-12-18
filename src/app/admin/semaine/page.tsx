"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { LetterTile } from "@/components/ui/LetterTile";
import { Notice, PageTitle, Spinner, api, useApi } from "@/components/admin/ui";
import type { SongLite } from "@/lib/library-types";

interface Week {
  weekId: string;
  title?: string;
  songs: SongLite[];
  updatedAt: number;
  monday: number;
}

const fmtWeek = (w: Week) => {
  const mon = new Date(w.monday);
  const sun = new Date(w.monday + 6 * 86_400_000);
  const f = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f(mon)} → ${f(sun)}`;
};

export default function WeeklyAdmin() {
  const { data, error, reload } = useApi<{ current: string; size: number; weeks: Week[] }>("/api/admin/weekly");
  const [selected, setSelected] = useState<string | null>(null);
  const [songs, setSongs] = useState<SongLite[]>([]);
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SongLite[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const week = data?.weeks.find((w) => w.weekId === selected);
  useEffect(() => {
    if (data && !selected) setSelected(data.current);
  }, [data, selected]);
  useEffect(() => {
    setSongs(week?.songs ?? []);
    setTitle(week?.title ?? "");
    setMsg(null);
  }, [week]);

  // Recherche parmi les titres JOUABLES uniquement : la playlist doit se chanter.
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await api<{ songs: (SongLite & { hasLyrics?: boolean })[] }>(
        `/api/admin/songs${q.trim().length >= 2 ? `?jouable=1&q=${encodeURIComponent(q.trim())}` : ""}`,
      ).catch(() => ({ songs: [] }));
      setResults(r.songs.slice(0, 30));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const size = data?.size ?? 5;
  const add = (s: SongLite) => setSongs((l) => (l.length >= size || l.some((x) => x.songId === s.songId) ? l : [...l, s]));
  const move = (i: number, d: number) =>
    setSongs((l) => {
      const n = [...l];
      const j = i + d;
      if (j < 0 || j >= n.length) return l;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  async function save() {
    if (!selected) return;
    try {
      await api("/api/admin/weekly", { method: "PUT", json: { weekId: selected, songs, title } });
      setMsg({ kind: "ok", text: "Playlist enregistrée. Elle apparaît sur l’accueil le lundi de cette semaine." });
      await reload();
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Erreur" });
    }
  }

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Spinner />;

  return (
    <div>
      <PageTitle
        title="Les 5 de la semaine"
        sub="Programme une playlist de 5 karaokés par semaine (lundi → dimanche). Semaine vide : la précédente reste affichée, sinon les 5 derniers ajouts."
      />

      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {data.weeks.map((w) => (
          <button
            key={w.weekId}
            onClick={() => setSelected(w.weekId)}
            className={`shrink-0 rounded-2xl px-4 py-3 text-left transition ${selected === w.weekId ? "bg-ink text-white" : "bg-white hover:bg-sand"}`}
          >
            <span className="block text-xs font-extrabold tracking-wider opacity-70">
              {w.weekId === data.current ? "CETTE SEMAINE" : w.weekId}
            </span>
            <span className="block font-bold">{fmtWeek(w)}</span>
            <span className="block text-xs opacity-70">{w.songs.length}/{size} titres</span>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4 p-6">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre (par défaut : Les 5 de la semaine)" className="field h-12" />
          <ol className="space-y-2">
            {Array.from({ length: size }, (_, i) => songs[i]).map((s, i) =>
              s ? (
                <li key={s.songId} className="flex items-center gap-3 rounded-2xl bg-cream p-2">
                  <span className="grid size-8 place-items-center rounded-full bg-pink font-extrabold text-white">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{s.title}</span>
                    <span className="block truncate text-sm text-muted">{s.artist}</span>
                  </span>
                  <button onClick={() => move(i, -1)} className="grid size-8 place-items-center rounded-full hover:bg-sand" aria-label="Monter"><Icon name="arrow_upward" size={18} /></button>
                  <button onClick={() => move(i, 1)} className="grid size-8 place-items-center rounded-full hover:bg-sand" aria-label="Descendre"><Icon name="arrow_downward" size={18} /></button>
                  <button onClick={() => setSongs((l) => l.filter((x) => x.songId !== s.songId))} className="grid size-8 place-items-center rounded-full hover:bg-sand" aria-label="Retirer"><Icon name="close" size={18} /></button>
                </li>
              ) : (
                <li key={`vide-${i}`} className="flex h-14 items-center gap-3 rounded-2xl border-2 border-dashed border-line px-3 text-muted">
                  <span className="grid size-8 place-items-center rounded-full bg-sand font-extrabold">{i + 1}</span> Choisis un titre à droite
                </li>
              ),
            )}
          </ol>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <button onClick={save} className="btn-primary w-full">Enregistrer la semaine</button>
        </section>

        <section className="space-y-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un karaoké…" className="field" />
          <ul className="max-h-[520px] divide-y divide-sand overflow-y-auto rounded-[20px] bg-white">
            {results.map((s) => {
              const taken = songs.some((x) => x.songId === s.songId);
              return (
                <li key={s.songId}>
                  <button disabled={taken || songs.length >= size} onClick={() => add(s)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-cream disabled:opacity-40">
                    <LetterTile text={s.title} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{s.title}</span>
                      <span className="block truncate text-sm text-muted">{s.artist}</span>
                    </span>
                    <Icon name={taken ? "check" : "add"} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
