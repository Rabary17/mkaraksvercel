"use client";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Erreur hors des pages du site (connexion, compte…). */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-cream">
      <ErrorScreen error={error} reset={reset} />
    </main>
  );
}
