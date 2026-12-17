"use client";

import { useEffect } from "react";
import DinoGame from "./dino-game";
import ThemeToggle from "./theme-toggle";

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
          <p className="mt-5 text-xl text-peri">
            {ready ? "Taking you in now." : "Free hosting naps when it's quiet. Up to a minute."}
          </p>

          <div className="mt-10 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-white/20" aria-hidden="true">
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
              <>{seconds}s</>
            )}
          </p>
        </div>
      </section>

      <DinoGame />
    </main>
  );
}
