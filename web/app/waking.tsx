"use client";

import { useEffect, useState } from "react";
import ThemeToggle from "./theme-toggle";

const SIZE = 4;
const CELLS = SIZE * SIZE;
const BEST_KEY = "promptly-caret-best";

function nextCell(current: number): number {
  let next = Math.floor(Math.random() * CELLS);
  while (next === current) next = Math.floor(Math.random() * CELLS);
  return next;
}

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ultra dark:focus-visible:outline-marker";

// A small reflex game that fills the right side while a sleeping server starts:
// click the yellow caret before it hops away. It speeds up as your score grows.
function Arena() {
  const [target, setTarget] = useState(5);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(() => {
    if (typeof window === "undefined") return 0;
    return Number(window.localStorage.getItem(BEST_KEY)) || 0;
  });
  const [playing, setPlaying] = useState(true);
  const [pop, setPop] = useState<{ cell: number; key: number } | null>(null);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setTarget(nextCell), Math.max(420, 1000 - score * 35));
    return () => clearInterval(id);
  }, [playing, score]);

  function press(i: number) {
    if (!playing) return;
    if (i !== target) {
      setStreak(0);
      return;
    }
    const next = score + 1;
    setScore(next);
    setStreak((s) => s + 1);
    setPop({ cell: i, key: next });
    setTimeout(() => setPop((p) => (p && p.key === next ? null : p)), 500);
    if (next > best) {
      setBest(next);
      try {
        window.localStorage.setItem(BEST_KEY, String(next));
      } catch {
        // private mode: the best score just isn't remembered
      }
    }
    setTarget(nextCell);
  }

  return (
    <div className="flex min-h-[460px] flex-1 flex-col bg-soft p-6 sm:p-8 lg:p-12">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-2xl leading-none font-extrabold tracking-[-0.01em]">Catch the caret</p>
          <p className="mt-2 text-[15px] text-fg/70">
            Click the yellow block before it hops. It gets faster.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className={`shrink-0 rounded-md border-2 border-fg/30 px-3 py-1.5 text-[15px] font-semibold hover:bg-fg/10 ${focusRing}`}
        >
          {playing ? "Pause" : "Resume"}
        </button>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3 text-center">
        {[
          ["Score", score],
          ["Streak", streak],
          ["Best", best],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-raised px-3 py-2 ring-1 ring-fg/15">
            <p className="text-[13px] text-fg/60">{label}</p>
            <p className="text-3xl leading-tight font-extrabold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="relative mt-6 min-h-0 flex-1">
        <div
          role="group"
          aria-label="Mini game: click the yellow block"
          className={`grid h-full grid-cols-4 grid-rows-4 gap-3 transition-opacity ${playing ? "" : "opacity-30"}`}
        >
          {Array.from({ length: CELLS }, (_, i) => (
            <button
              key={i}
              type="button"
              tabIndex={playing ? 0 : -1}
              onClick={() => press(i)}
              aria-label={i === target ? "Yellow block" : "Empty"}
              className={`relative min-h-12 rounded-xl border-2 border-fg/15 bg-raised transition-colors hover:border-fg/40 active:bg-fg/10 ${focusRing}`}
            >
              {i === target && (
                <span className="absolute inset-0 m-auto h-[58%] w-[24%] rounded-md bg-marker ring-2 ring-night" />
              )}
              {pop?.cell === i && (
                <span className="floatup pointer-events-none absolute inset-0 grid place-items-center text-2xl font-extrabold text-accent">
                  +1
                </span>
              )}
            </button>
          ))}
        </div>
        {!playing && (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className={`absolute inset-0 grid place-items-center text-3xl font-extrabold ${focusRing}`}
          >
            Paused. Tap to resume.
          </button>
        )}
      </div>
    </div>
  );
}

function Row({ state, children }: { state: "done" | "active" | "todo"; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-lg">
      <span
        aria-hidden="true"
        className={`grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold ${
          state === "done"
            ? "bg-marker text-night"
            : state === "active"
              ? "border-2 border-marker"
              : "border-2 border-white/30"
        }`}
      >
        {state === "done" ? "✓" : state === "active" ? <span className="size-2 animate-pulse rounded-full bg-marker" /> : ""}
      </span>
      <span className={state === "todo" ? "text-white/50" : ""}>{children}</span>
    </li>
  );
}

/**
 * Full-screen "the server is waking up" page. Left: what is happening and how long it
 * has been. Right: a game. When the server answers it says so, then continues.
 */
export function WakingScreen({
  seconds,
  ready,
  onContinue,
}: {
  seconds: number;
  ready: boolean;
  onContinue: () => void;
}) {
  // Give the "ready" message a moment to be seen before leaving.
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(onContinue, 1600);
    return () => clearTimeout(id);
  }, [ready, onContinue]);

  return (
    <main className="display grid min-h-screen bg-bg text-fg lg:h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col bg-ultra px-6 py-6 text-white sm:px-10 lg:py-8">
        <header className="flex items-center justify-between">
          <span className="text-2xl font-extrabold tracking-tight">
            promptly<span className="caret" aria-hidden="true" />
          </span>
          <ThemeToggle className="text-peri hover:text-white" />
        </header>

        <div role="status" className="my-auto py-10">
          <h1 className="text-[clamp(2.6rem,5.2vw,4.6rem)] leading-[0.92] font-extrabold tracking-[-0.015em]">
            {ready ? "The server is awake." : "Waking up the server."}
          </h1>
          <p className="mt-6 max-w-[40ch] text-xl leading-snug text-peri">
            {ready
              ? "Taking you in now."
              : "Promptly runs on free hosting that sleeps when nobody is around. The first visit after a quiet spell takes up to a minute."}
          </p>

          <ul className="mt-10 flex flex-col gap-4">
            <Row state="done">Page loaded</Row>
            <Row state={ready ? "done" : "active"}>Starting the server and database</Row>
            <Row state={ready ? "done" : "todo"}>Ready to sign in</Row>
          </ul>

          <div className="mt-8 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-white/20" aria-hidden="true">
            <div className={ready ? "h-full w-full bg-marker" : "indeterminate h-full w-1/3 rounded-full bg-marker"} />
          </div>
          <p className="mt-3 text-base text-peri">
            {ready ? (
              <button
                type="button"
                onClick={onContinue}
                className="rounded-md bg-marker px-4 py-2 font-bold text-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Continue now
              </button>
            ) : (
              <>Waiting {seconds}s. This page keeps trying by itself, so there is nothing to refresh.</>
            )}
          </p>
        </div>

        <p className="text-base text-peri">
          If a button fails later, wait a few seconds and try again.
        </p>
      </section>

      <Arena />
    </main>
  );
}
