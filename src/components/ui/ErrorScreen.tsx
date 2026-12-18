"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MkaraksMark } from "@/components/brand/MkaraksMark";

/**
 * Écran d'erreur commun : on dit ce qui se passe et quoi faire, jamais le message technique.
 * Le code (digest Next.js) permet de retrouver l'erreur dans les journaux Vercel.
 */
export function ErrorScreen({
  error,
  reset,
  title = "Oups, fausse note",
  text = "Cette page n’a pas pu se charger. Ce n’est pas de ta faute : réessaie dans un instant.",
  home = "/",
}: {
  error?: Error & { digest?: string };
  reset?: () => void;
  title?: string;
  text?: string;
  home?: string;
}) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    setOffline(!navigator.onLine);
    if (error) console.error("[mkaraks] erreur d’affichage :", error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <MkaraksMark size={96} />
      <h1 className="h-display text-3xl md:text-4xl">{offline ? "Pas de connexion" : title}</h1>
      <p className="text-muted">
        {offline ? "Cette page a besoin d’Internet. Tes titres téléchargés restent disponibles hors ligne." : text}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        {reset && (
          <button type="button" onClick={reset} className="btn-primary h-12 px-6">
            Réessayer
          </button>
        )}
        <Link href={offline ? "/hors-ligne" : home} className="btn-outline inline-flex h-12 items-center px-6">
          {offline ? "Mes titres hors ligne" : "Retour à l’accueil"}
        </Link>
      </div>
      <p className="text-sm text-muted">
        Le problème continue ?{" "}
        <Link href="/contact" className="font-bold text-pink">
          Écris-nous
        </Link>
        {error?.digest ? ` en indiquant le code ${error.digest}.` : "."}
      </p>
    </div>
  );
}
