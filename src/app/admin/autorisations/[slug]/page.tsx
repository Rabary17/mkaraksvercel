"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AuthBadge, type AuthStatus } from "@/components/admin/AuthStatus";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";
import { Icon } from "@/components/ui/Icon";
import { requestSubject, requestText } from "@/lib/artist-auth-text";

interface Auth {
  email: string | null;
  status: AuthStatus;
  songs: { id: number; title: string }[];
  requestedAt: number | null;
  lastSentAt: number | null;
  sentCount: number;
  respondedAt: number | null;
  respondent: string | null;
  note: string | null;
  history: { at: number; type: string; text?: string }[];
}
interface Resp {
  artist: { slug: string; name: string };
  songs: { id: number; title: string; jouable: boolean }[];
  auth: Auth | null;
  link: string | null;
}

const EVENT_LABEL: Record<string, string> = { email: "Demande envoyée par e-mail", lien: "Lien préparé", granted: "A autorisé", refused: "A refusé" };

export default function ArtistAuthPage() {
  const slug = useParams<{ slug: string }>()?.slug ?? "";
  const { data, error, setData } = useApi<Resp>(slug ? `/api/admin/autorisations?slug=${encodeURIComponent(slug)}` : null);
  const [email, setEmail] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEmail(data.auth?.email ?? "");
    setPicked(new Set(data.auth?.songs.length ? data.auth.songs.map((s) => s.id) : data.songs.map((s) => s.id)));
    // Réinitialise seulement au chargement de l'artiste (pas à chaque enregistrement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.artist.slug]);

  const titles = useMemo(() => (data ? data.songs.filter((s) => picked.has(s.id)).map((s) => s.title) : []), [data, picked]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Spinner />;
  const { artist, songs, auth, link } = data;
  const status: AuthStatus = auth?.status ?? "none";

  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function saveEmail() {
    setBusy("email");
    setNotice(null);
    try {
      const r = await api<{ auth: Auth }>("/api/admin/autorisations", { method: "PATCH", json: { slug, email } });
      setData({ ...data!, auth: r.auth });
      setNotice({ kind: "ok", text: email.trim() ? "Adresse enregistrée." : "Adresse effacée." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Erreur" });
    } finally {
      setBusy(null);
    }
  }

  async function request(channel: "email" | "lien") {
    if (channel === "email" && !window.confirm(`Envoyer maintenant la demande d’autorisation à ${email.trim()} ?\n\n${picked.size} titre(s) concerné(s).`)) return;
    setBusy(channel);
    setNotice(null);
    try {
      const r = await api<{ auth: Auth; link: string }>("/api/admin/autorisations", { method: "POST", json: { slug, songIds: [...picked], channel, message } });
      setData({ ...data!, auth: r.auth, link: r.link });
      setNotice({ kind: "ok", text: channel === "email" ? `Demande envoyée à ${email.trim()}.` : "Lien prêt : copie-le et envoie-le à l’artiste." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Erreur" });
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copie ce lien :", link);
    }
  }

  const canMail = Boolean(email.trim()) && picked.size > 0 && email.trim().toLowerCase() === (auth?.email ?? "");

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={artist.name} sub="Autorisation d’ajouter ses chansons à la liste des morceaux jouables">
        <div className="flex items-center gap-3">
          <AuthBadge status={status} />
          <Link href="/admin/autorisations" className="btn-outline h-11 px-5">
            <Icon name="arrow_back" size={20} /> Retour
          </Link>
        </div>
      </PageTitle>

      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}

      {auth && status !== "none" && (
        <section className="card space-y-3 p-6">
          <h2 className="h-section">Suivi</h2>
          <p>
            {status === "pending" && <>Demande faite le <strong>{fmtDate(auth.requestedAt)}</strong>{auth.sentCount > 1 ? ` (${auth.sentCount} envois)` : ""} — pas encore de réponse.</>}
            {status !== "pending" && <><strong>{auth.respondent}</strong> a {status === "granted" ? "autorisé" : "refusé"} le {fmtDate(auth.respondedAt)}.</>}
          </p>
          {auth.note && <p className="rounded-2xl bg-sand px-4 py-3 italic">« {auth.note} »</p>}
          {status === "refused" && <p className="text-sm font-semibold text-pink-deep">Rien n’est retiré automatiquement : si tu dois retirer ses titres, fais-le depuis la liste des karaokés.</p>}
          <ul className="space-y-1 text-sm text-muted">
            {[...auth.history].reverse().map((h, i) => (
              <li key={i}>{fmtDate(h.at)} · {EVENT_LABEL[h.type] ?? h.type}{h.text ? ` (${h.text})` : ""}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-4 p-6">
        <h2 className="h-section">Nouvelle demande</h2>

        <div>
          <label className="field-label" htmlFor="mail">Adresse e-mail de l’artiste</label>
          <div className="flex gap-2">
            <input id="mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" placeholder="artiste@exemple.com" />
            <button onClick={saveEmail} disabled={busy !== null || email.trim().toLowerCase() === (auth?.email ?? "")} className="btn-outline h-[52px] shrink-0 px-5 disabled:opacity-50">
              {busy === "email" ? "…" : "Enregistrer"}
            </button>
          </div>
          <p className="mt-1 text-sm text-muted">Pas d’e-mail ? Prépare un lien et envoie-le par WhatsApp, Messenger ou SMS.</p>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="field-label !mb-0">Titres concernés ({picked.size}/{songs.length})</span>
            <span className="flex gap-3 text-sm font-bold text-pink">
              <button type="button" onClick={() => setPicked(new Set(songs.map((s) => s.id)))}>Tout</button>
              <button type="button" onClick={() => setPicked(new Set())}>Aucun</button>
            </span>
          </div>
          {songs.length === 0 ? (
            <Notice>Cet artiste n’a aucun titre au catalogue.</Notice>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-auto rounded-2xl bg-sand/60 p-3">
              {songs.map((s) => (
                <li key={s.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-white">
                    <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} className="size-5 accent-pink" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{s.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${s.jouable ? "bg-teal text-white" : "bg-white"}`}>{s.jouable ? "Jouable" : "Pas encore jouable"}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label className="field-label" htmlFor="msg">Message personnel (facultatif, ajouté après « Bonjour »)</label>
          <textarea id="msg" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={2000} className="field h-auto py-3" placeholder="Ex. : Nous avons beaucoup d’admiration pour votre travail…" />
        </div>

        <details className="rounded-2xl bg-sand/60 px-4 py-3">
          <summary className="cursor-pointer font-bold">Voir le message qui sera envoyé</summary>
          <p className="mt-3 text-sm font-bold">Objet : {requestSubject(artist.name)}</p>
          <pre className="mt-2 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">{requestText({ artistName: artist.name, titles: titles.length ? titles : ["(aucun titre choisi)"], link: "https://mkaraks.com/autorisation/…", message })}</pre>
        </details>

        <div className="flex flex-wrap gap-3">
          <button onClick={() => request("email")} disabled={busy !== null || !canMail} className="btn-primary h-12 px-6 text-base disabled:opacity-50" title={canMail ? "" : "Enregistre d’abord l’adresse e-mail et choisis au moins un titre"}>
            <Icon name="send" size={20} /> {busy === "email" ? "Envoi…" : status === "pending" ? "Renvoyer la demande par e-mail" : "Envoyer la demande par e-mail"}
          </button>
          <button onClick={() => request("lien")} disabled={busy !== null || picked.size === 0} className="btn-outline h-12 px-6 text-base disabled:opacity-50">
            <Icon name="link" size={20} /> {busy === "lien" ? "…" : "Préparer un lien à partager"}
          </button>
        </div>
        <p className="text-sm text-muted">Rien n’est envoyé tant que tu n’as pas cliqué sur un de ces boutons. L’e-mail part au nom de Mkaraks ; ses réponses arrivent sur ton adresse de contact.</p>

        {link && (
          <div className="space-y-2 rounded-2xl bg-ink p-4 text-white">
            <p className="text-sm font-bold opacity-80">Lien personnel de l’artiste (garde-le privé : il permet de répondre à sa place)</p>
            <div className="flex gap-2">
              <input readOnly value={link} className="h-11 min-w-0 flex-1 rounded-xl bg-white/10 px-3 text-sm" onFocus={(e) => e.currentTarget.select()} />
              <button onClick={copy} className="h-11 shrink-0 rounded-xl bg-pink px-4 font-bold">{copied ? "Copié ✓" : "Copier"}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
