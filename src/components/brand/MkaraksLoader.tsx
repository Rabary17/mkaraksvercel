import { MkaraksMark } from "./MkaraksMark";

type Props = { variant?: "ring" | "waves" | "equalizer"; size?: number; label?: string };

/** Spinner Mkaraks. Styles : fin de app/globals.css. */
export function MkaraksLoader({ variant = "ring", size = 160, label = "Chargement…" }: Props) {
  const m = size * 0.6;
  const inset = (size - m) / 2;
  return (
    <div role="status" aria-live="polite" className="inline-flex flex-col items-center gap-3">
      {variant === "ring" && (
        <div className="relative" style={{ width: size, height: size }}>
          <svg className="mk-ring absolute inset-0" width={size} height={size} viewBox="0 0 160 160" fill="none" aria-hidden>
            <circle cx="80" cy="80" r="70" stroke="#f1e7da" strokeWidth="8" />
            <circle cx="80" cy="80" r="70" stroke="#ff2e7e" strokeWidth="8" strokeLinecap="round" strokeDasharray="110 330" />
          </svg>
          <div className="mk-sing absolute" style={{ inset }}><MkaraksMark size={m} /></div>
        </div>
      )}
      {variant === "waves" && (
        <div className="relative" style={{ width: size, height: size }}>
          <span className="mk-wave absolute inset-0 rounded-full border-4 border-pink" />
          <span className="mk-wave mk-wave2 absolute inset-0 rounded-full border-4 border-yellow" />
          <div className="mk-bob absolute" style={{ inset }}><MkaraksMark size={m} variant="charLight" /></div>
        </div>
      )}
      {variant === "equalizer" && (
        <div className="flex flex-col items-center gap-4">
          <div className="mk-sing"><MkaraksMark size={size * 0.55} /></div>
          <div className="flex items-end gap-2" style={{ height: 40 }} aria-hidden>
            {["bg-pink", "bg-yellow", "bg-teal", "bg-violet"].map((c, i) => (
              <span key={c} className={`mk-bar ${c} block h-10 w-3 rounded-md`} style={{ animationDelay: `${i * 0.15}s` }} />
            ))}
          </div>
        </div>
      )}
      <span className="text-sm font-semibold text-muted">{label}</span>
    </div>
  );
}
