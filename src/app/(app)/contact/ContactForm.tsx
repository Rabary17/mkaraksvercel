"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

const SUBJECTS = ["Proposer une chanson", "Problème de lecture", "Mon compte", "Partenariat", "Autre"];

export function ContactForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const startedAt = useRef(0);
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Durée mesurée ici : l'horloge du visiteur n'est pas celle du serveur.
        body: JSON.stringify({ ...Object.fromEntries(f), elapsedMs: Date.now() - startedAt.current }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Envoi impossible.");
      setState("sent");
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : "Envoi impossible.");
    }
  }

  if (state === "sent") {
    return (
      <div className="card anim-pop flex flex-col items-center justify-center gap-4 p-10 text-center">
        <span className="grid size-20 place-items-center rounded-full bg-teal text-white">
          <Icon name="check" size={44} />
        </span>
        <h2 className="h-display text-2xl">Message envoyé, misaotra !</h2>
        <p className="text-muted">On te répond à l’adresse indiquée, en général sous 48 h.</p>
        <button onClick={() => setState("idle")} className="btn-outline mt-2 h-12 px-6 text-base">
          Écrire un autre message
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5 p-6 md:p-8" noValidate={false}>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="c-name" className="field-label">Ton nom</label>
          <input id="c-name" name="name" required maxLength={100} autoComplete="name" className="field" />
        </div>
        <div>
          <label htmlFor="c-email" className="field-label">Ton e-mail</label>
          <input id="c-email" name="email" type="email" required maxLength={200} autoComplete="email" className="field" />
        </div>
      </div>
      <div>
        <label htmlFor="c-subject" className="field-label">Sujet</label>
        <select id="c-subject" name="subject" className="field appearance-none" defaultValue={SUBJECTS[0]}>
          {SUBJECTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="c-message" className="field-label">Message</label>
        <textarea id="c-message" name="message" required minLength={10} maxLength={5000} rows={6} className="field h-auto py-4" />
      </div>
      {/* Piège à robots : invisible pour un humain */}
      <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
        <label htmlFor="c-website">Ne pas remplir</label>
        <input id="c-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {error && (
        <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink-deep">
          {error}
        </p>
      )}
      <button type="submit" disabled={state === "sending"} className="btn-primary w-full">
        {state === "sending" ? (
          <span className="size-6 animate-spin rounded-full border-[3px] border-white/30 border-t-white" />
        ) : (
          <>
            <Icon name="send" size={22} /> Envoyer
          </>
        )}
      </button>
    </form>
  );
}
