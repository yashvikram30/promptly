"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// A scripted replay of what the real app does: the agent runs its three tools,
// the page appears (plain first, styled once style.css is written), and a click
// on Deploy turns the preview into a public link.

const PROMPT =
  "A one-page site for Crumb, a neighborhood bakery. Menu, opening hours, warm colors.";

const LOG = [
  { name: "list_files", arg: "", note: "no files yet" },
  { name: "write_file", arg: "index.html", note: "" },
  { name: "write_file", arg: "style.css", note: "" },
  { name: "write_file", arg: "script.js", note: "" },
  { name: "read_file", arg: "index.html", note: "" },
];

const LIVE_URL = "site-12-a3f9c1.vercel.app";

type View = {
  typed: string;
  sent: boolean;
  logCount: number;
  stage: 0 | 1 | 2 | 3; // 0 blank, 1 unstyled, 2 styled, 3 live
  reply: boolean;
  deploying: boolean;
};

const START: View = { typed: "", sent: false, logCount: 0, stage: 0, reply: false, deploying: false };
const FINAL: View = { typed: PROMPT, sent: true, logCount: LOG.length, stage: 3, reply: true, deploying: false };

const QUERY = "(prefers-reduced-motion: reduce)";
function subscribeMotion(cb: () => void) {
  const m = window.matchMedia(QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export default function Demo() {
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
  const [state, setState] = useState<View>(START);
  const [round, setRound] = useState(0);
  const view = reduced ? FINAL : state;

  useEffect(() => {
    if (reduced) return;
    let cancelled = false;
    const wait = async (ms: number) => {
      await sleep(ms);
      if (cancelled) throw new Error("stopped");
    };
    const patch = (p: Partial<View>) => setState((s) => ({ ...s, ...p }));

    async function play() {
      while (true) {
        await wait(60);
        setState(START);
        await wait(700);
        for (let i = 1; i <= PROMPT.length; i++) {
          patch({ typed: PROMPT.slice(0, i) });
          await wait(32);
        }
        await wait(450);
        patch({ sent: true });
        await wait(500);
        for (let i = 0; i < LOG.length; i++) {
          const entry = LOG[i];
          const stage = entry.arg === "index.html" && entry.name === "write_file" ? 1 : entry.arg === "style.css" ? 2 : undefined;
          patch({ logCount: i + 1, ...(stage ? { stage: stage as 1 | 2 } : {}) });
          await wait(entry.name === "write_file" ? 900 : 650);
        }
        await wait(300);
        patch({ reply: true });
        await wait(1100);
        patch({ deploying: true });
        await wait(1500);
        patch({ deploying: false, stage: 3 });
        await wait(5200);
      }
    }
    play().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reduced, round]);

  const canDeploy = view.logCount >= 2;

  return (
    <div className="relative">
      {/* The window is decorative: the page text around it says the same thing. */}
      <div
        aria-hidden="true"
        className="grid overflow-hidden rounded-xl border-2 border-night bg-bg text-fg shadow-[10px_10px_0_0_var(--color-night)] md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
      >
        {/* chat pane */}
        <div className="flex min-h-[340px] flex-col border-b-2 border-fg/70 md:border-r-2 md:border-b-0">
          <div className="flex items-center justify-between border-b border-fg/15 px-4 py-2.5 text-sm font-semibold">
            <span>Crumb</span>
            <span className="text-xs font-normal text-fg/60">project</span>
          </div>

          <div className="flex flex-1 flex-col gap-3 px-4 py-3 text-[13px]">
            {view.sent && (
              <p className="log-line ml-auto max-w-[92%] rounded-lg bg-ultra px-3 py-2 text-white">
                {PROMPT}
              </p>
            )}
            <div className="flex flex-col gap-1 font-mono text-[11.5px] text-fg/80">
              {LOG.slice(0, view.logCount).map((l) => (
                <div key={l.name + l.arg} className="log-line flex items-center gap-2 whitespace-nowrap">
                  <span className="inline-block size-1.5 rounded-full bg-ultra" />
                  <span className="font-semibold">{l.name}</span>
                  {l.arg && <span>{l.arg}</span>}
                  {l.note && <span className="text-fg/50">{l.note}</span>}
                </div>
              ))}
            </div>
            {view.reply && (
              <p className="log-line rounded-lg bg-raised px-3 py-2 ring-1 ring-fg/15">
                Built Crumb: a hero, today&apos;s menu and opening hours.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-fg/15 px-3 py-2.5">
            <div className="min-h-8 flex-1 rounded-md bg-raised px-2.5 py-1.5 text-[12.5px] ring-1 ring-fg/15">
              {view.sent ? (
                <span className="text-fg/40">Ask for a change…</span>
              ) : (
                <>
                  {view.typed}
                  <span className="caret" />
                </>
              )}
            </div>
            <span
              className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${
                view.deploying ? "press " : ""
              }${
                canDeploy ? "bg-marker text-night" : "bg-fg/10 text-fg/40"
              }`}
            >
              {view.stage === 3 ? "Redeploy" : view.deploying ? "Deploying…" : "Deploy"}
            </span>
          </div>
        </div>

        {/* preview pane */}
        <div className="flex min-h-[340px] flex-col">
          <div className="flex items-center gap-2 border-b border-fg/15 px-3 py-2">
            <span className="flex gap-1">
              <i className="size-2 rounded-full bg-fg/20" />
              <i className="size-2 rounded-full bg-fg/20" />
              <i className="size-2 rounded-full bg-fg/20" />
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-raised px-2.5 py-1 font-mono text-[11px] ring-1 ring-fg/15">
              {view.stage === 3 ? (
                <>
                  <span className="inline-block size-1.5 shrink-0 rounded-full bg-emerald-500" />
                  <span className="truncate">{LIVE_URL}</span>
                </>
              ) : (
                <span className="truncate text-fg/50">preview</span>
              )}
            </span>
          </div>
          <div className="min-h-0 flex-1 bg-white">
            <div className="crumb" data-stage={view.stage}>
              <header>
                <b>Crumb</b>
                <nav>
                  <a>Menu</a>
                  <a>Hours</a>
                </nav>
              </header>
              <section className="hero">
                <h1>Bread worth waking up for.</h1>
                <p>Small-batch loaves and pastries, baked every morning on Alder Street.</p>
                <a className="btn">See today&apos;s menu</a>
              </section>
              <section className="menu">
                <h2>Today</h2>
                <ul>
                  <li>Sourdough <span>$7</span></li>
                  <li>Cardamom bun <span>$4</span></li>
                  <li>Rye <span>$8</span></li>
                </ul>
              </section>
              <section className="hours">
                <h2>Hours</h2>
                <p>Tuesday to Sunday, 7am to 2pm</p>
              </section>
            </div>
          </div>
        </div>
      </div>

      {!reduced && (
        <button
          type="button"
          onClick={() => setRound((n) => n + 1)}
          className="mt-5 text-sm text-peri underline decoration-peri/40 underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marker"
        >
          Replay
        </button>
      )}
      <p className="sr-only">
        A demo: the user types a prompt for a bakery website, the agent writes three files, the
        page appears in a preview, and a click on Deploy gives it a public link.
      </p>
    </div>
  );
}
