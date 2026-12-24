import type { Instrument } from "@/lib/types";

export const INSTRUMENT_LABELS: Record<Instrument, string> = {
  voice: "Voix",
  guitar: "Guitare",
  piano: "Piano",
  bass: "Basse",
  drums: "Batterie",
  other: "Autres",
};

/** Icônes des instruments du mode musicien (traits, 24 × 24, couleur du texte). */
export function InstrumentIcon({ name, size = 24, className = "" }: { name: Instrument; size?: number; className?: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className={className} {...common}>
      {name === "voice" && (
        <>
          <rect x="9" y="2.5" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
        </>
      )}
      {name === "guitar" && (
        <>
          <path d="M13.5 10.5 20 4M18.5 2.5l3 3" />
          <path d="M11.2 8.6c-1.4-.6-3 .1-3.6 1.5-.3.8-.9 1.3-1.7 1.5-2 .5-3.3 2.4-2.9 4.4.5 2.6 2.9 4.3 5.5 3.9 1.9-.3 3.3-1.7 3.7-3.5.2-.8.7-1.4 1.5-1.7 1.4-.6 2.1-2.2 1.5-3.6" />
          <circle cx="9" cy="15" r="1.6" />
        </>
      )}
      {name === "piano" && (
        <>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M7.25 19v-6M12 19v-6M16.75 19v-6" />
          <path d="M6 5v8h2.5V5M10.75 5v8h2.5V5M15.5 5v8H18V5" />
        </>
      )}
      {name === "bass" && (
        <>
          <path d="M12.5 11.5 19.5 4.5M17.5 2.5l4 4M19 4l1 1" />
          <path d="M11 9.5c-1.2-1.2-3.3-.9-4 .7-.3.7-.9 1.2-1.6 1.3C3.2 12 2 14 2.5 16.2c.5 2.3 2.6 3.8 4.9 3.5 2.2-.3 3.6-1.8 3.8-3.7.1-.9.5-1.5 1.3-1.9 1.7-.8 2-2.9.8-4.2" />
          <path d="M6.5 14.5l3 3M8 13l3 3" />
        </>
      )}
      {name === "drums" && (
        <>
          <ellipse cx="12" cy="11" rx="8" ry="3" />
          <path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
          <path d="M8 13.7v6M16 13.7v6" />
          <path d="M3 3l7 6M21 3l-7 6" />
        </>
      )}
      {name === "other" && (
        <>
          <path d="M9 18V6l11-2.5v12" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="17.5" cy="15.5" r="2.5" />
        </>
      )}
    </svg>
  );
}
