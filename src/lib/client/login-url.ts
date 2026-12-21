/** Chemin interne sûr (pas d'URL externe, pas de pages d'authentification). */
export function safeReturnPath(p: string | null | undefined): string | null {
  if (!p || !p.startsWith("/") || p.startsWith("//") || p.includes("\\")) return null;
  if (/^\/(connexion|inscription|mot-de-passe-oublie|compte)(\/|\?|$)/.test(p)) return null;
  return p;
}

/** Lien vers la connexion qui ramène à la page en cours (ou à `from`) une fois connecté. */
export function loginHref(from?: string, page: "connexion" | "inscription" = "connexion"): string {
  const here = from ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");
  const p = safeReturnPath(here);
  return p && p !== "/" ? `/${page}?suite=${encodeURIComponent(p)}` : `/${page}`;
}
