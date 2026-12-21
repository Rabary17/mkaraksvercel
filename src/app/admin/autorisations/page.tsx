"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthBadge, type AuthStatus } from "@/components/admin/AuthStatus";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";

interface Row {
  slug: string;
  name: string;
  email: string | null;
  status: AuthStatus;
  songs: { id: number; title: string }[];
  requestedAt: number | null;
  respondedAt: number | null;
  respondent: string | null;
  updatedAt: number;
}

const FILTERS: { key: AuthStatus | "all"; label: string }[] = [
  { key: "all", label: "Toutes" },
  { key: "pending", label: "En attente" },
  { key: "granted", label: "Autorisées" },
  { key: "refused", label: "Refusées" },
  { key: "none", label: "Sans demande" },
];

/** Cherche un artiste du catalogue pour ouvrir sa fiche d'autorisation. */
function ArtistSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ slug: string; name: string; count: number }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setFound([]);
      return;
    }
    let off = false;
    const t = setTimeout(async () => {
      try {
        const r = await api<{ artists: { slug: string; name: string; count: number }[] }>(`/api/admin/songs?q=${encodeURIComponent(q.trim())}`);
        if (!off) setFound(r.artists);
      } catch {
        if (!off) setFound([]);
      }
    }, 180);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [q]);
  return (
    <div className="relative max-w-xl">
      <label className="field-label" htmlFor="as">Demander l’autorisation d’un artiste</label>
      <input id="as" value={q} onChange={(e) => setQ(e.target.value)} className="field" placeholder="Tape le nom de l’artiste…" autoComplete="off" />
      {found.length > 0 && (
        <ul className="absolute z-20 mt-2 max-h-72 w-full overflow-auto rounded-2xl border-2 border-ink bg-white p-1 shadow-lg">
          {found.map((a) => (
            <li key={a.slug}>
              <button type="button" onClick={() => router.push(`/admin/autorisations/${a.slug}`)} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left font-semibold hover:bg-sand">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-muted">{a.count} titre{a.count > 1 ? "s" : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AuthorizationsAdmin() {
  const { data, error } = useApi<{ requests: Row[] }>("/api/admin/autorisations");
  const [filter, setFilter] = useState<AuthStatus | "all">("all");
  const rows = data?.requests ?? [];
  const count = (k: AuthStatus | "all") => (k === "all" ? rows.length : rows.filter((r) => r.status === k).length);
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  return (
    <div className="space-y-6">
      <PageTitle title="Autorisations des artistes" sub="Demande à un artiste l’autorisation d’ajouter ses chansons à la liste des morceaux jouables, et suis sa réponse. Une réponse ne modifie rien toute seule : c’est toi qui décides." />
      <ArtistSearch />
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button key={f.key} onClick={() => setFilter(f.key)} className={`h-10 rounded-full px-4 font-bold ${filter === f.key ? "bg-ink text-white" : "bg-sand"}`}>
                {f.label} <span className="opacity-70">{count(f.key)}</span>
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <Notice>Aucune demande pour le moment. Cherche un artiste ci-dessus pour en créer une.</Notice>
          ) : (
            <div className="card divide-y divide-sand overflow-hidden">
              {shown.map((r) => (
                <Link key={r.slug} href={`/admin/autorisations/${r.slug}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-sand/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-extrabold">{r.name}</p>
                    <p className="truncate text-sm text-muted">
                      {r.songs.length} titre(s){r.email ? ` · ${r.email}` : " · pas d’e-mail"}
                      {r.respondedAt ? ` · réponse de ${r.respondent ?? "?"} le ${fmtDate(r.respondedAt)}` : r.requestedAt ? ` · demandée le ${fmtDate(r.requestedAt)}` : ""}
                    </p>
                  </div>
                  <AuthBadge status={r.status} />
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
