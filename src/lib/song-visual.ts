/** Couleurs du visuel d'une chanson : le fond change d'une chanson à l'autre (cycle sur le n° de la chanson). */
export const VISUAL_THEMES = [
  { bg: "#ff2e7e", fg: "#ffffff", accent: "#ffc93c", blob: "#c8155c" },
  { bg: "#6c3bff", fg: "#ffffff", accent: "#ffc93c", blob: "#b9a3ff" },
  { bg: "#14c7a5", fg: "#1d1033", accent: "#ffffff", blob: "#7fe3cf" },
  { bg: "#ffc93c", fg: "#1d1033", accent: "#ff2e7e", blob: "#ffb36b" },
  { bg: "#1d1033", fg: "#ffffff", accent: "#ff2e7e", blob: "#6c3bff" },
  { bg: "#ff8a1f", fg: "#1d1033", accent: "#ffffff", blob: "#ffc93c" },
  { bg: "#b9a3ff", fg: "#1d1033", accent: "#ff2e7e", blob: "#6c3bff" },
  { bg: "#c8155c", fg: "#ffffff", accent: "#ffc93c", blob: "#ff8fb8" },
] as const;

export const visualTheme = (songId: number) => VISUAL_THEMES[Math.abs(songId) % VISUAL_THEMES.length];
export const visualPath = (songId: number) => `/api/visuel/${songId}`;
