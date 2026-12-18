import { SOCIAL_LINKS } from "@/lib/social";

const ICON: Record<string, string> = {
  facebook: "M22 12a10 10 0 1 0-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 22 12z",
  youtube: "M21.58 7.19a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.82.42A2.5 2.5 0 0 0 2.42 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .42 4.81 2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.82-.42a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.42-4.81zM10 15V9l5.2 3z",
};

/** Liens vers la page Facebook et la chaîne YouTube (rien si aucun n'est configuré). */
export function SocialLinks({ className = "" }: { className?: string }) {
  if (!SOCIAL_LINKS.length) return null;
  return (
    <ul className={`flex flex-wrap items-center gap-2 ${className}`}>
      {SOCIAL_LINKS.map((l) => (
        <li key={l.key}>
          <a href={l.url} target="_blank" rel="noopener me" data-track={`Suivre sur ${l.label}`} className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 font-bold ring-1 ring-sand transition hover:bg-sand">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden><path d={ICON[l.key]} /></svg>
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
