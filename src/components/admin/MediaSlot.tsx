"use client";
import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { api } from "@/components/admin/ui";
import type { MediaKind } from "@/lib/types";

type Phase = "idle" | "upload" | "process" | "done" | "error";

/**
 * PUT direct vers la session d'upload GCS, avec progression (fetch ne la donne pas).
 * La réponse FINALE de GCS n'a pas toujours l'en-tête CORS (le pré-vol, lui, l'a) :
 * le navigateur signale alors une « erreur » alors que tout est arrivé. Si 100 % du
 * fichier est parti, on continue ; /api/admin/process vérifie de toute façon que
 * le fichier est bien dans le bucket.
 */
function putWithProgress(url: string, file: File, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    let sent = 0;
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      sent = e.loaded / e.total;
      onProgress(sent);
    };
    xhr.upload.onload = () => (sent = 1);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Dépôt refusé par le bucket (${xhr.status}).`)));
    xhr.onerror = () => (sent >= 0.999 ? resolve() : reject(new Error("Dépôt interrompu (connexion ?). Réessaie.")));
    xhr.send(file);
  });
}

export function MediaSlot({
  songId,
  kind,
  label,
  accept,
  current,
  onDone,
  onDetach,
}: {
  songId: number;
  kind: MediaKind;
  label: string;
  accept: string;
  current: string | null;
  onDone: (song: unknown) => void;
  onDetach: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [info, setInfo] = useState<string | null>(null);

  async function handle(file: File) {
    setInfo(null);
    try {
      setPhase("upload");
      setProgress(0);
      const { uploadUrl, path } = await api<{ uploadUrl: string; path: string }>("/api/admin/upload-url", {
        method: "POST",
        json: { songId, kind, filename: file.name, contentType: file.type || "application/octet-stream" },
      });
      await putWithProgress(uploadUrl, file, setProgress);
      setPhase("process");
      const r = await api<{ song: unknown; result: { bytesIn: number; bytesOut: number; format: string } }>("/api/admin/process", {
        method: "POST",
        json: { songId, kind, path },
      });
      setPhase("done");
      setInfo(`${(r.result.bytesIn / 1e6).toFixed(1)} Mo → ${(r.result.bytesOut / 1e6).toFixed(2)} Mo (${r.result.format}), chiffré.`);
      onDone(r.song);
    } catch (e) {
      setPhase("error");
      setInfo(e instanceof Error ? e.message : "Erreur");
    }
  }

  const busy = phase === "upload" || phase === "process";

  return (
    <div
      className={`relative flex flex-col gap-3 rounded-[20px] border-2 border-dashed p-5 transition ${current ? "border-teal bg-teal/5" : "border-line bg-white"} ${busy ? "" : "hover:border-pink"}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f && !busy) void handle(f);
      }}
    >
      <div className="flex items-center gap-2">
        <Icon name={kind === "audio" ? "graphic_eq" : kind === "lyrics" ? "lyrics" : "piano"} className={current ? "text-teal" : "text-muted"} />
        <p className="font-bold">{label}</p>
      </div>
      <p className="min-h-[2.5em] text-xs break-all text-muted">{current ?? "Aucun fichier"}</p>

      {busy && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-sand">
            <div
              className={`h-full rounded-full bg-pink transition-[width] duration-200 ${phase === "process" ? "w-full animate-pulse" : ""}`}
              style={phase === "upload" ? { width: `${Math.round(progress * 100)}%` } : undefined}
            />
          </div>
          <p className="text-xs font-bold">{phase === "upload" ? `Envoi… ${Math.round(progress * 100)} %` : "Conversion et chiffrement…"}</p>
        </div>
      )}
      {info && <p className={`text-xs font-semibold ${phase === "error" ? "text-pink-deep" : "text-ink"}`}>{info}</p>}

      <div className="mt-auto flex gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-ink h-10 flex-1 px-4 text-sm disabled:opacity-50">
          {current ? "Remplacer" : "Déposer"}
        </button>
        {current && !busy && (
          <button type="button" onClick={() => confirm("Détacher ce fichier de la chanson ?") && onDetach()} className="grid size-10 place-items-center rounded-full bg-sand" aria-label="Détacher">
            <Icon name="link_off" size={20} />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handle(f);
        }}
      />
    </div>
  );
}
