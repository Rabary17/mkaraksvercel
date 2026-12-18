import type { Metadata } from "next";
import Link from "next/link";
import { MkaraksMark } from "@/components/brand/MkaraksMark";

export const metadata: Metadata = { title: "Page introuvable", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-cream px-4">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <MkaraksMark size={96} />
        <p className="text-xs font-extrabold tracking-[0.2em] text-pink">ERREUR 404</p>
        <h1 className="h-display text-3xl md:text-4xl">Cette page n’existe pas</h1>
        <p className="text-muted">Le lien est peut-être ancien, ou la chanson a changé d’adresse. Cherche-la par son titre ou son artiste.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/recherche" className="btn-primary h-12 px-6">Chercher une chanson</Link>
          <Link href="/" className="btn-outline inline-flex h-12 items-center px-6">Retour à l’accueil</Link>
        </div>
      </div>
    </main>
  );
}
