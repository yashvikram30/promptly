"use client";

import { useState } from "react";

type Step = { id: number; label: string };

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marker";

/**
 * What the agent is doing, as a collapsible list: one step per row, oldest first.
 * Open while the agent works. Folds away when it finishes. Click the header to change that.
 */
export function Activity({
  steps,
  working,
  elapsed,
}: {
  steps: Step[];
  working: boolean;
  elapsed: number;
}) {
  // null = follow the default (open while working). A click overrides it.
  const [pinned, setPinned] = useState<boolean | null>(null);
  const open = pinned ?? working;

  const title = working
    ? `${steps.length === 0 ? "Thinking" : "Working"}… ${elapsed}s`
    : `${steps.length} step${steps.length === 1 ? "" : "s"}`;

  return (
    <div className="max-w-[90%] rounded-lg bg-raised ring-1 ring-fg/15">
      <button
        type="button"
        onClick={() => setPinned(!open)}
        aria-expanded={open}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${focusRing}`}
      >
        <span
          aria-hidden
          className={`inline-block size-2 shrink-0 rounded-full ${
            working ? "animate-pulse bg-marker ring-1 ring-night/40" : "bg-accent"
          }`}
        />
        <span className="font-medium">{title}</span>
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className={`ml-auto size-4 shrink-0 text-fg/60 transition-transform duration-200 motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        >
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div
        className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden" inert={!open}>
          {steps.length > 0 && (
            <ol className="mx-3 mb-2 border-t border-fg/10 pt-2">
              {steps.map((s, k) => {
                const active = working && k === steps.length - 1;
                return (
                  <li key={s.id} className="flex items-center gap-2.5 py-1 font-mono text-xs">
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {active ? (
                        <span className="size-2 animate-pulse rounded-full bg-marker ring-1 ring-night/40" />
                      ) : (
                        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 text-accent">
                          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <span className={active ? "text-fg" : "text-fg/65"}>{s.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
