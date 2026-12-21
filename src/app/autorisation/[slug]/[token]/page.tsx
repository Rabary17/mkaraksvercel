import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MkaraksMark } from "@/components/brand/MkaraksMark";
import { AuthorizationForm } from "@/components/autorisation/AuthorizationForm";
import { findByToken } from "@/lib/artist-auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demande d'autorisation", robots: { index: false, follow: false } };

/** Page ouverte par l'artiste depuis son e-mail ou son lien : lecture seule + réponse. Lien secret, jamais indexé. */
export default async function AuthorizationPage({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  const doc = await findByToken(slug, token).catch(() => null);
  if (!doc) notFound();

  return (
    <main className="player-pad mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-5 py-10">
      <header className="flex items-center gap-3">
        <MkaraksMark size={44} />
        <span className="font-wordmark text-2xl font-bold">mkaraks<span className="text-pink">.</span></span>
      </header>

      <div className="card space-y-5 p-6 md:p-8">
        <div>
          <p className="text-sm font-extrabold tracking-widest text-pink">DEMANDE D’AUTORISATION</p>
          <h1 className="h-display mt-1 text-3xl">{doc.name}</h1>
        </div>
        <p className="text-[17px] leading-relaxed">
          Mkaraks est un site de karaoké en ligne consacré à la musique malagasy : on chante sur une version instrumentale, avec les paroles qui défilent
          en rythme. Nous aimerions ajouter {doc.songs.length > 1 ? "ces chansons" : "cette chanson"} à la liste des morceaux jouables, et nous vous demandons
          votre autorisation avant de le faire.
        </p>

        <div>
          <h2 className="mb-2 font-extrabold">Titre{doc.songs.length > 1 ? "s" : ""} concerné{doc.songs.length > 1 ? "s" : ""} ({doc.songs.length})</h2>
          <ul className="max-h-64 space-y-1 overflow-auto rounded-2xl bg-sand/60 p-4">
            {doc.songs.map((s) => (
              <li key={s.id} className="font-semibold">• {s.title}</li>
            ))}
          </ul>
        </div>

        <AuthorizationForm slug={slug} token={token} status={doc.status} respondent={doc.respondent} respondedAt={doc.respondedAt} />
      </div>

      <p className="text-center text-sm text-muted">
        Vous n’êtes ni l’artiste ni son représentant ? Ignorez simplement cette page. Une question : <a className="font-bold text-pink underline" href="/contact">nous écrire</a>.
      </p>
    </main>
  );
}
