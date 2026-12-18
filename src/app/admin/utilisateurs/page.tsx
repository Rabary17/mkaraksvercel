"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";

interface Row {
  uid: string;
  email: string;
  name: string;
  providers: string[];
  verified: boolean;
  disabled: boolean;
  createdAt: number;
  lastSignInAt: number | null;
  lastActiveAt: number | null;
  favorites: number;
  playlists: number;
}
interface Resp {
  stats: { total: number; last7d: number; active30d: number };
  total: number;
  page: number;
  pages: number;
  users: Row[];
}

const PROVIDER_STYLE: Record<string, string> = { Google: "bg-[#4285F4] text-white", Facebook: "bg-[#1877F2] text-white", "E-mail": "bg-sand" };

export default function UsersAdmin() {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = `q=${encodeURIComponent(debounced)}&page=${page}`;
  const { data, error, loading, reload } = useApi<Resp>(`/api/admin/users?${qs}`);

  async function toggle(u: Row) {
    if (!confirm(`${u.disabled ? "Réactiver" : "Suspendre"} le compte ${u.email || u.uid} ?`)) return;
    await api("/api/admin/users", { method: "PATCH", json: { uid: u.uid, disabled: !u.disabled } });
    await reload();
  }

  return (
    <div>
      <PageTitle title="Utilisateurs" sub="Tous les comptes inscrits (Google, Facebook, e-mail).">
        <a href={`/api/admin/users?format=csv&q=${encodeURIComponent(debounced)}`} className="btn-outline h-12 px-5 text-base">
          <Icon name="download" size={20} /> Export CSV
        </a>
      </PageTitle>

      {data && (
        <div className="mb-6 grid grid-cols-3 gap-3">
          {[
            ["Comptes", data.stats.total],
            ["Nouveaux (7 j)", data.stats.last7d],
            ["Actifs (30 j)", data.stats.active30d],
          ].map(([l, v]) => (
            <div key={l} className="card p-4">
              <p className="font-display text-2xl font-extrabold tabular-nums">{Number(v).toLocaleString("fr-FR")}</p>
              <p className="text-sm font-bold text-muted">{l}</p>
            </div>
          ))}
        </div>
      )}

      <label className="relative mb-4 block">
        <Icon name="search" className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="E-mail, nom ou identifiant…" className="field pl-12" />
      </label>

      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data && <Spinner />}

      <div className="overflow-x-auto rounded-[20px] bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-sand/60 text-xs font-extrabold tracking-wider uppercase">
            <tr>
              <th className="px-4 py-3">Compte</th>
              <th className="px-4 py-3">Méthode</th>
              <th className="px-4 py-3">Inscrit le</th>
              <th className="px-4 py-3">Dernière activité</th>
              <th className="px-4 py-3 text-center">Favoris</th>
              <th className="px-4 py-3 text-center">Playlists</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-sand">
            {data?.users.map((u) => (
              <tr key={u.uid} className={u.disabled ? "opacity-50" : ""}>
                <td className="px-4 py-3">
                  <p className="font-bold">{u.name || "—"}</p>
                  <p className="text-muted">
                    {u.email || u.uid} {u.verified && <Icon name="verified" size={14} className="text-teal" />}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <span className="flex flex-wrap gap-1">
                    {u.providers.map((p) => (
                      <span key={p} className={`rounded-full px-2 py-0.5 text-xs font-bold ${PROVIDER_STYLE[p] ?? "bg-sand"}`}>{p}</span>
                    ))}
                  </span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{fmtDate(u.createdAt)}</td>
                <td className="px-4 py-3 whitespace-nowrap">{fmtDate(u.lastActiveAt ?? u.lastSignInAt)}</td>
                <td className="px-4 py-3 text-center tabular-nums">{u.favorites}</td>
                <td className="px-4 py-3 text-center tabular-nums">{u.playlists}</td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => toggle(u)} className="rounded-full px-3 py-1.5 text-xs font-bold hover:bg-sand">
                    {u.disabled ? "Réactiver" : "Suspendre"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.users.length === 0 && <p className="p-6 text-center text-muted">Aucun compte.</p>}
      </div>

      {data && data.pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="icon-btn size-10 disabled:opacity-30" aria-label="Page précédente"><Icon name="arrow_back" /></button>
          <span className="font-bold tabular-nums">{data.page} / {data.pages} · {data.total} comptes</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="icon-btn size-10 disabled:opacity-30" aria-label="Page suivante"><Icon name="arrow_forward" /></button>
        </div>
      )}
    </div>
  );
}
