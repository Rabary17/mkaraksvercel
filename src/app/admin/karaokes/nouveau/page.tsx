"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArtistPicker } from "@/components/admin/ArtistPicker";
import { Notice, PageTitle, api } from "@/components/admin/ui";

export default function NewSong() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      const { song } = await api<{ song: { id: number } }>("/api/admin/songs", { method: "POST", json: body });
      router.push(`/admin/karaokes/${song.id}?nouveau=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <PageTitle title="Nouveau karaoké" sub="Étape 1 : la fiche. À l’étape suivante tu pourras créer le karaoké automatiquement (lien YouTube ou fichier audio + paroles), ou déposer toi-même l’audio, les paroles synchronisées et les accords." />
      <form onSubmit={onSubmit} className="card space-y-5 p-6">
        <div>
          <label className="field-label" htmlFor="title">Titre</label>
          <input id="title" name="title" required className="field" />
        </div>
        <div>
          <label className="field-label" htmlFor="artistName">Artiste</label>
          <ArtistPicker />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="field-label" htmlFor="key">Tonalité</label>
            <input id="key" name="key" className="field" placeholder="D Major" />
          </div>
          <div>
            <label className="field-label" htmlFor="bpm">BPM</label>
            <input id="bpm" name="bpm" inputMode="numeric" className="field" />
          </div>
          <div>
            <label className="field-label" htmlFor="genre">Genre</label>
            <input id="genre" name="genre" className="field" />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="lyricsHtml">Paroles (texte affiché sur la page)</label>
          <textarea id="lyricsHtml" name="lyricsHtml" rows={8} className="field h-auto py-3" placeholder="Une strophe par paragraphe" />
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <button disabled={busy} className="btn-primary w-full">{busy ? "Création…" : "Créer et passer aux fichiers"}</button>
      </form>
    </div>
  );
}
