"use client";
import { PlainError } from "@/components/ui/PlainError";

/** Dernier filet : l'erreur a cassé la mise en page racine elle-même, donc ni polices ni feuille de styles. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fr">
      <body style={{ margin: 0 }}>
        <PlainError digest={error.digest} onRetry={reset} />
      </body>
    </html>
  );
}
