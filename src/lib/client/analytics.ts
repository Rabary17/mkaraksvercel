/**
 * Mesure d'audience (Google Analytics 4), uniquement après accord de l'utilisateur.
 * Sans NEXT_PUBLIC_GA_ID ou sans accord, `track()` ne fait rien et aucun script Google n'est chargé.
 *
 * Évènements envoyés (tous avec content_type "song" + content_id = n° de la chanson quand il y en a une) :
 *   song_play, song_download, song_favorite, song_unfavorite, song_add_to_playlist,
 *   artist_favorite, artist_unfavorite, contest_propose, contest_vote,
 *   ui_click (chaque bouton ou lien cliqué, avec son libellé et la chanson concernée).
 */
export const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? "";
const KEY = "mk-consent";
export const CONSENT_EVENT = "mk:consent";
export type Consent = "granted" | "denied" | null;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function getConsent(): Consent {
  try {
    const v = localStorage.getItem(KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

export function setConsent(v: Exclude<Consent, null>) {
  try {
    localStorage.setItem(KEY, v);
  } catch {}
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

type Params = Record<string, string | number | boolean | undefined>;

export function track(name: string, params: Params = {}) {
  if (!GA_ID || typeof window === "undefined" || !window.gtag || getConsent() !== "granted") return;
  window.gtag("event", name, params);
}

/** Paramètres communs à tout évènement lié à une chanson. */
export const songParams = (s: { songId: number; title?: string; artist?: string }): Params => ({
  content_type: "song",
  content_id: String(s.songId),
  song_id: String(s.songId),
  song_title: s.title?.slice(0, 100),
  song_artist: s.artist?.slice(0, 100),
});
