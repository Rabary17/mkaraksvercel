"use client";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "./ui";

interface Found {
  slug: string;
  name: string;
  count: number;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Champ « Artiste » avec autocomplétion sur les artistes déjà en base.
 * Si le nom n'existe pas encore, un bouton « Ajouter l'artiste » le crée à l'enregistrement de la fiche.
 * Le formulaire reçoit le nom choisi dans le champ caché `artistName`.
 */
export function ArtistPicker({ defaultValue = "", id = "artistName" }: { defaultValue?: string; id?: string }) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(defaultValue);
  const [chosen, setChosen] = useState<{ name: string; isNew: boolean } | null>(defaultValue ? { name: defaultValue, isNew: false } : null);
  const [results, setResults] = useState<Found[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);

  const clean = text.trim();
  const exact = results.find((a) => norm(a.name) === norm(clean));
  const canAdd = clean.length >= 2 && !exact;
  // Lignes de la liste : artistes trouvés, puis (si le nom n'existe pas) « Ajouter ».
  const rowCount = results.length + (canAdd ? 1 : 0);

  // Recherche (légèrement différée) dès 2 lettres.
  useEffect(() => {
    if (clean.length < 2 || chosen) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await api<{ artists: Found[] }>(`/api/admin/songs?q=${encodeURIComponent(clean)}`);
        if (!cancelled) setResults(r.artists);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [clean, chosen]);

  // Le champ refuse l'envoi tant que le nom tapé n'est ni choisi ni ajouté.
  useEffect(() => {
    input.current?.setCustomValidity(clean && !chosen ? "Choisis un artiste dans la liste, ou clique sur « Ajouter l’artiste »." : "");
  }, [clean, chosen]);

  // Ferme la liste quand on clique ailleurs.
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  function pick(a: Found) {
    setText(a.name);
    setChosen({ name: a.name, isNew: false });
    setOpen(false);
    setActive(-1);
  }
  function add() {
    setChosen({ name: clean, isNew: true });
    setOpen(false);
    setActive(-1);
  }
  function choose(i: number) {
    if (i < results.length) pick(results[i]);
    else if (canAdd) add();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (rowCount ? (a + 1) % rowCount : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (rowCount ? (a <= 0 ? rowCount - 1 : a - 1) : -1));
    } else if (e.key === "Enter") {
      if (chosen) return; // laisse le formulaire s'envoyer
      e.preventDefault();
      if (active >= 0) choose(active);
      else if (exact) pick(exact);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showList = open && !chosen && clean.length >= 2 && (rowCount > 0 || loading);

  return (
    <div ref={box} className="relative">
      <input type="hidden" name="artistName" value={chosen?.name ?? ""} />
      <input
        ref={input}
        id={id}
        value={text}
        required
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        className="field"
        placeholder="Tape le nom : les artistes déjà en base sont proposés"
        onChange={(e) => {
          setText(e.target.value);
          setChosen(null);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {chosen && (
        <p className={`mt-2 text-sm font-bold ${chosen.isNew ? "text-pink-deep" : "text-teal"}`}>
          {chosen.isNew ? "✚ Nouvel artiste : il sera créé avec la fiche." : "✓ Artiste déjà en base."}{" "}
          <button type="button" className="font-semibold text-muted underline" onClick={() => { setChosen(null); setOpen(true); input.current?.focus(); }}>
            Changer
          </button>
        </p>
      )}
      {showList && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-2 max-h-72 w-full overflow-auto rounded-2xl border-2 border-ink bg-white p-1 shadow-lg">
          {results.map((a, i) => (
            <li key={a.slug} role="option" aria-selected={active === i}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(a)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left font-semibold hover:bg-sand ${active === i ? "bg-sand" : ""}`}
              >
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-muted">{a.count} titre{a.count > 1 ? "s" : ""}</span>
              </button>
            </li>
          ))}
          {loading && results.length === 0 && <li className="px-3 py-2 text-sm text-muted">Recherche…</li>}
          {canAdd && (
            <li role="option" aria-selected={active === results.length}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={add}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-extrabold text-pink-deep hover:bg-sand ${active === results.length ? "bg-sand" : ""}`}
              >
                <span aria-hidden>＋</span>
                <span className="truncate">Ajouter l’artiste « {clean} »</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
