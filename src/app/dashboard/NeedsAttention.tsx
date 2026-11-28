"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, X } from "lucide-react";

export type AttentionItem = { key: string; count: number; label: string; href: string };

// A dismissal is remembered for one item, at one count, on one day. If the
// count changes (a new approval comes in) or the day changes, it shows again.
const storageKey = (item: AttentionItem) =>
  `focusx:attention:${new Date().toISOString().slice(0, 10)}:${item.key}:${item.count}`;

export function NeedsAttention({ items }: { items: AttentionItem[] }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  useEffect(() => {
    // Read saved dismissals after mount (localStorage is not available on the server).
    const id = requestAnimationFrame(() => {
      const next = new Set<string>();
      for (const item of items) {
        try {
          if (localStorage.getItem(storageKey(item)) === "1") next.add(item.key);
        } catch {}
      }
      setHidden(next);
    });
    return () => cancelAnimationFrame(id);
  }, [items]);

  const dismiss = (item: AttentionItem) => {
    try {
      localStorage.setItem(storageKey(item), "1");
    } catch {}
    setHidden((prev) => new Set(prev).add(item.key));
  };

  const visible = items.filter((i) => i.count > 0 && !hidden.has(i.key));

  return (
    <section aria-label="Needs attention" className="rounded-xl border border-border bg-card shadow-sm rise-in">
      <div className="px-5 pt-4 pb-2 text-[13px] font-medium text-muted-foreground">Needs attention</div>
      {visible.length === 0 ? (
        <p className="px-5 pb-4 text-[15px] text-foreground">All clear. Nothing is waiting on you right now.</p>
      ) : (
        <ul className="divide-y divide-border">
          {visible.map((item) => (
            <li key={item.key} className="flex items-center gap-2 pr-2">
              <Link
                href={item.href}
                className="group flex flex-1 items-center justify-between gap-3 px-5 py-3 text-[15px] text-foreground hover:bg-muted/60 transition-colors"
              >
                <span>
                  <span className="font-semibold tabular-nums">{item.count}</span> {item.label}
                </span>
                <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <button
                type="button"
                onClick={() => dismiss(item)}
                aria-label={`Hide "${item.count} ${item.label}" for today`}
                title="Hide for today"
                className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
