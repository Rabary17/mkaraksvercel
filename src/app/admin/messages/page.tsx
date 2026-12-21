"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Paged } from "@/components/ui/Paged";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";

interface Msg {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: number;
  read: boolean;
  mailStatus?: string;
}

interface GmailStatus {
  clientConfigured: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: number | null;
}

/** Envoi des e-mails : compte Gmail expéditeur connecté par OAuth (gmail.send). */
function GmailPanel() {
  const { data, reload } = useApi<GmailStatus>("/api/admin/gmail/status");
  const [test, setTest] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const flag = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("gmail") : null;
  if (!data) return null;

  async function sendTest() {
    setSending(true);
    setTest(null);
    try {
      const r = await api<{ to: string; via: string }>("/api/admin/gmail/status", { method: "POST" });
      setTest({ kind: "ok", text: `E-mail de test envoyé à ${r.to} (${r.via}).` });
    } catch (e) {
      setTest({ kind: "error", text: e instanceof Error ? e.message : "Échec" });
    } finally {
      setSending(false);
      void reload();
    }
  }

  return (
    <section className="card mb-6 space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Icon name="forward_to_inbox" className={data.connected ? "text-teal" : "text-muted"} />
          <div>
            <p className="font-bold">Envoi des e-mails (API Gmail)</p>
            <p className="text-sm text-muted">
              {!data.clientConfigured
                ? "GMAIL_CLIENT_ID et GMAIL_CLIENT_SECRET manquent dans Vercel."
                : data.connected
                  ? `Connecté : ${data.email ?? "compte Gmail"}`
                  : "Aucun compte expéditeur connecté : les messages ne partent pas par e-mail."}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {data.clientConfigured && (
            <a href="/api/admin/gmail/connect" className={data.connected ? "btn-outline h-11 px-5 text-sm" : "btn-primary h-11 px-5 text-sm"}>
              {data.connected ? "Reconnecter" : "Connecter mkaraks.com@gmail.com"}
            </a>
          )}
          {data.connected && (
            <button onClick={sendTest} disabled={sending} className="btn-ink h-11 px-5 text-sm">
              {sending ? "Envoi…" : "E-mail de test"}
            </button>
          )}
        </div>
      </div>
      {flag === "ok" && <Notice kind="ok">Compte Gmail connecté.</Notice>}
      {flag && flag !== "ok" && <Notice kind="error">Connexion Gmail non aboutie ({flag}). Réessaie.</Notice>}
      {test && <Notice kind={test.kind}>{test.text}</Notice>}
    </section>
  );
}

export default function MessagesAdmin() {
  const { data, error, setData } = useApi<{ messages: Msg[] }>("/api/admin/messages");
  const [open, setOpen] = useState<string | null>(null);

  async function markRead(m: Msg, read = true) {
    await api("/api/admin/messages", { method: "PATCH", json: { id: m.id, read } });
    setData((d) => (d ? { messages: d.messages.map((x) => (x.id === m.id ? { ...x, read } : x)) } : d));
  }

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Spinner />;

  return (
    <div>
      <PageTitle title="Messages" sub="Formulaire de contact. Chaque message est aussi envoyé par e-mail ; il reste ici même si l’envoi échoue." />
      <GmailPanel />
      {data.messages.length === 0 && <p className="card p-8 text-center text-muted">Aucun message pour l’instant.</p>}
      <Paged items={data.messages} size={15} showTotal={data.messages.length > 15}>
        {(page) => (
          <ul className="space-y-3">
            {page.map((m) => (
              <li key={m.id} className={`card overflow-hidden ${m.read ? "" : "ring-2 ring-pink"}`}>
                <button
                  onClick={() => {
                    setOpen(open === m.id ? null : m.id);
                    if (!m.read) void markRead(m);
                  }}
                  className="flex w-full items-center gap-4 p-4 text-left"
                >
                  <span className={`size-2.5 shrink-0 rounded-full ${m.read ? "bg-transparent" : "bg-pink"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{m.subject}</span>
                    <span className="block truncate text-sm text-muted">{m.name} · {m.email}</span>
                  </span>
                  <span className="hidden text-sm whitespace-nowrap text-muted sm:block">{fmtDate(m.createdAt)}</span>
                  {m.mailStatus?.startsWith("error") && <Icon name="error" className="text-pink" />}
                </button>
                {open === m.id && (
                  <div className="space-y-4 border-t border-sand p-5">
                    <p className="whitespace-pre-wrap">{m.message}</p>
                    {m.mailStatus?.startsWith("error") && <Notice kind="error">E-mail non envoyé : {m.mailStatus.slice(6)}</Notice>}
                    <div className="flex gap-2">
                      <a href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}`} className="btn-ink h-11 px-5 text-sm">
                        <Icon name="reply" size={18} /> Répondre
                      </a>
                      <button onClick={() => markRead(m, false)} className="btn-outline h-11 px-5 text-sm">Marquer non lu</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Paged>
    </div>
  );
}
