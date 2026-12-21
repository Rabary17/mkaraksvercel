/** Texte de la demande d'autorisation : partagé entre l'aperçu du back-office et l'e-mail envoyé. */
export const MAX_LISTED = 40;

export function requestSubject(artistName: string) {
  return artistName ? `Autorisation : les chansons de ${artistName} en karaoké sur Mkaraks` : "Autorisation : vos chansons en karaoké sur Mkaraks";
}

export function titlesBlock(titles: string[]) {
  const shown = titles.slice(0, MAX_LISTED).map((t) => `• ${t}`);
  if (titles.length > MAX_LISTED) shown.push(`… et ${titles.length - MAX_LISTED} autre(s) titre(s)`);
  return shown.join("\n");
}

/** Version texte brut (aperçu et partie texte de l'e-mail). */
export function requestText({ artistName, titles, link, message }: { artistName: string; titles: string[]; link: string; message?: string }) {
  const intro = message?.trim();
  return [
    `Bonjour ${artistName},`,
    "",
    ...(intro ? [intro, ""] : []),
    "Nous gérons Mkaraks (mkaraks.com), un site de karaoké en ligne consacré à la musique malagasy : on y chante sur une version instrumentale, avec les paroles qui défilent en rythme.",
    "",
    `Nous souhaitons ajouter ${titles.length > 1 ? "les chansons suivantes" : "la chanson suivante"} à la liste des morceaux jouables, et nous vous demandons votre autorisation pour le faire :`,
    "",
    titlesBlock(titles),
    "",
    "Pour répondre, il suffit d'ouvrir ce lien et de choisir « J'autorise » ou « Je refuse » (vous pourrez changer votre réponse à tout moment avec le même lien) :",
    link,
    "",
    "Si vous n'êtes ni l'artiste ni son représentant, vous pouvez ignorer ce message ou nous répondre pour nous indiquer la bonne personne.",
    "",
    "Cordialement,",
    "L'équipe Mkaraks",
  ].join("\n");
}
