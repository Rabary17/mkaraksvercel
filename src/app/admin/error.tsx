"use client";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Back-office : ici on affiche le message technique, utile à l'administrateur. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorScreen
      error={error}
      reset={reset}
      home="/admin"
      title="Cette page du back-office a planté"
      text={`${error.message || "Erreur inconnue."} Si le message parle de « quota », la limite quotidienne de Firestore est atteinte : elle se remet à zéro chaque jour.`}
    />
  );
}
