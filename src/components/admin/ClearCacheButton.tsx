"use client";
import { useState } from "react";
import { api } from "@/components/admin/ui";

export function ClearCacheButton() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-extrabold">Cache du site</p>
        <p className="text-sm text-muted" role="status">
          {state === "done"
            ? "Cache vidé : chaque page sera relue à sa prochaine visite."
            : state === "error"
              ? "Le cache n’a pas pu être vidé."
              : "Les pages sont gardées en cache et mises à jour toutes seules quand tu modifies un karaoké ici. À vider seulement après une modification faite ailleurs (console Firebase)."}
        </p>
      </div>
      <button
        className="btn-outline inline-flex h-11 items-center px-5 disabled:opacity-50"
        disabled={state === "busy"}
        onClick={async () => {
          if (!confirm("Vider tout le cache ? Les pages seront relues dans la base au fil des visites.")) return;
          setState("busy");
          setState(await api("/api/admin/cache", { method: "POST" }).then(() => "done" as const, () => "error" as const));
        }}
      >
        {state === "busy" ? "…" : "Vider le cache"}
      </button>
    </div>
  );
}
