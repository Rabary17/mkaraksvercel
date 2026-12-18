/**
 * Nettoyage des paroles importées de WordPress (elles-mêmes copiées de
 * tononkira.serasera.org puis passées dans un outil d'IA qui a laissé ses traces).
 *
 * Garde UNIQUEMENT le texte chanté, en strophes séparées par une ligne vide :
 *  - retire les traces de la source (« Nalaina tao amin'ny tononkira.serasera.org »,
 *    pied de page « Rohy: / Adikao / Hametraka hevitra / Midira aloha », pubs, liens) ;
 *  - retire les consignes laissées par l'IA (« Je ne veux pas du texte… », « Voici le texte… ») ;
 *  - retire les crédits (Tonony sy feony, A/C, Mpihira, Auteur, Compositeur…) ;
 *  - retire les repères de structure (Couplet 1, Refrain, Ref, Fiv, Fiverenana, Bridge,
 *    Pont, Intro, 1., 2), (3)…) en les remplaçant par un saut de strophe ;
 *  - retire les marques de répétition (x2, (bis), (3), {…} x2…) et les noms de chanteurs
 *    en tête de ligne dans les duos (« Tann Faya: … »).
 *
 * Fonction pure, sans DOM : tourne côté serveur (import, backoffice) comme dans un navigateur.
 * Idempotente : nettoyer deux fois donne le même résultat.
 */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", laquo: "«", raquo: "»", eacute: "é", egrave: "è",
  agrave: "à", ecirc: "ê", ocirc: "ô", ccedil: "ç", icirc: "î", ugrave: "ù",
};

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n.toLowerCase()] ?? m);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** HTML → paragraphes de lignes. */
function toParagraphs(html: string): string[][] {
  const text = decode(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h\d|li|pre|blockquote)>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\r/g, "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\u00a0\t]+/g, " ");
  return text
    .split(/\n\s*\n/)
    .map((p) => p.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean))
    .filter((p) => p.length > 0);
}

/* ------------------------------------------------------------------ */
/* Règles                                                               */
/* ------------------------------------------------------------------ */

/** Ligne entière à jeter (source, IA, liens, crédits, pub). */
const JUNK: RegExp[] = [
  /serasera/i,
  /adsbygoogle/i,
  /https?:\/\/|www\.|\b[\w-]+\.(com|org|net|mg|fr)\b/i,
  // Consignes et commentaires laissés par l'outil d'IA
  /je ne veux pa+s|voici (le|les) (texte|paroles)|selon tes instructions|ont été (supprimé|formaté)|a été supprimé|tu ne dois pas|tu dois (le )?(mettre|r[ée]p[ée]ter)|supprime aussi|enl[èe]ve aussi|ne pas mettre (des|les) indication|ainsi que les chiffres|veut dire refrain|caract[èe]res sp[ée]ciaux|par ex[e]?mple|les r[ée]p[ée]titions|format[ée]e?s? correctement|texte extrait/i,
  // Crédits
  /^\(?\s*(tonony( sy feony)?|feony|a\s*\/\s*c|ac|mpihira( mpanampy)?|mpandrindra|mpamorona|mpanoratra|nanoratra( ny)?|mpitendry|auteurs?|compositeurs?|arrangeurs?|arrangements?|arrgt|paroles( et musique)?|musique|lyrics|composer|writers?|prod(uction|ucteur|ucer)?|beat( ?maker)?|mix(age)?|mastering|label|web|site|facebook|contact|t[ée]l|violon|guitares?|basse|batterie|clavier|piano|saxo(phone)?|lead vocal|voix lead|album|ann[ée]e|source|copyright)\b[^:]{0,40}:/i,
  /^©|copyright/i,
  // Années seules : « 2004 », « -2012- »
  /^[-–(\s]*(19|20)\d{2}[-–)\s]*$/,
];

/** Repères de structure : forts (acceptent « : . ) - »), faibles (seulement « : »). */
/** « 1er », « 2ème », « 1ére », « 2nd »… devant un repère : « (1ére couplet) », « 2éme Rohy ». */
const ORD = String.raw`(?:\d{1,2}\s*(?:er|[eè]re|[ée]re|re|e|[eéè]me|nde?|è)?[\s_.-]*)?`;
const STRONG = String.raw`(?:${ORD}(?:r[ée]f(?:rain|r)?|r[ée]frain|ref|fiv(?:erenana)?|couplets?|rohy|andininy|isan['’]?andininy|verses?|chorus|refrein|pr[ée]s?[- ]?(?:r[ée]f(?:rain)?|chorus)|avant[- ]refrain|bridge|pont|intro|outro|coda|hook|interlude)(?:[\s_]*(?:&|et|\+)\s*(?:refrain|bridge|pont|chorus|ref))?(?:[\s_]*\d{1,2})?)`;
const WEAK = String.raw`(?:rap|solo|tous|tout le monde|duo|final|finale|fin|ch(?:oe|œ)urs?|chorale|lead|break|spoken|parl[ée])`;
const REPEAT = String.raw`(?:x\s*\d+|\d+\s*x|bis|ter|\d+\s*fois|indroa|intelo|in-?\d+)`;

const LABEL_ONLY = new RegExp(
  String.raw`^[(\[{*]*\s*(?:${STRONG}|${WEAK})\s*[.*]?\s*\d*\s*(?:\(?${REPEAT}\)?)?[\s:.\-–—)\]}*…\d(]*(?:\(?${REPEAT}\)?)?[\s:.\-–—)\]}*…]*$`,
  "i",
);
/** Repère suivi d'un nom entre crochets/parenthèses, seul sur sa ligne. */
const LABEL_WITH_NAME = new RegExp(String.raw`^[(\[]?\s*${STRONG}\s*(?:[:(\[]\s*[^)\]]{0,40}[)\]]?)?\s*[:\])]*\s*$`, "i");
const LABEL_PREFIX = new RegExp(String.raw`^[(\[]?\s*${STRONG}\s*\.?\s*\d*\s*(?:\(?${REPEAT}\)?)?\s*[:.)\-–—\]]+\s*(?=\S)`, "i");
const WEAK_PREFIX = new RegExp(String.raw`^[(\[]?\s*${WEAK}\s*\d*\s*:\s*(?=\S)`, "i");
/** « 1. », « 2) », « (3) », « 4- » seuls sur la ligne. */
const NUMBER_ONLY = /^[(\[]?\s*\d{1,2}\s*[).\-–:\]]?\s*$/;
/** « 1. texte », « 2) texte », « (1) texte », « 2-“texte » en tête de ligne. */
const NUMBER_PREFIX = /^(?:\(\s*\d{1,2}\s*\)\s*|\d{1,2}\s*[).]\s+|\d{1,2}[).](?=\p{L})|\d{1,2}\s*[-–]\s*(?=[^\d\s]))/u;
/** Ligne sans lettre (« …. », « ——– », « ( », « * ») : simple séparateur. */
const NO_LETTERS = /^[^\p{L}\p{N}]*$/u;

