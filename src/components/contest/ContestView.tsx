"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { track } from "@/lib/client/analytics";
import { Loader } from "@/components/ui/Loader";
import { LoginNeeded } from "@/components/library/LoginNeeded";
import { AUTH_LABEL, CONTEST, type PublicProposal } from "@/lib/contest-rules";
import { PHASE_LABEL, fmtLeft, fmtWhen, useContest } from "@/components/contest/useContest";

interface Suggestion {
  songId: number;
  title: string;
  artist: string;
}

async function send(url: string, method: string, json: unknown) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
  const j = (await r.json().catch(() => ({}))) as { error?: string; keys?: string[] };
  if (!r.ok) throw new Error(j.error ?? "Erreur");
  return j;
}

export function ContestView() {
  const c = useContest();
  const { data, phase, now, mine } = c;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data || !phase) return c.error ? <p className="card p-6 text-muted">{c.error}</p> : <Loader />;

  const list = data.proposals;
  const empty = list.length === 0 && phase !== "proposals";
  const steps = [
    { on: phase === "proposals" || phase === "full", label: "Propositions", when: `${fmtWhen(data.openAt)} → ${fmtWhen(data.voteAt)}` },
    { on: phase === "voting", label: "Vote", when: `${fmtWhen(data.voteAt)} → ${fmtWhen(data.closeAt)}` },
    { on: phase === "preparing", label: "Résultats", when: `${fmtWhen(data.closeAt)}` },
    { on: phase === "released", label: "Sortie", when: fmtWhen(data.releaseAt) },
  ];
  const next = { proposals: data.voteAt, full: data.voteAt, voting: data.closeAt, preparing: data.releaseAt, released: data.nextOpenAt }[phase];
  const nextLabel = { proposals: "Fin des propositions", full: "Début du vote", voting: "Fin du vote", preparing: "Sortie", released: "Prochaines propositions" }[phase];

  async function toggle(key: string) {
    if (busy) return;
    const has = mine.keys.includes(key);
    if (!has && mine.keys.length >= CONTEST.maxVotes) return setMsg({ ok: false, text: `Tu as déjà donné tes ${CONTEST.maxVotes} voix. Retires-en une pour changer.` });
    const keys = has ? mine.keys.filter((k) => k !== key) : [...mine.keys, key];
    setBusy(true);
    try {
      const r = await send("/api/contest/vote", "PUT", { keys });
      const voted = list.find((x) => x.key === key);
      track("contest_vote", { action: has ? "remove" : "add", proposal: voted ? `${voted.title} — ${voted.artist}`.slice(0, 100) : key, week: data!.id });
      c.setMine({ ...mine, keys: r.keys ?? keys });
      setMsg({ ok: true, text: has ? "Voix retirée." : "Voix enregistrée." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Erreur" });
    } finally {
      setBusy(false);
      void c.reload();
    }
  }

  const winners = list.filter((p) => p.winner);
  const others = list.filter((p) => !p.winner);
  const afterVote = phase === "preparing" || phase === "released";

  return (
    <div className="space-y-6 md:space-y-8">
      <header className="space-y-2">
        <p className="text-xs font-extrabold tracking-[0.2em] text-pink">{empty ? "PAS DE LISTE CETTE SEMAINE" : PHASE_LABEL[phase].toUpperCase()}</p>
        <h1 className="h-display text-[32px] md:text-5xl">Le vote de la semaine</h1>
        <p className="max-w-2xl text-muted">
          Chaque semaine, vous proposez {CONTEST.maxProposals} chansons, vous votez, et les {CONTEST.winners} préférées sortent en karaoké le vendredi.
        </p>
      </header>

      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label} className={`rounded-2xl p-4 ${s.on && !empty ? "bg-ink text-white" : "bg-white"}`}>
            <span className={`text-xs font-extrabold tracking-wider ${s.on && !empty ? "text-yellow" : "text-muted"}`}>ÉTAPE {i + 1}</span>
            <span className="block font-extrabold">{s.label}</span>
            <span className={`block text-sm ${s.on && !empty ? "text-white/75" : "text-muted"}`}>{s.when}</span>
          </li>
        ))}
      </ol>
      <p className="flex flex-wrap items-center gap-2 font-bold">
        <Icon name="schedule" size={20} className="text-pink" />
        {nextLabel} : {fmtWhen(next)} <span className="font-normal text-muted">(dans {fmtLeft(next - now)}, heure de Madagascar)</span>
      </p>

      {msg && <p role="status" className={`rounded-2xl px-4 py-3 font-semibold ${msg.ok ? "bg-teal/15" : "bg-pink/10 text-pink-deep"}`}>{msg.text}</p>}

      {phase === "proposals" &&
        (c.loggedIn === false ? (
          <LoginNeeded icon="how_to_vote" text="Connecte-toi pour proposer une chanson et voter." />
        ) : mine.proposed.length >= CONTEST.proposalsPerUser ? (
          <p className="card p-5 font-semibold">Ta proposition est dans la liste. Reviens {fmtWhen(data.voteAt)} pour voter !</p>
        ) : c.loggedIn ? (
          <ProposeForm
            onDone={async (text) => {
              setMsg({ ok: true, text });
              await Promise.all([c.reload(), c.reloadMine()]);
            }}
          />
        ) : null)}
      {phase === "full" && <p className="card p-5 font-semibold">La liste est complète. Le vote ouvre {fmtWhen(data.voteAt)}.</p>}
      {phase === "voting" && c.loggedIn === false && <LoginNeeded icon="how_to_vote" text="Connecte-toi pour voter." />}
      {phase === "voting" && c.loggedIn && (
        <p className="card p-5 font-semibold">
          {mine.keys.length}/{CONTEST.maxVotes} voix utilisées. Tu peux changer d’avis jusqu’à {fmtWhen(data.closeAt)}.
        </p>
      )}

      {empty ? (
        <p className="card p-6 text-muted">Aucune chanson n’a été proposée cette semaine. Rendez-vous {fmtWhen(data.nextOpenAt)} pour la prochaine liste.</p>
      ) : afterVote ? (
        <>
          <section className="space-y-3">
            <h2 className="h-section md:text-2xl">Les {winners.length} gagnantes</h2>
            <ul className="space-y-2">{winners.map((p, i) => <Row key={p.key} p={p} place={i + 1} result released={phase === "released"} />)}</ul>
            <p className="text-sm text-muted">Avant chaque sortie, nous demandons l’autorisation de l’artiste. En cas de refus, la chanson suivante du classement prend sa place.</p>
          </section>
          {others.length > 0 && (
            <section className="space-y-3">
              <h2 className="h-section">Les autres propositions</h2>
              <ul className="space-y-2">{others.map((p) => <Row key={p.key} p={p} result />)}</ul>
            </section>
          )}
        </>
      ) : (
        <section className="space-y-3">
          <h2 className="h-section md:text-2xl">
            {phase === "voting" ? "Les chansons en lice" : `La liste : ${list.length}/${CONTEST.maxProposals}`}
          </h2>
          {list.length === 0 && <p className="card p-6 text-muted">Personne n’a encore proposé. Lance la liste !</p>}
          <ul className="space-y-2">
            {list.map((p) => (
              <Row key={p.key} p={p} showVotes={phase === "voting"}>
                {phase === "voting" && c.loggedIn && (
                  <button
                    onClick={() => toggle(p.key)}
                    disabled={busy}
                    aria-pressed={mine.keys.includes(p.key)}
                    className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 font-bold transition disabled:opacity-60 ${mine.keys.includes(p.key) ? "bg-pink text-white" : "bg-sand hover:bg-line"}`}
                  >
                    <Icon name="favorite" filled={mine.keys.includes(p.key)} size={20} /> {mine.keys.includes(p.key) ? "Voté" : "Voter"}
                  </button>
                )}
              </Row>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-2 p-5 text-sm text-muted md:p-6">
        <h2 className="h-section text-ink">Les règles</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Il faut un compte Mkaraks pour proposer et pour voter.</li>
          <li>Une proposition par personne et par semaine. La liste ferme dès qu’elle compte {CONTEST.maxProposals} chansons.</li>
          <li>{CONTEST.maxVotes} voix par personne, une seule par chanson, modifiables jusqu’à la clôture.</li>
          <li>Les {CONTEST.winners} chansons les plus votées sont retenues ; à égalité, la première proposée l’emporte.</li>
          <li>Chaque chanson retenue fait l’objet d’une demande d’autorisation auprès de l’artiste avant d’être produite.</li>
          <li>Une proposition déplacée ou déjà disponible peut être retirée par l’équipe.</li>
        </ul>
      </section>
    </div>
  );
}

function Row({ p, place, showVotes, result, released, children }: { p: PublicProposal; place?: number; showVotes?: boolean; result?: boolean; released?: boolean; children?: React.ReactNode }) {
  const badge = result && p.auth !== "todo" ? AUTH_LABEL[p.auth] : null;
  return (
    <li className={`flex flex-wrap items-center gap-3 rounded-[20px] p-3 md:p-4 ${place ? "bg-ink text-white" : "bg-white"}`}>
      {place && <span className="font-display w-9 text-center text-3xl font-extrabold text-yellow tabular-nums">{place}</span>}
      <span className="min-w-0 flex-1 basis-40">
        <span className="block leading-tight font-extrabold">{p.title}</span>
        <span className={`block text-sm ${place ? "text-white/70" : "text-muted"}`}>
          {p.artist} · proposée par {p.by}
        </span>
        {badge && (
          <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${p.auth === "granted" ? "bg-teal text-ink" : p.auth === "refused" ? "bg-pink/15 text-pink-deep" : "bg-yellow text-ink"}`}>
            <Icon name={p.auth === "granted" ? "verified" : p.auth === "refused" ? "block" : "mail"} size={14} /> {badge}
          </span>
        )}
      </span>
      {(showVotes || result) && (
        <span className={`shrink-0 text-sm font-bold tabular-nums ${place ? "text-white/80" : "text-muted"}`}>
          {p.votes} voix
        </span>
      )}
      {released && p.released && (
        <Link href={p.released.url} className="btn-primary h-11 shrink-0 px-5">
          <Icon name="mic" filled size={20} /> Chanter
        </Link>
      )}
      {released && place && !p.released && <span className="shrink-0 text-sm text-white/70">Bientôt disponible</span>}
      {children}
    </li>
  );
}

function ProposeForm({ onDone }: { onDone: (text: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [found, setFound] = useState<Suggestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Suggestions tirées du catalogue de paroles : évite les fautes et les doublons.
  useEffect(() => {
    if (picked || title.trim().length < 2) return setFound([]);
    const t = window.setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(title.trim())}`);
        const j = (await r.json()) as { songs?: Suggestion[] };
        setFound((j.songs ?? []).slice(0, 6));
      } catch {
        setFound([]);
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [title, picked]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send("/api/contest/propose", "POST", picked ? { songId: picked.songId, title: picked.title, artist: picked.artist } : { title, artist });
      track("contest_propose", { proposal: `${picked?.title ?? title} — ${picked?.artist ?? artist}`.slice(0, 100), ...(picked ? { content_type: "song", content_id: String(picked.songId) } : {}) });
      await onDone("Proposition enregistrée. Merci !");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-5 md:p-6">
      <h2 className="h-section">Propose ta chanson</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="relative">
          <label htmlFor="p-title" className="mb-1 block text-sm font-bold">Titre</label>
          <input
            id="p-title" className="field" required minLength={2} maxLength={80} autoComplete="off" value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setPicked(null);
            }}
          />
          {found.length > 0 && (
            <ul className="no-list-anim absolute inset-x-0 top-full z-20 mt-1 max-h-72 divide-y divide-sand overflow-y-auto rounded-2xl bg-white shadow-xl">
              {found.map((s) => (
                <li key={s.songId}>
                  <button
                    type="button" className="block w-full px-4 py-2.5 text-left hover:bg-cream"
                    onClick={() => {
                      setPicked(s);
                      setTitle(s.title);
                      setArtist(s.artist);
                      setFound([]);
                    }}
                  >
                    <span className="block truncate font-bold">{s.title}</span>
                    <span className="block truncate text-sm text-muted">{s.artist}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <label htmlFor="p-artist" className="mb-1 block text-sm font-bold">Artiste</label>
          <input
            id="p-artist" className="field" required minLength={2} maxLength={60} autoComplete="off" value={artist}
            onChange={(e) => {
              setArtist(e.target.value);
              setPicked(null);
            }}
          />
        </div>
      </div>
      {error && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink-deep">{error}</p>}
      <button className="btn-primary" disabled={busy}>{busy ? "Envoi…" : "Proposer cette chanson"}</button>
      <p className="text-sm text-muted">Une seule proposition par semaine : choisis bien.</p>
    </form>
  );
}
