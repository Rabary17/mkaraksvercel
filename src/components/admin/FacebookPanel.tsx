"use client";
import { useState } from "react";
import { Notice, api, fmtDate, useApi } from "@/components/admin/ui";
import { FacebookSwitch } from "@/components/admin/FacebookSwitch";

interface Status {
  postId?: string;
  url?: string;
  at: number;
  error?: string;
}

/** Fiche karaoké : visuel du post, texte, état de la publication Facebook et publication manuelle. */
export function FacebookPanel({ songId, published, status, onPosted }: { songId: number; published: boolean; status?: Status; onPosted: () => void }) {
  const { data } = useApi<{ configured: boolean; message: string }>(`/api/admin/songs/${songId}/facebook`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post() {
    if (status?.postId && !confirm("Ce karaoké a déjà été publié sur Facebook. Publier un second post ?")) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/admin/songs/${songId}/facebook`, { method: "POST" });
      onPosted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Publication impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="h-section">Annonce Facebook</h2>
      <FacebookSwitch />
      <div className="card grid gap-5 p-5 md:grid-cols-[220px_1fr]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/visuel/${songId}`} alt="Visuel du post" width={220} height={220} className="aspect-square w-full rounded-2xl bg-sand" />
        <div className="space-y-3">
          <p className="text-sm whitespace-pre-line">{data?.message ?? "…"}</p>
          {data && !data.configured && (
            <Notice>Publication automatique inactive : ajoute FACEBOOK_PAGE_TOKEN dans Vercel (voir MISE-EN-PROD.md).</Notice>
          )}
          {status?.postId && (
            <Notice kind="ok">
              Publié le {fmtDate(status.at)}.{" "}
              {status.url && <a href={status.url} target="_blank" rel="noreferrer" className="underline">Voir le post</a>}
            </Notice>
          )}
          {(error || status?.error) && <Notice kind="error">Dernière tentative en échec : {error ?? status?.error}</Notice>}
          {!published && <p className="text-sm text-muted">Quand la publication automatique est activée, le post part tout seul dès que le karaoké a son audio et ses paroles synchronisées.</p>}
          <button onClick={post} disabled={busy || !data?.configured} className="btn-outline inline-flex h-11 items-center px-5 disabled:opacity-50">
            {busy ? "Publication…" : status?.postId ? "Publier à nouveau" : "Publier maintenant sur Facebook"}
          </button>
        </div>
      </div>
    </section>
  );
}
