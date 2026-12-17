"use client";

import { useEffect, useState } from "react";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Fire-and-forget: wakes the backend and its database. Safe to call from any page. */
export function warmBackend() {
  fetch("/api/warm", { cache: "no-store" }).catch(() => {});
}

/**
 * Asks the backend to wake up and keeps asking until it answers.
 * Free hosting sleeps when idle, so the first request after a quiet spell can take a
 * minute: `waking` turns true after 3 seconds so the page can say what is happening.
 */
export function useBackendReady() {
  const [ready, setReady] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [wasWaking, setWasWaking] = useState(false);

  useEffect(() => {
    let stopped = false;
    const started = Date.now();
    let done = false;
    const ticker = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(elapsed);
      if (!done && elapsed >= 3) setWasWaking(true);
    }, 1000);

    (async () => {
      while (!stopped) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20000);
        try {
          const res = await fetch("/api/warm", { cache: "no-store", signal: controller.signal });
          if (res.ok) {
            done = true;
            if (!stopped) setReady(true);
            return;
          }
        } catch {
          // not up yet: wait and try again
        } finally {
          clearTimeout(timeout);
        }
        await sleep(3000);
      }
    })();

    return () => {
      stopped = true;
      clearInterval(ticker);
    };
  }, []);

  // wasWaking stays true once the wait passed 3 seconds, even after the server answers,
  // so the page can finish with a "server is awake" moment.
  return { ready, wasWaking, seconds };
}
