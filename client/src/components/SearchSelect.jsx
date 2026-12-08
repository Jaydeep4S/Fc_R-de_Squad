import { useEffect, useId, useMemo, useRef, useState } from "react";

// A dropdown with a search box: tap it, type to narrow the list, pick one.
// `options` are { value, label, keywords? }; "" is the "all" choice.
// Keyboard: ↑/↓ to move, Enter to pick, Esc to close.
export default function SearchSelect({ label, value, onChange, options, allLabel, placeholder }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    const all = [{ value: "", label: allLabel }, ...options];
    if (!q) return all;
    return options.filter((o) => {
      const text = `${o.label} ${o.keywords || ""}`.toLowerCase();
      return text.includes(q) || (digits.length >= 3 && text.replace(/\D/g, "").includes(digits));
    });
  }, [query, options, allLabel]);

  useEffect(() => {
    if (!open) return undefined;
    setActive(Math.max(0, shown.findIndex((o) => o.value === value)));
    searchRef.current?.focus();
    const close = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(option) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
  }

  function onKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <span id={`${id}-label`} className="mb-1 block font-display text-xs font-bold uppercase text-muted">
        {label}
      </span>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`}
          onClick={() => setOpen((o) => !o)}
          className="input flex w-full items-center justify-between gap-2 text-left"
        >
          <span id={`${id}-value`} className={`truncate ${selected ? "font-bold text-ink" : "text-muted"}`}>
            {selected ? selected.label : allLabel}
          </span>
          <span className="flex-shrink-0 text-muted">{open ? "▴" : "▾"}</span>
        </button>
        {selected && !open && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="absolute right-9 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-xs font-bold text-muted hover:text-ink"
          >
            ✕
          </button>
        )}
      </div>

      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-lg">
          <div className="relative border-b border-black/5 p-2">
            <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2">🔍</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              aria-label={`Search ${label.toLowerCase()}`}
              aria-controls={`${id}-list`}
              className="input !py-2 !pl-10"
            />
          </div>
          <ul id={`${id}-list`} ref={listRef} role="listbox" className="max-h-64 overflow-y-auto p-1">
            {shown.length === 0 ? (
              <li className="px-3 py-3 text-center text-sm text-muted">No matches for "{query.trim()}"</li>
            ) : (
              shown.map((o, i) => (
                <li
                  key={o.value || "all"}
                  role="option"
                  aria-selected={o.value === value}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ${
                    i === active ? "bg-primary/10" : ""
                  } ${o.value === value ? "font-bold text-primary" : "text-ink"}`}
                >
                  <span className="truncate">{o.label}</span>
                  {o.value === value && <span>✓</span>}
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
