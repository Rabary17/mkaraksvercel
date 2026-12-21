"use client";
import { useState } from "react";

type Status = "none" | "pending" | "granted" | "refused";

export function AuthorizationForm({ slug, token, status, respondent, respondedAt }: { slug: string; token: string; status: Status; respondent: string | null; respondedAt: number | null }) {
  const [current, setCurrent] = useState<Status>(status);
  const [who, setWho] = useState(respondent ?? "");
  const [note, setNote] = useState("");
  const [certify, setCertify] = useState(false);
  const [busy, setBusy] = useState<"granted" | "refused" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(status === "pending" || status === "none");
  const [done, setDone] = useState(false);

  async function send(decision: "granted" | "refused") {
    setBusy(decision);
    setError(null);
    try {
      const res = await fetch("/api/autorisation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, token, decision, name: who, note, certify }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; status?: Status };
      if (!res.ok) throw new Error(data.error ?? "Réponse impossible.");
      setCurrent(decision);
      setEditing(false);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réponse impossible.");
    } finally {
      setBusy(null);
    }
  }

  if (!editing) {
    return (
      <div className="space-y-4">
        <div className={`rounded-2xl px-5 py-4 font-bold ${current === "granted" ? "bg-teal/15" : "bg-pink/10 text-pink-deep"}`}>
          {done ? "Merci, votre réponse est enregistrée : " : "Réponse enregistrée : "}
          {current === "granted" ? "vous avez autorisé ces titres." : "vous avez refusé ces titres."}
          {!done && respondedAt && <span className="block text-sm font-semibold opacity-80">Le {new Date(respondedAt).toLocaleDateString("fr-FR")}{respondent ? ` par ${respondent}` : ""}.</span>}
        </div>
        <p className="text-sm text-muted">Votre réponse a été transmise à l’équipe Mkaraks. Vous pouvez la changer à tout moment avec ce même lien.</p>
        <button className="btn-outline h-11 px-5" onClick={() => setEditing(true)}>Changer ma réponse</button>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <div>
        <label className="field-label" htmlFor="who">Votre nom (artiste ou représentant)</label>
        <input id="who" value={who} onChange={(e) => setWho(e.target.value)} className="field" autoComplete="name" required />
      </div>
      <div>
        <label className="field-label" htmlFor="note">Un commentaire ? (facultatif)</label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} className="field h-auto py-3" />
      </div>
      <label className="flex items-start gap-3 text-[15px] font-semibold">
        <input type="checkbox" checked={certify} onChange={(e) => setCertify(e.target.checked)} className="mt-1 size-5 accent-pink" />
        <span>Je confirme être l’artiste, ou la personne habilitée à décider pour lui, et pouvoir donner cette autorisation. (Nécessaire pour autoriser.)</span>
      </label>
      {error && <div className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink-deep">{error}</div>}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy !== null || who.trim().length < 2 || !certify} onClick={() => send("granted")} className="btn-primary h-12 px-7 text-base disabled:opacity-50">
          {busy === "granted" ? "Envoi…" : "J’autorise"}
        </button>
        <button type="button" disabled={busy !== null || who.trim().length < 2} onClick={() => send("refused")} className="btn-outline h-12 px-7 text-base disabled:opacity-50">
          {busy === "refused" ? "Envoi…" : "Je refuse"}
        </button>
      </div>
    </form>
  );
}
