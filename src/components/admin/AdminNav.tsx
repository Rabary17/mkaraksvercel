"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { MkaraksMark } from "@/components/brand/MkaraksMark";
import { versionLabel } from "@/lib/version";

const LINKS = [
  { href: "/admin", label: "Tableau de bord", icon: "dashboard" },
  { href: "/admin/karaokes", label: "Karaokés", icon: "mic" },
  { href: "/admin/semaine", label: "Les 5 de la semaine", icon: "star" },
  { href: "/admin/propositions", label: "Vote de la semaine", icon: "how_to_vote" },
  { href: "/admin/statistiques", label: "Statistiques", icon: "insights" },
  { href: "/admin/autorisations", label: "Autorisations", icon: "verified_user" },
  { href: "/admin/utilisateurs", label: "Utilisateurs", icon: "group" },
  { href: "/admin/messages", label: "Messages", icon: "mail" },
  { href: "/admin/paroles", label: "Nettoyage paroles", icon: "cleaning_services" },
  { href: "/admin/import", label: "Import WordPress", icon: "cloud_download" },
];

const MOBILE = ["/admin", "/admin/karaokes", "/admin/statistiques", "/admin/utilisateurs", "/admin/messages"];

export function AdminNav({ email }: { email: string }) {
  const path = usePathname() ?? "";
  const active = (h: string) => (h === "/admin" ? path === h : path.startsWith(h));
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-1 border-r border-sand bg-white px-4 py-6 md:flex">
        <Link href="/admin" className="mb-6 flex items-center gap-2 px-2">
          <MkaraksMark size={40} />
          <span className="font-wordmark text-xl font-bold">mkaraks<span className="text-pink">.</span> admin</span>
        </Link>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={`flex items-center gap-3 rounded-full px-4 py-2.5 font-bold transition ${active(l.href) ? "bg-ink text-white" : "hover:bg-sand"}`}
          >
            <Icon name={l.icon} size={22} filled={active(l.href)} className={active(l.href) ? "text-pink" : ""} />
            {l.label}
          </Link>
        ))}
        <div className="mt-auto space-y-2 px-2 text-sm">
          <Link href="/" className="flex items-center gap-2 font-bold text-pink">
            <Icon name="open_in_new" size={18} /> Voir le site
          </Link>
          <p className="truncate text-muted">{email}</p>
          <p className="text-xs text-muted">Mkaraks {versionLabel()}</p>
        </div>
      </aside>
      {/* Mobile : barre d'onglets en bas */}
      <nav className="fixed inset-x-0 bottom-0 z-50 flex justify-around border-t border-sand bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {LINKS.filter((l) => MOBILE.includes(l.href)).map((l) => (
          <Link key={l.href} href={l.href} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold ${active(l.href) ? "text-pink" : ""}`}>
            <Icon name={l.icon} size={24} filled={active(l.href)} />
            {l.label.split(" ")[0]}
          </Link>
        ))}
      </nav>
    </>
  );
}
