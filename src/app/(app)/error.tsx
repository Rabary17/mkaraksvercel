"use client";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Erreur dans une page du site : la navigation et le lecteur restent en place. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} />;
}
