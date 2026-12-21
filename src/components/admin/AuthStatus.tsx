export type AuthStatus = "none" | "pending" | "granted" | "refused";

const STYLE: Record<AuthStatus, { label: string; cls: string }> = {
  none: { label: "Pas demandée", cls: "bg-sand" },
  pending: { label: "En attente", cls: "bg-yellow" },
  granted: { label: "Autorisée", cls: "bg-teal text-white" },
  refused: { label: "Refusée", cls: "bg-pink text-white" },
};

export function AuthBadge({ status }: { status: AuthStatus }) {
  const s = STYLE[status];
  return <span className={`rounded-full px-3 py-1 text-xs font-extrabold whitespace-nowrap ${s.cls}`}>{s.label}</span>;
}
