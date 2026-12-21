"use client";
import { useEffect, useMemo, useState } from "react";
import { Paged } from "@/components/ui/Paged";
import { Icon } from "@/components/ui/Icon";
import { Notice, PageTitle, Spinner, api, fmtDate, useApi } from "@/components/admin/ui";
import { AUTH_LABEL, type AuthStatus, CONTEST, type ContestDoc, type Phase, type Proposal, type Timeline, type VoteDoc, phaseAt } from "@/lib/contest-rules";
import { PHASE_LABEL, fmtWhen } from "@/components/contest/useContest";
import type { SongLite } from "@/lib/library-types";

type Row = ContestDoc & { ranking: { key: string; rank: number; winner: boolean }[] };
interface Data {
  now: number;
  current: Timeline;
  rules: typeof CONTEST;
  contests: Row[];
}

const day = (t: number) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Indian/Antananarivo" });

/** Lettre type de demande d'autorisation, à envoyer à l'artiste ou à son représentant. */
const letter = (p: Proposal, releaseAt: number) => `Objet : demande d’autorisation — version karaoké de « ${p.title} »

Bonjour,

Je vous écris au nom de Mkaraks (mkaraks.com), le site de karaoké malagasy.

Cette semaine, notre communauté a voté pour que « ${p.title} » (${p.artist}) fasse partie des ${CONTEST.winners} chansons mises en karaoké. Avant tout travail sur ce titre, nous souhaitons obtenir votre autorisation formelle.

Concrètement, nous vous demandons l’autorisation de :
- réaliser une version instrumentale de « ${p.title} » ;
- afficher les paroles synchronisées dans notre lecteur ;
- proposer ce karaoké aux membres de mkaraks.com, avec le nom de l’artiste clairement indiqué.

La mise en ligne est prévue le ${day(releaseAt)}. Sans réponse favorable de votre part, la chanson ne sera pas traitée. Vous pourrez aussi demander son retrait à tout moment.

Pouvez-vous nous confirmer votre accord par retour de mail ? Nous restons à votre disposition pour toute condition ou précision.

Bien cordialement,
L’équipe Mkaraks
mkaraks.com@gmail.com`;

