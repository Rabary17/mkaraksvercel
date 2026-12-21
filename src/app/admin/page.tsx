import { unstable_cache } from "next/cache";
import Link from "next/link";
import { adminDb } from "@/lib/firebase-admin";
import { getCatalogueCounts } from "@/lib/catalogue";
import { getWeekly } from "@/lib/weekly";
import { getStatsOverview } from "@/lib/stats";
import { Icon } from "@/components/ui/Icon";
import { ClearCacheButton } from "@/components/admin/ClearCacheButton";
import { FacebookSwitch } from "@/components/admin/FacebookSwitch";

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    console.error("[admin]", e);
    return fallback;
  }
}

// Même cache de 5 minutes que la page Statistiques : le tableau de bord ne coûte presque rien en lectures.
const cachedStats = unstable_cache(() => getStatsOverview(30), ["admin-stats", "home"], { revalidate: 300, tags: ["admin-stats"] });

export default async function AdminHome() {
  const [counts, users, unread, weekly, stats, pendingAuth] = await Promise.all([
    safe(getCatalogueCounts(), { jouables: 0, total: 0 }),
    safe(adminDb.collection("users").count().get().then((s) => s.data().count), 0),
    safe(adminDb.collection("contactMessages").where("read", "==", false).count().get().then((s) => s.data().count), 0),
    safe(getWeekly(), null),
    safe(cachedStats(), null),
    safe(adminDb.collection("artistAuth").where("status", "==", "pending").count().get().then((s) => s.data().count), 0),
  ]);

  const cards = [
    { href: "/admin/karaokes", icon: "mic", label: "Karaokés jouables", value: counts.jouables, bg: "bg-pink text-white" },
    { href: "/admin/karaokes", icon: "lyrics", label: "Titres au catalogue", value: counts.total, bg: "bg-yellow" },
    { href: "/admin/utilisateurs", icon: "group", label: "Comptes", value: users, bg: "bg-teal" },
    { href: "/admin/messages", icon: "mail", label: "Messages non lus", value: unread, bg: "bg-lilac" },
    { href: "/admin/autorisations", icon: "verified_user", label: "Autorisations en attente", value: pendingAuth, bg: "bg-white" },
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="h-display text-3xl md:text-4xl">Tableau de bord</h1>
        <Link href="/admin/karaokes/nouveau" className="btn-primary h-12 px-6 text-base">
          <Icon name="add" size={22} /> Ajouter un karaoké
        </Link>
      </header>

      <FacebookSwitch />

      {counts.total === 0 && (
        <Link href="/admin/import" className="flex items-center gap-3 rounded-2xl bg-ink p-5 font-bold text-white">
          <Icon name="cloud_download" /> Le catalogue Firestore est vide : lance l’import depuis WordPress.
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-5">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className={`rounded-[22px] p-5 transition hover:-translate-y-0.5 hover:shadow-lg ${c.bg}`}>
            <Icon name={c.icon} size={28} />
            <p className="mt-3 font-display text-3xl font-extrabold tabular-nums">{c.value.toLocaleString("fr-FR")}</p>
            <p className="text-sm font-bold opacity-80">{c.label}</p>
          </Link>
        ))}
      </div>

      {stats && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="h-section">Usage</h2>
            <Link href="/admin/statistiques" className="font-bold text-pink">Toutes les statistiques</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {[
              { label: "Écoutes aujourd’hui", value: stats.plays.today, sub: `${stats.singers.today} chanteur(s)` },
              { label: "Écoutes sur 7 jours", value: stats.plays.last7d, sub: `${stats.singers.last7d} chanteurs différents` },
              { label: "Chanteurs actifs (30 j)", value: stats.singers.last30d, sub: `${stats.accounts.withPlays} ont déjà chanté` },
              { label: "Nouveaux comptes (7 j)", value: stats.accounts.new7d, sub: `${stats.accounts.total} au total` },
            ].map((c) => (
              <Link key={c.label} href="/admin/statistiques" className="card p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
                <p className="font-display text-3xl font-extrabold tabular-nums">{c.value.toLocaleString("fr-FR")}</p>
                <p className="text-sm font-bold">{c.label}</p>
                <p className="text-xs font-semibold text-muted">{c.sub}</p>
              </Link>
            ))}
          </div>
          {stats.topSongs[0] && (
            <p className="text-sm text-muted">
              Titre le plus chanté ({stats.days} jours) : <strong className="text-ink">{stats.topSongs[0].label}</strong>
              {stats.topSongs[0].sub ? ` — ${stats.topSongs[0].sub}` : ""} · {stats.topSongs[0].value.toLocaleString("fr-FR")} écoute(s)
            </p>
          )}
        </section>
      )}

      {weekly && (
        <section className="card p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="h-section">
              {weekly.title} <span className="text-sm font-semibold text-muted">· {weekly.weekId} · {weekly.source}</span>
            </h2>
            <Link href="/admin/semaine" className="font-bold text-pink">Programmer</Link>
          </div>
          <ol className="space-y-2">
            {weekly.songs.map((s, i) => (
              <li key={s.songId} className="flex items-center gap-3">
                <span className="grid size-8 place-items-center rounded-full bg-sand font-extrabold">{i + 1}</span>
                <span className="font-bold">{s.title}</span>
                <span className="text-muted">{s.artist}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <ClearCacheButton />
    </div>
  );
}
