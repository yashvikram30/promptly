"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getMe } from "@/lib/api";
import { useBackendReady } from "@/lib/backend";
import ThemeToggle from "../theme-toggle";
import { WakingScreen } from "../waking";

const MESSAGES: Record<string, string> = {
  denied: "Sign-in was cancelled. Try again.",
  failed: "Sign-in didn't finish. Try again.",
  unverified: "That Google email isn't verified.",
  not_configured: "Google sign-in isn't set up on this server yet.",
};

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.2 7-10.3 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export default function LoginCard() {
  const router = useRouter();
  const error = useSearchParams().get("error");
  const { ready, wasWaking, seconds } = useBackendReady();
  const [dismissed, setDismissed] = useState(false);

  // Already signed in? Skip this page. (Waits until the server is awake.)
  useEffect(() => {
    if (!ready) return;
    getMe()
      .then(() => router.replace("/studio"))
      .catch(() => {});
  }, [ready, router]);

  if (wasWaking && !dismissed) {
    return <WakingScreen seconds={seconds} ready={ready} onContinue={() => setDismissed(true)} />;
  }

  return (
    <main className="display grid min-h-screen bg-bg text-fg lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col bg-ultra px-6 py-6 text-white sm:px-10 lg:py-8">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="text-2xl font-extrabold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marker"
          >
            promptly<span className="caret" aria-hidden="true" />
          </Link>
          <ThemeToggle className="text-peri hover:text-white" />
        </header>
        <p className="my-auto py-12 text-[clamp(2.6rem,5.2vw,4.6rem)] leading-[0.92] font-extrabold tracking-[-0.015em]">
          Sentence in.
          <br />
          Website out.
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm">
          <h1 className="text-5xl leading-none font-extrabold tracking-[-0.015em]">Sign in</h1>

          {error && (
            <p role="alert" className="mt-6 rounded-md bg-red-600/10 px-3 py-2 text-[15px] text-red-700 dark:text-red-300">
              {MESSAGES[error] ?? MESSAGES.failed}
            </p>
          )}

          {!ready ? (
            <span
              aria-disabled="true"
              className="mt-8 flex items-center justify-center rounded-lg border-2 border-fg/20 bg-fg/10 px-5 py-3.5 text-lg font-bold text-fg/50"
            >
              Connecting…
            </span>
          ) : (
            /* A real page load, not a fetch: the server answers with a redirect to Google. */
            <a
              href="/api/auth/google/login"
              className="mt-8 flex items-center justify-center gap-3 rounded-lg border-2 border-fg bg-white px-5 py-3.5 text-lg font-bold text-night shadow-[5px_5px_0_0_var(--color-fg)] transition-transform hover:-translate-x-px hover:-translate-y-px active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ultra dark:focus-visible:outline-marker"
            >
              <GoogleG />
              Continue with Google
            </a>
          )}

          <p className="mt-6 text-sm text-fg/60">We only read your name, email and photo.</p>
        </div>
      </section>
    </main>
  );
}
