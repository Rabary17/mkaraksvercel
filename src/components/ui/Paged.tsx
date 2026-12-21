"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

function writeUrl(key: string, n: number) {
  try {
    const u = new URL(window.location.href);
    if (n <= 1) u.searchParams.delete(key);
    else u.searchParams.set(key, String(n));
    window.history.replaceState(window.history.state, "", u);
  } catch {}
}

/**
 * Pagination côté navigateur pour les listes déjà chargées. La page est gardée dans l'adresse
 * (?page=2, ou ?<clé>=2 s'il y a plusieurs listes) : un lien ou un rechargement la retrouve.
 * `resetKey` : quand il change (nouvelle recherche, nouveau filtre), on revient à la page 1.
 */
export function usePaged(total: number, size: number, key = "page", resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const anchor = useRef<HTMLDivElement>(null);
  const pages = Math.max(1, Math.ceil(total / size));

  useEffect(() => {
    const n = Math.floor(Number(new URLSearchParams(window.location.search).get(key)));
    if (n >= 1) setPage(n);
  }, [key]);

  const prevReset = useRef(resetKey);
  useEffect(() => {
    if (prevReset.current !== resetKey) {
      prevReset.current = resetKey;
      setPage(1);
      writeUrl(key, 1);
    }
  }, [resetKey, key]);

  const current = Math.min(page, pages);
  const go = useCallback(
    (p: number) => {
      const n = Math.min(Math.max(1, p), pages);
      setPage(n);
      writeUrl(key, n);
      anchor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [key, pages],
  );
  return { page: current, pages, go, anchor, from: (current - 1) * size, to: current * size };
}

/** 1 … 4 5 [6] 7 8 … 20 */
function windowed(page: number, pages: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out;
}

export function ClientPager({ page, pages, go, total }: { page: number; pages: number; go: (p: number) => void; total?: number }) {
  if (pages <= 1) return null;
  return (
    <nav className="flex flex-wrap items-center justify-center gap-1.5 pt-3" aria-label="Pagination">
      <button type="button" onClick={() => go(page - 1)} disabled={page <= 1} className="icon-btn size-10 disabled:opacity-25" aria-label="Page précédente">
        <Icon name="arrow_back" />
      </button>
      {windowed(page, pages).map((p, i) =>
        p === "…" ? (
          <span key={`e${i}`} className="px-1 text-muted" aria-hidden>
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => go(p)}
            aria-label={`Page ${p}`}
            aria-current={p === page ? "page" : undefined}
            className={`grid size-10 place-items-center rounded-full text-[15px] font-bold tabular-nums transition ${p === page ? "bg-ink text-white" : "hover:bg-sand"}`}
          >
            {p}
          </button>
        ),
      )}
      <button type="button" onClick={() => go(page + 1)} disabled={page >= pages} className="icon-btn size-10 disabled:opacity-25" aria-label="Page suivante">
        <Icon name="arrow_forward" />
      </button>
      {total != null && <span className="basis-full text-center text-sm text-muted">{total} éléments</span>}
    </nav>
  );
}

/** Découpe `items` en pages ; `children` reçoit la page courante. */
export function Paged<T>({
  items,
  size = 24,
  pageKey = "page",
  resetKey,
  showTotal,
  children,
}: {
  items: T[];
  size?: number;
  pageKey?: string;
  resetKey?: unknown;
  showTotal?: boolean;
  children: (slice: T[]) => ReactNode;
}) {
  const p = usePaged(items.length, size, pageKey, resetKey);
  return (
    <div ref={p.anchor} className="scroll-mt-24">
      {children(items.slice(p.from, p.to))}
      <ClientPager page={p.page} pages={p.pages} go={p.go} total={showTotal ? items.length : undefined} />
    </div>
  );
}
