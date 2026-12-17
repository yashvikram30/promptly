"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import ThemeToggle from "../theme-toggle";

const PROMPTS = [
  "A portfolio for a wedding photographer",
  "A landing page for my coffee cart",
  "A one-page site for a chess club",
  "A menu and map for a taco truck",
  "A launch page for my indie game",
];

const TYPE_MS = 42;
const HOLD_MS = 1500;
const ERASE_MS = 18;

const reducedMotion = {
  subscribe(cb: () => void) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  },
  get: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  server: () => true,
};

/** Types example prompts one after another, then erases them. */
function useTypedPrompt(): string {
  const reduced = useSyncExternalStore(reducedMotion.subscribe, reducedMotion.get, reducedMotion.server);
  const [text, setText] = useState("");

  useEffect(() => {
    if (reduced) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let index = 0;
    let length = 0;
    let erasing = false;

    function tick() {
      if (cancelled) return;
      const full = PROMPTS[index];
      if (!erasing) {
        length += 1;
        setText(full.slice(0, length));
        if (length === full.length) {
          erasing = true;
          timer = setTimeout(tick, HOLD_MS);
          return;
        }
        timer = setTimeout(tick, TYPE_MS);
      } else {
        length -= 1;
        setText(full.slice(0, length));
        if (length === 0) {
          erasing = false;
          index = (index + 1) % PROMPTS.length;
          timer = setTimeout(tick, 350);
          return;
        }
        timer = setTimeout(tick, ERASE_MS);
      }
    }

    timer = setTimeout(tick, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reduced]);

  return reduced ? PROMPTS[0] : text;
}

/**
 * Shown while the studio asks the server who you are. It is usually over in under a
 * second, so it is a single calm scene: a prompt box that types example sites.
 */
export default function SessionCheck({ error }: { error: string | null }) {
  const typed = useTypedPrompt();

  return (
    <main className="display relative grid min-h-screen place-items-center overflow-hidden bg-ultra px-6 text-white">
      <header className="absolute inset-x-0 top-0 flex items-center justify-between px-6 py-6 sm:px-10">
        <span className="text-2xl font-extrabold tracking-tight">
          promptly<span className="caret" aria-hidden="true" />
        </span>
        <ThemeToggle className="text-peri hover:text-white" />
      </header>

      <div className="w-full max-w-2xl">
        <p className="mb-5 text-[clamp(1.6rem,3.4vw,2.6rem)] leading-[0.98] font-extrabold tracking-[-0.01em]">
          {error ? "We couldn't reach your session." : "One sentence in. A live site out."}
        </p>

        {error ? (
          <div role="alert" className="rounded-xl border-2 border-night bg-white p-6 text-night shadow-[6px_6px_0_0_var(--color-night)]">
            <p className="text-lg leading-snug">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg border-2 border-night bg-marker px-5 py-2.5 text-base font-bold shadow-[4px_4px_0_0_var(--color-night)] transition-transform hover:-translate-x-px hover:-translate-y-px active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marker"
            >
              Try again
            </button>
          </div>
        ) : (
          <div role="status">
            <div
              aria-hidden="true"
              className="flex items-center gap-4 rounded-xl border-2 border-night bg-white p-4 text-night shadow-[6px_6px_0_0_var(--color-night)] sm:p-5"
            >
              <div className="min-h-[1.75rem] flex-1 truncate text-lg sm:text-xl">
                {typed}
                <span className="caret !bg-ultra" />
              </div>
              <span className="shrink-0 rounded-lg border-2 border-night bg-marker px-4 py-2 text-base font-bold shadow-[3px_3px_0_0_var(--color-night)]">
                Build
              </span>
            </div>

            <div className="mt-8 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/25">
              <div className="indeterminate h-full w-1/3 rounded-full bg-marker" />
            </div>
            <p className="mt-3 text-base text-peri">Checking your session…</p>
          </div>
        )}
      </div>
    </main>
  );
}
