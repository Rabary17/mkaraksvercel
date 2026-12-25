"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";
import { MediaSlot } from "@/components/admin/MediaSlot";
import { FacebookPanel } from "@/components/admin/FacebookPanel";
import { ArtistPicker } from "@/components/admin/ArtistPicker";
import { AutoKaraokePanel } from "@/components/admin/AutoKaraokePanel";
import type { MediaKind } from "@/lib/types";
import { cleanLyrics } from "@/lib/lyrics-clean";

export interface AdminSong {
  id: number;
  slug: string;
  title: string;
  lyricsHtml?: string;
  artist: { id: number; name: string; slug: string } | null;
  audio: string | null;
  /** Chanson complète d'origine (voix comprise), source de la fabrication automatique. */
  original?: string;
  tracks?: Record<string, string>;
  lyrics: string | null;
  chord: string | null;
  key: string | null;
  bpm: string | null;
  genre: string | null;
  jouable: boolean;
  createdAt: number;
  modifiedAt: number;
  plays?: number;
  social?: { facebook?: { postId?: string; url?: string; at: number; error?: string } };
}

export default function EditSong() {
  const id = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const { data, error, setData, reload } = useApi<{ song: AdminSong }>(`/api/admin/songs/${id}`);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const song = data?.song;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      const r = await api<{ song: AdminSong }>(`/api/admin/songs/${id}`, { method: "PATCH", json: body });
      setData(r);
      setMsg({ kind: "ok", text: "Fiche enregistrée. Le site est mis à jour." });
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof Error ? err.message : "Erreur" });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!song || !confirm(`Supprimer définitivement « ${song.title} » du catalogue ?`)) return;
    await api(`/api/admin/songs/${id}`, { method: "DELETE" });
    router.push("/admin/karaokes");
  }

  async function detach(kind: MediaKind) {
    const r = await api<{ song: AdminSong }>(`/api/admin/songs/${id}`, { method: "PATCH", json: { [kind]: null } });
    setData(r);
  }

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!song) return <Spinner />;

  const publicUrl = `/artist/${song.artist?.slug ?? "inconnu"}/${song.slug}`;

  return (
    <div className="space-y-8">
      <PageTitle title={song.title} sub={`${song.artist?.name ?? "Sans artiste"} · #${song.id} · chantée ${(song.plays ?? 0).toLocaleString("fr-FR")} fois · modifié le ${fmtDate(song.modifiedAt)}`}>
        <div className="flex gap-2">
          <Link href={publicUrl} target="_blank" className="btn-outline h-12 px-5 text-base">
            <Icon name="open_in_new" size={20} /> Voir
          </Link>
          <button onClick={remove} className="grid size-12 place-items-center rounded-full bg-pink/10 text-pink-deep" aria-label="Supprimer">
            <Icon name="delete" />
          </button>
        </div>
      </PageTitle>

      {song.artist && (
        <Link href={`/admin/autorisations/${song.artist.slug}`} className="inline-flex items-center gap-2 font-bold text-pink">
          <Icon name="verified_user" size={20} /> Autorisation de l’artiste : voir ou demander
        </Link>
      )}

      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <h2 className="h-section">Fichiers du karaoké</h2>
          <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${song.jouable ? "bg-teal text-white" : "bg-sand"}`}>
            {song.jouable ? "Jouable sur le site" : "Pas encore jouable (audio manquant)"}
          </span>
        </div>
        <p className="text-sm text-muted">
          Chaque fichier est déposé dans le bucket privé, converti (audio → Opus) puis chiffré automatiquement. Rien d’autre à lancer.
        </p>
        <div className="rounded-2xl border-2 border-dashed border-line bg-white p-4 text-sm">
          <p className="font-extrabold">
            <Icon name="album" size={20} /> Chanson d’origine (complète, voix comprise)
          </p>
          {song.original ? (
            <p className="mt-1 break-all text-muted">
              {song.original}
              <br />
              Tout le reste en est fabriqué : instrumental, paroles calées, accords, tons, notes
              {song.tracks ? ` et ${Object.keys(song.tracks).filter((t) => t !== "clic").length} pistes (${Object.keys(song.tracks).filter((t) => t !== "clic").join(", ")})` : ""}.
            </p>
          ) : (
            <p className="mt-1 text-muted">Aucune pour l’instant. Dépose-la (ou donne son lien YouTube) dans « Créer le karaoké automatiquement » ci-dessous : le reste est fabriqué tout seul.</p>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <MediaSlot songId={song.id} kind="audio" label="Instrumental (fabriqué, sans la voix)" accept=".mp3,.m4a,.aac,.wav,.ogg,.flac,audio/*" current={song.audio} onDone={(s) => setData({ song: s as AdminSong })} onDetach={() => detach("audio")} />
          <MediaSlot songId={song.id} kind="lyrics" label="Paroles synchronisées (lyrics.json)" accept=".json,application/json" current={song.lyrics} onDone={(s) => setData({ song: s as AdminSong })} onDetach={() => detach("lyrics")} />
          <MediaSlot songId={song.id} kind="chord" label="Accords (chord.json)" accept=".json,application/json" current={song.chord} onDone={(s) => setData({ song: s as AdminSong })} onDetach={() => detach("chord")} />
        </div>
      </section>

      <AutoKaraokePanel songId={song.id} lyricsHtml={song.lyricsHtml} onFinished={reload} />

      <FacebookPanel songId={song.id} published={Boolean(song.audio && song.lyrics)} status={song.social?.facebook} onPosted={reload} />

      <form key={song.modifiedAt} onSubmit={save} className="card space-y-5 p-6">
        <h2 className="h-section">Fiche</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="title">Titre</label>
            <input id="title" name="title" defaultValue={song.title} required className="field" />
          </div>
          <div>
            <label className="field-label" htmlFor="artistName">Artiste</label>
            <ArtistPicker defaultValue={song.artist?.name ?? ""} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="sm:col-span-1">
            <label className="field-label" htmlFor="slug">Slug (URL)</label>
            <input id="slug" name="slug" defaultValue={song.slug} className="field" />
          </div>
          <div>
            <label className="field-label" htmlFor="key">Tonalité</label>
            <input id="key" name="key" defaultValue={song.key ?? ""} className="field" />
          </div>
          <div>
            <label className="field-label" htmlFor="bpm">BPM</label>
            <input id="bpm" name="bpm" defaultValue={song.bpm ?? ""} className="field" />
          </div>
          <div>
            <label className="field-label" htmlFor="genre">Genre</label>
            <input id="genre" name="genre" defaultValue={song.genre ?? ""} className="field" />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="lyricsHtml">Paroles affichées sur la page</label>
          <textarea id="lyricsHtml" name="lyricsHtml" rows={12} defaultValue={song.lyricsHtml ?? ""} className="field h-auto py-3 font-mono text-sm" />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">Texte brut accepté : une ligne vide sépare les strophes.</p>
            <button
              type="button"
              onClick={() => {
                const ta = document.getElementById("lyricsHtml") as HTMLTextAreaElement | null;
                if (ta) ta.value = cleanLyrics(ta.value.includes("<") ? ta.value : ta.value.replace(/\n/g, "<br>").replace(/(<br>){2,}/g, "</p><p>")).text;
              }}
              className="rounded-full bg-sand px-3 py-1.5 text-xs font-bold hover:bg-line"
            >
              Nettoyer (Ref, Couplet, x2…)
            </button>
          </div>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <button disabled={saving} className="btn-primary">{saving ? "Enregistrement…" : "Enregistrer la fiche"}</button>
      </form>
    </div>
  );
}
