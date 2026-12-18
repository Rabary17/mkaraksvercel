/** Réseaux sociaux de Mkaraks. Un lien vide n'est simplement pas affiché. */
export const SOCIAL = {
  facebook: process.env.NEXT_PUBLIC_FACEBOOK_URL ?? "",
  youtube: process.env.NEXT_PUBLIC_YOUTUBE_URL ?? "",
};
export const SOCIAL_LINKS = [
  { key: "facebook", label: "Facebook", url: SOCIAL.facebook },
  { key: "youtube", label: "YouTube", url: SOCIAL.youtube },
].filter((l) => l.url);
