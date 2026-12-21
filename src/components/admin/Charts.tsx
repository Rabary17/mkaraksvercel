"use client";

/** Histogramme en barres (SVG, sans bibliothèque). */
export function BarChart({
  values,
  labels,
  height = 140,
  color = "var(--color-pink, #ff2d7a)",
  title,
}: {
  values: number[];
  labels: string[];
  height?: number;
  color?: string;
  title?: (i: number) => string;
}) {
  const max = Math.max(1, ...values);
  const W = 600;
  const gap = values.length > 40 ? 1 : 3;
  const bw = (W - gap * (values.length - 1)) / Math.max(1, values.length);
  const every = Math.ceil(values.length / 8);
  return (
    <svg viewBox={`0 0 ${W} ${height + 22}`} className="w-full" role="img" aria-label="Histogramme">
      <line x1="0" x2={W} y1={height} y2={height} stroke="currentColor" opacity="0.15" />
      {values.map((v, i) => {
        const h = (v / max) * (height - 6);
        return (
          <g key={i}>
            <title>{title ? title(i) : `${labels[i]} : ${v}`}</title>
            <rect x={i * (bw + gap)} y={height - h} width={bw} height={Math.max(v > 0 ? 2 : 0, h)} rx={Math.min(3, bw / 2)} fill={color} opacity={v > 0 ? 1 : 0.2} />
            {i % every === 0 && (
              <text x={i === 0 ? 0 : i * (bw + gap) + bw / 2} y={height + 17} textAnchor={i === 0 ? "start" : "middle"} fontSize="15" fill="currentColor" opacity="0.6">
                {labels[i]}
              </text>
            )}
          </g>
        );
      })}
      <text x="0" y="10" fontSize="15" fill="currentColor" opacity="0.6">
        max {max.toLocaleString("fr-FR")}
      </text>
    </svg>
  );
}

/** Liste classée avec barre proportionnelle. */
export function RankedList({ rows, empty = "Pas encore de données." }: { rows: { key: string; label: string; sub?: string; value: number }[]; empty?: string }) {
  if (!rows.length) return <p className="text-muted">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => (
        <li key={r.key} className="relative overflow-hidden rounded-xl bg-sand/60 px-3 py-2">
          <span aria-hidden className="absolute inset-y-0 left-0 bg-pink/15" style={{ width: `${(r.value / max) * 100}%` }} />
          <span className="relative flex items-center gap-3">
            <span className="w-5 text-sm font-extrabold text-muted tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{r.label}</span>
              {r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}
            </span>
            <span className="font-extrabold tabular-nums">{r.value.toLocaleString("fr-FR")}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Répartition en pourcentages (appareils, connexions…). */
export function Split({ data }: { data: Record<string, number> }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((a, [, v]) => a + v, 0);
  if (!total) return <p className="text-muted">Pas encore de données.</p>;
  return (
    <ul className="space-y-2">
      {entries.map(([k, v]) => (
        <li key={k}>
          <div className="flex justify-between text-sm font-bold">
            <span className="capitalize">{k}</span>
            <span className="tabular-nums">
              {Math.round((v / total) * 100)} % <span className="font-semibold text-muted">({v.toLocaleString("fr-FR")})</span>
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-sand">
            <div className="h-full rounded-full bg-teal" style={{ width: `${(v / total) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Kpi({ label, value, sub, tone = "bg-white" }: { label: string; value: string | number; sub?: string; tone?: string }) {
  return (
    <div className={`rounded-[22px] p-5 ${tone}`}>
      <p className="font-display text-3xl font-extrabold tabular-nums">{typeof value === "number" ? value.toLocaleString("fr-FR") : value}</p>
      <p className="text-sm font-bold opacity-80">{label}</p>
      {sub && <p className="mt-1 text-xs font-semibold opacity-70">{sub}</p>}
    </div>
  );
}
