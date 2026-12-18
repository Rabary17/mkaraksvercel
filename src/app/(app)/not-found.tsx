import Link from "next/link";
import { MkaraksMark } from "@/components/brand/MkaraksMark";

/** Chanson ou artiste introuvable : on reste dans le site, avec la recherche à portée de main. */
export default function AppNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <MkaraksMark size={96} />
      <p className="text-xs font-extrabold tracking-[0.2em] text-pink">INTROUVABLE</p>
      <h1 className="h-display text-3xl md:text-4xl">On n’a pas trouvé cette page</h1>
      <p className="text-muted">Le lien est peut-être ancien, ou la chanson a changé d’adresse. Cherche-la par son titre ou son artiste.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/recherche" className="btn-primary h-12 px-6">Chercher une chanson</Link>
        <Link href="/" className="btn-outline inline-flex h-12 items-center px-6">Retour à l’accueil</Link>
      </div>
    </div>
  );
}
