"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { LetterTile } from "@/components/ui/LetterTile";
import { Paged } from "@/components/ui/Paged";
import { Notice, PageTitle, Spinner, useApi } from "@/components/admin/ui";

interface Row {
  songId: number;
  title: string;
  artist: string;
  url: string;
  hasLyrics?: boolean;
  hasChords?: boolean;
}

export default function AdminSongs() {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading } = useApi<{ songs: Row[] }>(`/api/admin/songs${debounced.length >= 2 ? `?q=${encodeURIComponent(debounced)}` : ""}`);
  const searching = debounced.length >= 2;

  return (
    <div>
      <PageTitle
        title="Karaokés"
        sub={searching ? "Résultats dans tout le catalogue (avec ou sans audio)." : "Titres jouables, du plus récent au plus ancien."}
      >
        <Link href="/admin/karaokes/nouveau" className="btn-primary h-12 px-6 text-base">
          <Icon name="add" size={22} /> Nouveau
        </Link>
      </PageTitle>

      <label className="relative mb-6 block">
        <Icon name="search" className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Chercher un titre ou un artiste (pour ajouter l’audio à un titre existant)…"
          className="field pl-12"
        />
      </label>

      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data && <Spinner />}

      {data && data.songs.length === 0 && <p className="rounded-[20px] bg-white p-6 text-center text-muted">Aucun titre.</p>}
      {data && data.songs.length > 0 && (
        <Paged items={data.songs} size={30} resetKey={debounced} showTotal>
          {(page) => (
          <ul className="divide-y divide-sand overflow-hidden rounded-[20px] bg-white">
            {page.map((s) => (
              <li key={s.songId}>
                <Link href={`/admin/karaokes/${s.songId}`} className="flex items-center gap-4 px-4 py-3 transition hover:bg-cream">
                  <LetterTile text={s.title} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{s.title}</span>
                    <span className="block truncate text-sm text-muted">{s.artist} · #{s.songId}</span>
                  </span>
                  {!searching && (
                    <span className="hidden gap-1 sm:flex">
                      <Badge ok>Audio</Badge>
                      <Badge ok={s.hasLyrics}>Paroles</Badge>
                      <Badge ok={s.hasChords}>Accords</Badge>
                    </span>
                  )}
                  <Icon name="chevron_right" className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          )}
        </Paged>
      )}
    </div>
  );
}

function Badge({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${ok ? "bg-teal/20 text-ink" : "bg-sand text-muted line-through"}`}>{children}</span>
  );
}
