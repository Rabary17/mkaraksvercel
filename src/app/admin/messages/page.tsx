"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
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
      <ul className="space-y-3">
        {data.messages.map((m) => (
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
        {data.messages.length === 0 && <li className="card p-8 text-center text-muted">Aucun message pour l’instant.</li>}
      </ul>
    </div>
  );
}
