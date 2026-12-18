"use client";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { CONTEST } from "@/lib/contest-rules";
import { PHASE_LABEL, fmtLeft, fmtWhen, useContest } from "@/components/contest/useContest";

/** Accueil : où en est le vote de la semaine, et quoi faire maintenant. */
export function ContestCard() {
  const { data, phase, now } = useContest(60_000);
  if (!data || !phase) return null;
  const n = data.proposals.length;
  const empty = n === 0 && phase !== "proposals";
  const line = empty
    ? `Prochaines propositions ${fmtWhen(data.nextOpenAt)}.`
    : {
        proposals: `${n}/${CONTEST.maxProposals} chansons proposées. Il reste ${fmtLeft(data.voteAt - now)} — ou jusqu’à la 10ᵉ.`,
        full: `Les ${CONTEST.maxProposals} chansons sont choisies. Vote dans ${fmtLeft(data.voteAt - now)}.`,
        voting: `${n} chansons en lice, ${data.voters} votant${data.voters > 1 ? "s" : ""}. Encore ${fmtLeft(data.closeAt - now)} pour voter.`,
        preparing: `Les ${Math.min(n, CONTEST.winners)} gagnantes sont connues. Sortie ${fmtWhen(data.releaseAt)}.`,
        released: `Les gagnantes de la semaine sont sorties. Prochaines propositions ${fmtWhen(data.nextOpenAt)}.`,
      }[phase];
  const cta = empty ? "Voir les règles" : { proposals: "Proposer une chanson", full: "Voir la liste", voting: "Voter", preparing: "Voir les résultats", released: "Voir les gagnantes" }[phase];
  const live = !empty && (phase === "proposals" || phase === "voting");
  return (
    <Link href="/propositions" className="card flex flex-wrap items-center gap-4 p-5 transition hover:-translate-y-0.5 md:p-6">
      <span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${live ? "bg-pink text-white" : "bg-sand text-ink"}`}>
        <Icon name="how_to_vote" filled size={30} />
      </span>
      <span className="min-w-0 flex-1 basis-56">
        <span className="block text-xs font-extrabold tracking-[0.18em] text-pink">{empty ? "LE VOTE DE LA SEMAINE" : PHASE_LABEL[phase].toUpperCase()}</span>
        <span className="h-section block">C’est vous qui choisissez les 5 prochains karaokés</span>
        <span className="block text-muted">{line}</span>
      </span>
      <span className={live ? "btn-primary h-12 px-6" : "btn-outline inline-flex h-12 items-center px-6"}>{cta}</span>
    </Link>
  );
}