/** Marques de répétition dans la ligne (appliqué jusqu'à stabilité). */
function stripRepeats(line: string): string {
  let l = line;
  for (let i = 0; i < 4; i++) {
    const next = stripOnce(l);
    if (next === l) break;
    l = next;
  }
  return l;
}

function stripOnce(l: string): string {
  return l
    .replace(new RegExp(String.raw`\(\(\s*${REPEAT}\s*\)\)`, "gi"), "")
    .replace(new RegExp(String.raw`[({\[]\s*${REPEAT}\s*[)}\]]`, "gi"), "")
    .replace(new RegExp(String.raw`[}\]]\s*${REPEAT}\b`, "gi"), "")
    .replace(new RegExp(String.raw`(^|\s)${REPEAT}\s*[.!]?\s*$`, "i"), "$1")
    .replace(new RegExp(String.raw`\)\s*${REPEAT}\b`, "gi"), ")") // « (Lavitra e !)bis »
    .replace(new RegExp(String.raw`\s+${REPEAT}\s*(?=\))`, "gi"), "") // « (hakanazezika x 3) »
    .replace(/(?<=[^\p{L}\s])x\s*\d\b/gu, "") // « …x2 »
    .replace(/\s*\(\s*[2-9]\s*\)(?=[\s,.;:!?…]|$)/g, "") // « Veloma (2), ry… »
    .replace(/[{}]/g, "")
    .replace(/\s*[—–-]{2,}\s*$/, "") // « ——– » collé en fin de ligne (pied de page serasera)
    .replace(/^\*+\s*|\s*\*+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Mots malgaches/français qui ne commencent pas un nom de chanteur. */
const NOT_NAME = /^(ny|ka|fa|ary|dia|raha|ianao|izy|aho|tsy|mba|ry|ho|no|sy|eny|izao|ilay|lay|ireo|le|la|les|et|je|tu|il|on|nous|mais|quand|feo|ataovy|lazaiko|niantso)\b/i;
const NAME_END = /\b(hoe|fa|ka|ary|dia|ve|re|e|o)$/i;

function speakerPrefixes(lines: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const l of lines) {
    const m = l.match(/^([A-ZÀ-Ý][\p{L}’'.&\- ]{0,24}?)\s*:\s*(.*)$/u);
    if (!m) continue;
    const name = m[1].trim();
    if (name.split(/\s+/).length > 3 || NOT_NAME.test(name) || NAME_END.test(name)) continue;
    const allCaps = name === name.toUpperCase() && /\p{L}{2}/u.test(name);
    const weight = m[2] === "" || allCaps ? 2 : 1; // « Zeus: » seul ou « TANN FAYA: » comptent double
    counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + weight);
  }
  return new Set([...counts].filter(([, c]) => c >= 2).map(([n]) => n));
}

/** Pied de page serasera : « Rohy: / Adikao / Hametraka hevitra / Midira aloha ». */
const FOOTER = /^(rohy\s*:?|adikao|hametraka hevitra|midira aloha|hevitra)$/i;
const FOOTER_LINE = /^\W*(adikao|hametraka hevitra|midira aloha)\W*$/i;

export interface CleanResult {
  html: string;
  text: string;
  changed: boolean;
  removedLines: number;
}

const BREAK = "\u0000";

export function cleanLyrics(html: string): CleanResult {
  let paragraphs = toParagraphs(html ?? "");

  // Pied de page serasera : on coupe tout à partir de son début.
  const flat = paragraphs.flat();
  // Début = « Rohy: » ou « Adikao », suivi plus loin de « Hametraka hevitra » ou « Midira aloha ».
  const footerAt = flat.findIndex(
    (l, i) =>
      /^(rohy\s*:?|adikao)$/i.test(l) &&
      flat.slice(i + 1).some((x) => /^(hametraka hevitra|midira aloha)$/i.test(x)) &&
      flat.slice(i).every((x) => FOOTER.test(x) || x.length < 25),
  );
  if (footerAt >= 0) {
    let left = footerAt;
    paragraphs = paragraphs
      .map((p) => {
        const keep = p.slice(0, Math.max(0, left));
        left -= p.length;
        return keep;
      })
      .filter((p) => p.length);
  }

  // Une ligne par paragraphe (≥ 80 %) : la mise en page d'origine est perdue, les
  // paragraphes ne sont pas des strophes. On ne coupe alors que sur les repères.
  const single = paragraphs.filter((p) => p.length === 1).length;
  const linePerParagraph = paragraphs.length >= 6 && single / paragraphs.length >= 0.8;

  const lines: string[] = [];
  paragraphs.forEach((p, i) => {
    if (i > 0 && !linePerParagraph) lines.push(BREAK);
    lines.push(...p);
  });

  const speakers = speakerPrefixes(lines.filter((l) => l !== BREAK));
  const originalCount = lines.filter((l) => l !== BREAK).length;

  const out: string[] = [];
  for (const raw of lines) {
    if (raw === BREAK) {
      out.push(BREAK);
      continue;
    }
    let l = raw;
    if (JUNK.some((r) => r.test(l))) continue;
    if (LABEL_ONLY.test(l) || NUMBER_ONLY.test(l) || LABEL_WITH_NAME.test(l)) {
      out.push(BREAK);
      continue;
    }
    // Nom de chanteur en tête (duo) : saut de strophe + texte sans le nom.
    const sp = l.match(/^([^:]{1,25}):\s*(.*)$/);
    if (sp && speakers.has(sp[1].trim().toLowerCase())) {
      out.push(BREAK);
      l = sp[2];
    }
    if (LABEL_PREFIX.test(l) || WEAK_PREFIX.test(l)) {
      out.push(BREAK);
      l = l.replace(LABEL_PREFIX, "").replace(WEAK_PREFIX, "");
    }
    if (NUMBER_PREFIX.test(l)) {
      out.push(BREAK);
      l = l.replace(NUMBER_PREFIX, "");
    }
    l = stripRepeats(l);
    if (FOOTER_LINE.test(l) || JUNK.some((r) => r.test(l))) continue;
    // « (Ref: … » mal refermé : parenthèse orpheline en tête.
    if (l.startsWith("(") && !l.includes(")")) l = l.slice(1).trim();
    if (l.endsWith(")") && !l.includes("(")) l = l.slice(0, -1).trim();
    if (!l || NO_LETTERS.test(l)) {
      out.push(BREAK);
      continue;
    }
    out.push(l);
  }

  const stanzas: string[][] = [];
  let cur: string[] = [];
  for (const l of out) {
    if (l === BREAK) {
      if (cur.length) stanzas.push(cur);
      cur = [];
    } else cur.push(l);
  }
  if (cur.length) stanzas.push(cur);

  const text = stanzas.map((s) => s.join("\n")).join("\n\n");
  const cleanHtml = stanzas.map((s) => `<p>${s.map(esc).join("<br>")}</p>`).join("\n");
  const kept = stanzas.reduce((n, s) => n + s.length, 0);
  return {
    html: cleanHtml,
    text,
    changed: cleanHtml !== (html ?? "").trim(),
    removedLines: Math.max(0, originalCount - kept),
  };
}