export default function ContestAdmin() {
  const { data, error, reload } = useApi<Data>("/api/admin/contest");
  const [selected, setSelected] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [votes, setVotes] = useState<VoteDoc[] | null>(null);

  const weeks = useMemo(() => {
    if (!data) return [];
    const list: (Row | (Timeline & { missing: true }))[] = [...data.contests];
    if (!data.contests.some((c) => c.id === data.current.id)) list.unshift({ ...data.current, missing: true });
    return list;
  }, [data]);
  useEffect(() => {
    if (data && !selected) setSelected(data.current.id);
  }, [data, selected]);
  useEffect(() => setVotes(null), [selected]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Spinner />;

  const week = weeks.find((w) => w.id === selected);
  const doc = week && !("missing" in week) ? week : null;
  const act = async (action: Record<string, unknown>, ok: string) => {
    try {
      await api("/api/admin/contest", { method: "POST", json: { id: selected, action } });
      setMsg({ kind: "ok", text: ok });
      await reload();
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Erreur" });
    }
  };
  const activeCount = doc ? doc.proposals.filter((p) => !p.removed).length : 0;
  const phase: Phase | null = week ? phaseAt(data.now, week, activeCount) : null;
  const isCurrent = selected === data.current.id;
  const rankOf = (key: string) => doc?.ranking.find((r) => r.key === key);
  const sorted = doc ? [...doc.proposals].sort((a, b) => (rankOf(a.key)?.rank ?? 99) - (rankOf(b.key)?.rank ?? 99) || a.at - b.at) : [];
  const titleOf = (key: string) => doc?.proposals.find((p) => p.key === key)?.title ?? key;

  return (
    <div>
      <PageTitle
        title="Vote de la semaine"
        sub={`Propositions ${fmtWhen(data.current.openAt)} → ${fmtWhen(data.current.voteAt)} (${data.rules.maxProposals} max) · vote jusqu’à ${fmtWhen(data.current.closeAt)} · ${data.rules.winners} retenues · sortie ${fmtWhen(data.current.releaseAt)}. Heure de Madagascar.`}
      />

      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {weeks.map((w) => (
          <button key={w.id} onClick={() => setSelected(w.id)} className={`shrink-0 rounded-2xl px-4 py-3 text-left transition ${selected === w.id ? "bg-ink text-white" : "bg-white hover:bg-sand"}`}>
            <span className="block text-xs font-extrabold tracking-wider opacity-70">{w.id === data.current.id ? "EN COURS" : w.id}</span>
            <span className="block font-bold">Sortie du {day(w.releaseAt)}</span>
            <span className="block text-xs opacity-70">
              {"missing" in w ? "aucune proposition" : `${w.proposals.filter((p) => !p.removed).length} chansons · ${w.voters} votants`}
            </span>
          </button>
        ))}
      </div>

      {msg && <div className="mb-4"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {week && (
        <p className="mb-4 font-bold">
          {isCurrent && phase ? `Phase actuelle : ${PHASE_LABEL[phase]}. ` : "Semaine terminée. "}
          <span className="font-normal text-muted">
            Ouverture {fmtDate(week.openAt)} · vote {fmtDate(week.voteAt)} · clôture {fmtDate(week.closeAt)} · sortie {fmtDate(week.releaseAt)} (heure de cet ordinateur)
          </span>
        </p>
      )}

      {!doc ? (
        <Notice>Aucune proposition pour cette semaine. La fiche est créée à la première proposition d’un membre.</Notice>
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="h-section">Propositions et classement</h2>
              <button onClick={() => act({ type: "publish" }, "Programmé dans « Les 5 de la semaine » : visible sur l’accueil vendredi à 7 h.")} className="btn-primary h-11 px-5">
                <Icon name="event_available" size={20} /> Programmer la sortie du vendredi
              </button>
            </div>
            <ul className="space-y-3">
              {sorted.map((p) => (
                <ProposalCard key={p.key} p={p} rank={rankOf(p.key)} releaseAt={doc.releaseAt} afterVote={data.now >= doc.closeAt} act={act} />
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="h-section">Bulletins de vote</h2>
            {!votes ? (
              <button
                className="btn-outline inline-flex h-11 items-center px-5"
                onClick={async () => setVotes((await api<{ votes: VoteDoc[] }>(`/api/admin/contest?votes=${selected}`).catch(() => ({ votes: [] }))).votes)}
              >
                Afficher les {doc.voters} votants
              </button>
            ) : (
              <>
                {votes.length === 0 && <p className="rounded-[20px] bg-white px-4 py-4 text-sm text-muted">Aucun vote.</p>}
                <Paged items={votes} size={25} pageKey="votes" showTotal={votes.length > 25}>
                  {(page) => (
                  <div className="overflow-x-auto rounded-[20px] bg-white">
                    <table className="w-full text-left text-sm">
                      <thead className="text-muted"><tr><th className="px-4 py-3">Membre</th><th className="px-4 py-3">Voix</th><th className="px-4 py-3">Premier vote</th><th className="px-4 py-3">Dernier changement</th></tr></thead>
                      <tbody className="divide-y divide-sand">
                        {page.map((v) => (
                          <tr key={v.uid}>
                            <td className="px-4 py-2.5"><span className="font-bold">{v.name}</span><br /><span className="text-muted">{v.email}</span></td>
                            <td className="px-4 py-2.5">{v.keys.length ? v.keys.map(titleOf).join(" · ") : "— (voix retirées)"}</td>
                            <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(v.createdAt)}</td>
                            <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(v.updatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  )}
                </Paged>
              </>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="h-section">Journal</h2>
            <Paged items={[...doc.log].reverse()} size={20} pageKey="journal" showTotal={doc.log.length > 20}>
              {(page) => (
                <ol className="divide-y divide-sand rounded-[20px] bg-white text-sm">
                  {page.map((l, i) => (
                    <li key={i} className="flex flex-wrap gap-x-4 px-4 py-2.5">
                      <span className="w-40 shrink-0 text-muted">{fmtDate(l.at)}</span>
                      <span className="min-w-0 flex-1">{l.text}</span>
                      <span className="text-muted">{l.by}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Paged>
          </section>
        </div>
      )}
    </div>
  );
}

function ProposalCard({ p, rank, releaseAt, afterVote, act }: {
  p: Proposal;
  rank?: { rank: number; winner: boolean };
  releaseAt: number;
  afterVote: boolean;
  act: (action: Record<string, unknown>, ok: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<AuthStatus>(p.auth.status);
  const [contact, setContact] = useState(p.auth.contact ?? "");
  const [note, setNote] = useState(p.auth.note ?? "");
  const [reason, setReason] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<SongLite[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setStatus(p.auth.status);
    setContact(p.auth.contact ?? "");
    setNote(p.auth.note ?? "");
  }, [p.auth.status, p.auth.contact, p.auth.note]);
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(async () => {
      const r = await api<{ songs: SongLite[] }>(`/api/admin/songs?jouable=1&q=${encodeURIComponent(q.trim())}`).catch(() => ({ songs: [] }));
      setFound(r.songs.slice(0, 6));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const winner = afterVote && rank?.winner;
  const text = letter(p, releaseAt);
  const mail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.trim()) ? contact.trim() : null;

  return (
    <li className={`space-y-3 rounded-[20px] bg-white p-4 ${p.removed ? "opacity-60" : ""} ${winner ? "ring-2 ring-pink" : ""}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full font-extrabold ${winner ? "bg-pink text-white" : "bg-sand"}`}>{p.removed ? "–" : (rank?.rank ?? "?")}</span>
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-extrabold">
            {p.title} <span className="font-normal text-muted">— {p.artist}</span>
            {winner && <span className="ml-2 rounded-full bg-pink px-2 py-0.5 text-xs font-bold text-white">RETENUE</span>}
            {p.songId && p.url && <a href={p.url} target="_blank" rel="noreferrer" className="ml-2 text-sm font-bold text-pink">paroles n° {p.songId}</a>}
          </p>
          <p className="text-sm text-muted">
            Proposée par {p.by.name} ({p.by.email || "sans e-mail"}) le {fmtDate(p.at)} · <strong className="text-ink">{p.votes} voix</strong>
          </p>
          {p.removed && <p className="text-sm font-semibold text-pink-deep">Retirée le {fmtDate(p.removed.at)} par {p.removed.by} : {p.removed.reason}</p>}
        </div>
        {p.removed ? (
          <button onClick={() => act({ type: "restore", key: p.key }, "Proposition rétablie.")} className="btn-outline inline-flex h-10 items-center px-4 text-sm">Rétablir</button>
        ) : (
          <span className="flex items-center gap-2">
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motif du retrait" className="field h-10 w-44 text-sm" />
            <button onClick={() => act({ type: "remove", key: p.key, reason }, "Proposition retirée (elle reste dans l’historique).")} className="btn-outline inline-flex h-10 items-center px-4 text-sm">Retirer</button>
          </span>
        )}
      </div>

      {!p.removed && (
        <div className="grid gap-3 border-t border-sand pt-3 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-bold">Autorisation de l’artiste</p>
            <div className="flex flex-wrap gap-2">
              <select value={status} onChange={(e) => setStatus(e.target.value as AuthStatus)} className="field h-10 w-auto text-sm">
                {(Object.keys(AUTH_LABEL) as AuthStatus[]).map((s) => <option key={s} value={s}>{AUTH_LABEL[s]}</option>)}
              </select>
              <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact (e-mail, téléphone, manager)" className="field h-10 min-w-48 flex-1 text-sm" />
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (réponse, conditions…)" className="field h-10 text-sm" />
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => act({ type: "auth", key: p.key, status, contact, note }, "Autorisation mise à jour.")} className="btn-primary h-10 px-4 text-sm">Enregistrer</button>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(text).catch(() => {});
                  setCopied(true);
                }}
                className="btn-outline inline-flex h-10 items-center px-4 text-sm"
              >
                {copied ? "Lettre copiée" : "Copier la lettre de demande"}
              </button>
              {mail && (
                <a className="text-sm font-bold text-pink" href={`mailto:${mail}?subject=${encodeURIComponent(`Demande d’autorisation — « ${p.title} »`)}&body=${encodeURIComponent(text.split("\n").slice(2).join("\n"))}`}>
                  Ouvrir dans ma messagerie
                </a>
              )}
            </div>
            <p className="text-xs text-muted">
              {p.auth.sentAt ? `Demandée le ${fmtDate(p.auth.sentAt)}. ` : ""}
              {p.auth.answeredAt ? `Réponse le ${fmtDate(p.auth.answeredAt)}. ` : ""}
              {p.auth.by ? `Dernière mise à jour : ${p.auth.by}.` : ""}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-bold">Karaoké publié</p>
            {p.released ? (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <a href={p.released.url} target="_blank" rel="noreferrer" className="font-bold text-pink">{p.released.title} — {p.released.artist} (n° {p.released.songId})</a>
                <button onClick={() => act({ type: "link", key: p.key }, "Karaoké dissocié.")} className="text-muted underline">dissocier</button>
              </p>
            ) : (
              <>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Une fois le karaoké ajouté, cherche-le ici…" className="field h-10 text-sm" />
                {found.length > 0 && (
                  <ul className="divide-y divide-sand rounded-2xl bg-cream text-sm">
                    {found.map((s) => (
                      <li key={s.songId}>
                        <button className="block w-full px-3 py-2 text-left hover:bg-sand" onClick={() => { setQ(""); void act({ type: "link", key: p.key, songId: s.songId }, "Karaoké associé."); }}>
                          <strong>{s.title}</strong> — {s.artist}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
