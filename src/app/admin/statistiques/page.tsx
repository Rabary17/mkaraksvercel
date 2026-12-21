"use client";
import { useState } from "react";
import { BarChart, Kpi, RankedList, Split } from "@/components/admin/Charts";
import { Notice, PageTitle, Spinner, fmtDate, useApi } from "@/components/admin/ui";
import type { StatsOverview } from "@/lib/stats";

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");
const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export default function StatsPage() {
  const [days, setDays] = useState(30);
  const [fresh, setFresh] = useState(0);
  const { data, error, loading } = useApi<StatsOverview>(`/api/admin/stats?days=${days}${fresh ? `&fresh=1&t=${fresh}` : ""}`);

  function csv() {
    if (!data) return;
    const rows = ["jour,ecoutes,chanteurs_actifs,nouveaux_comptes", ...data.series.map((s) => `${s.day},${s.plays},${s.singers},${s.signups}`)];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "mkaraks-statistiques.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  // Les heures sont comptées en UTC : on les affiche à l'heure de l'appareil de l'administrateur.
  const offset = -new Date().getTimezoneOffset() / 60;
  const hours = data ? Array.from({ length: 24 }, (_, h) => data.hours[(((h - offset) % 24) + 24) % 24]) : [];

  return (
    <div className="space-y-8">
      <PageTitle title="Statistiques" sub="Usage de la plateforme et profil des utilisateurs. Visible uniquement par les administrateurs.">
        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`h-10 rounded-full px-4 font-bold ${days === d ? "bg-ink text-white" : "bg-sand"}`}>
              {d} jours
            </button>
          ))}
          <button onClick={() => setFresh(Date.now())} className="btn-outline h-10 px-4" disabled={loading}>Actualiser</button>
          <button onClick={csv} className="btn-outline h-10 px-4" disabled={!data}>Exporter (CSV)</button>
        </div>
      </PageTitle>

      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <Spinner />}

      {data && (
        <>
          <p className="-mt-4 text-sm text-muted">Calculé le {fmtDate(data.generatedAt)} (mis en cache 5 minutes). Jours comptés en UTC.</p>

          <section className="space-y-3">
            <h2 className="h-section">Écoutes</h2>
            <p className="text-sm text-muted">Une chanson compte comme « chantée » après 30 secondes de lecture, une fois par personne et par demi-heure.</p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              <Kpi label="Aujourd’hui" value={data.plays.today} sub={`${data.singers.today} chanteur(s)`} tone="bg-pink text-white" />
              <Kpi label="7 derniers jours" value={data.plays.last7d} sub={`${data.singers.last7d} chanteurs différents`} tone="bg-yellow" />
              <Kpi label={`${data.days} derniers jours`} value={data.plays.lastNd} sub={`${data.singers.last30d} chanteurs différents`} tone="bg-teal" />
              <Kpi label="Depuis le début des mesures" value={data.plays.total} tone="bg-lilac" />
            </div>
            <div className="card p-5">
              <h3 className="mb-2 font-bold">Écoutes par jour</h3>
              <BarChart values={data.series.map((s) => s.plays)} labels={data.series.map((s) => dayLabel(s.day))} title={(i) => `${data.series[i].day} : ${data.series[i].plays} écoute(s), ${data.series[i].singers} chanteur(s)`} />
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="card p-5">
              <h3 className="mb-3 font-bold">Chansons les plus chantées ({data.days} jours)</h3>
              <RankedList rows={data.topSongs.map((r) => ({ ...r, sub: r.sub }))} />
            </div>
            <div className="card p-5">
              <h3 className="mb-3 font-bold">Chansons les plus chantées (depuis le début)</h3>
              <RankedList rows={data.topSongsAllTime} />
            </div>
            <div className="card p-5">
              <h3 className="mb-3 font-bold">Artistes les plus chantés ({data.days} jours)</h3>
              <RankedList rows={data.topArtists} />
            </div>
            <div className="card p-5">
              <h3 className="mb-3 font-bold">Utilisateurs qui chantent le plus (depuis le début)</h3>
              <RankedList rows={data.topSingers} empty="Personne n’a encore chanté depuis la mise en place des mesures." />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="h-section">Utilisateurs</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              <Kpi label="Comptes" value={data.accounts.total} sub={`${data.accounts.verified} e-mails vérifiés`} tone="bg-white" />
              <Kpi label={`Nouveaux (${data.days} j)`} value={data.accounts.newNd} sub={`${data.accounts.new7d} sur 7 jours`} tone="bg-white" />
              <Kpi label="Connectés (30 j)" value={data.accounts.active30d} sub={`${pct(data.accounts.active30d, data.accounts.total)} des comptes · ${data.accounts.active7d} sur 7 j`} tone="bg-white" />
              <Kpi label="Ont déjà chanté" value={data.accounts.withPlays} sub={`${pct(data.accounts.withPlays, data.accounts.total)} des comptes`} tone="bg-white" />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="card p-5">
                <h3 className="mb-2 font-bold">Inscriptions par jour</h3>
                <BarChart values={data.series.map((s) => s.signups)} labels={data.series.map((s) => dayLabel(s.day))} color="#14b8a6" title={(i) => `${data.series[i].day} : ${data.series[i].signups} inscription(s)`} />
              </div>
              <div className="card p-5">
                <h3 className="mb-2 font-bold">Chanteurs actifs par jour</h3>
                <BarChart values={data.series.map((s) => s.singers)} labels={data.series.map((s) => dayLabel(s.day))} color="#8b5cf6" title={(i) => `${data.series[i].day} : ${data.series[i].singers} chanteur(s) différents`} />
              </div>
              <div className="card p-5">
                <h3 className="mb-3 font-bold">Méthode d’inscription</h3>
                <Split data={data.accounts.providers} />
              </div>
              <div className="card p-5">
                <h3 className="mb-3 font-bold">Bibliothèque des utilisateurs</h3>
                <div className="grid grid-cols-2 gap-3">
                  <Kpi label="Favoris" value={data.library.favorites} tone="bg-sand" />
                  <Kpi label="Playlists" value={data.library.playlists} tone="bg-sand" />
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="h-section">Quand et comment on chante</h2>
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="card p-5 lg:col-span-2">
                <h3 className="mb-2 font-bold">Écoutes par heure (heure de ton appareil)</h3>
                <BarChart values={hours} labels={hours.map((_, h) => `${h} h`)} color="#f59e0b" />
              </div>
              <div className="card space-y-6 p-5">
                <div>
                  <h3 className="mb-3 font-bold">Appareils</h3>
                  <Split data={data.devices} />
                </div>
                <div>
                  <h3 className="mb-3 font-bold">Pays (code ISO)</h3>
                  <RankedList rows={data.countries} />
                </div>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
