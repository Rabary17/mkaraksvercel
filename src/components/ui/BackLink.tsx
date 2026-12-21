import Link from "next/link";
import { Icon } from "./Icon";

/** Bouton retour : vraie flèche + le mot « Retour », pour qu'on sache toujours où l'on va. */
export function BackLink({ href, label = "Retour" }: { href: string; label?: string }) {
  return (
    <Link href={href} aria-label={label} className="inline-flex h-11 items-center gap-1.5 rounded-full pr-4 pl-2 text-[16px] font-bold transition hover:bg-sand">
      <Icon name="arrow_back" size={24} />
      Retour
    </Link>
  );
}
