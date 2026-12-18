"use client";
import { useAppUpdate } from "@/components/pwa/UpdateProvider";
import { versionLabel } from "@/lib/version";

/** Bloc « Version » des réglages : version installée, version en ligne, mise à jour manuelle. */
export function VersionCard() {
  const { current, latest, status, check, apply } = useAppUpdate();
  const date = current.builtAt ? new Date(current.builtAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
  const message = {
    idle: "",
    checking: "Recherche en cours…",
    uptodate: "Tu as la dernière version.",
    offline: "Impossible de vérifier : pas de connexion.",
    available: latest ? `Nouvelle version disponible : ${versionLabel(latest)}` : "Nouvelle version disponible.",
    updating: "Mise à jour en cours…",
  }[status];
  const canApply = status === "available";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sand bg-white px-4 py-3">
      <div className="min-w-0">
        <p className="font-bold text-ink">Mkaraks {versionLabel(current)}</p>
        <p className="text-sm text-muted" role="status" aria-live="polite">
          {message || (date ? `Version du ${date}` : "")}
        </p>
      </div>
      <button
        type="button"
        onClick={canApply ? apply : check}
        disabled={status === "checking" || status === "updating"}
        className={`rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50 ${canApply ? "bg-pink text-white" : "bg-sand text-ink"}`}
      >
        {canApply ? "Mettre à jour" : "Rechercher une mise à jour"}
      </button>
    </div>
  );
}
