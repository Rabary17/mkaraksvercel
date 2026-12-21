"use client";
import { useState } from "react";
import { api, fmtDate, useApi } from "@/components/admin/ui";

interface State {
  configured: boolean;
  autopost: boolean;
  updatedAt?: number;
  updatedBy?: string;
}

/** Interrupteur de la publication automatique sur Facebook (tableau de bord + fiche d'un karaoké). */
export function FacebookSwitch() {
  const { data, error, setData } = useApi<State>("/api/admin/facebook");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function toggle() {
    if (!data || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      setData(await api<State>("/api/admin/facebook", { method: "PUT", json: { autopost: !data.autopost } }));
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  const on = data?.autopost ?? false;
  const problem = failure ?? error;

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0 flex-1 basis-72">
        <p className="font-extrabold">Publication automatique sur Facebook</p>
        <p className="text-sm text-muted" role="status">
          {!data
            ? "Chargement…"
            : on
              ? "Activée : chaque nouveau karaoké complet (audio et paroles synchronisées) est annoncé sur la page Facebook."
              : "Désactivée : rien n’est publié tout seul. On peut toujours publier à la main depuis la fiche d’un karaoké ; les titres terminés pendant la pause ne sont pas annoncés après coup."}
        </p>
        {data && !data.configured && <p className="mt-1 text-sm font-semibold text-pink-deep">Facebook n’est pas encore relié au site (variable FACEBOOK_PAGE_TOKEN) : rien ne partira tant qu’elle manque.</p>}
        {problem && <p className="mt-1 text-sm font-semibold text-pink-deep">{problem}</p>}
        {data?.updatedAt && (
          <p className="mt-1 text-xs text-muted">
            Modifié le {fmtDate(data.updatedAt)}
            {data.updatedBy ? ` par ${data.updatedBy}` : ""}
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm font-extrabold" aria-hidden>
          {data ? (on ? "Activée" : "Désactivée") : ""}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Publication automatique sur Facebook"
          onClick={toggle}
          disabled={!data || busy}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-teal" : "bg-ink/25"}`}
        >
          <span className={`absolute top-1 left-1 size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : ""}`} />
        </button>
      </div>
    </div>
  );
}
