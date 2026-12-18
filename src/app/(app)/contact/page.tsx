import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "./ContactForm";

export const metadata: Metadata = {
  title: "Contact",
  description: "Une chanson à proposer, un souci, une idée ? Écris à l'équipe Mkaraks.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1fr_1.2fr] lg:gap-14">
      <header className="relative space-y-4 overflow-hidden rounded-[28px] bg-ink p-7 text-white md:p-10 lg:self-start">
        <div aria-hidden className="anim-float absolute -top-16 -right-16 size-56 rounded-full bg-pink/40" />
        <div aria-hidden className="anim-float-slow absolute -bottom-20 -left-10 size-48 rounded-full bg-violet/50" />
        <p className="relative text-sm font-extrabold tracking-widest text-yellow">CONTACT</p>
        <h1 className="h-display relative text-4xl md:text-5xl">On t’écoute.</h1>
        <p className="relative text-lg text-white/80">
          Une chanson à proposer, un souci de lecture, une idée pour Mkaraks ? Écris-nous, on répond vite.
        </p>
        <Link href="/confidentialite" className="relative inline-block text-sm font-bold text-white/60 underline hover:text-white">
          Confidentialité et suppression de compte
        </Link>
      </header>
      <ContactForm />
    </div>
  );
}
