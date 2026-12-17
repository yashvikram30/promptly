"use client";

import { useEffect } from "react";
import DinoGame from "./dino-game";
import ThemeToggle from "./theme-toggle";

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

      <DinoGame />
    </main>
  );
}
