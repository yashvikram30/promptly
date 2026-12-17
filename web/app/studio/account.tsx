"use client";

import { useState, useSyncExternalStore } from "react";
import type { Me } from "@/lib/api";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marker";

/** 12400 -> "12k", 1500 -> "1.5k", 800 -> "800" */
function fmt(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}k` : String(n);
}

// The allowance resets at midnight UTC. A store that ticks every 30 seconds keeps the
// "resets in" text current without calling the clock while the page renders.
function subscribe(onTick: () => void) {
  const timer = setInterval(onTick, 30_000);
  return () => clearInterval(timer);
}
const currentMinute = () => Math.floor(Date.now() / 60_000);

function useMinutesUntilReset(): number | null {
  const minute = useSyncExternalStore(subscribe, currentMinute, () => 0);
  if (minute === 0) return null;
  const nowMs = minute * 60_000;
  const d = new Date(nowMs);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - nowMs) / 60_000));
}

function formatWait(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function Account({
  me,
  building,
  onSignOut,
}: {
  me: Me;
  /** A build is running somewhere, so signing out would stop it. */
  building: boolean;
  onSignOut: () => void;
}) {
  const { usage } = me;
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const minutes = useMinutesUntilReset();

  const limit = usage.limit ?? 0;
  const pct = limit ? Math.min(100, Math.round((usage.used / limit) * 100)) : 0;
  const exhausted = !usage.unlimited && usage.remaining === 0;
  const low = !usage.unlimited && pct >= 85;
  const barColor = exhausted || low ? "bg-rose-300" : "bg-marker";

  function signOutClicked() {
    if (building && !confirming) setConfirming(true);
    else onSignOut();
  }

  function toggle() {
    setOpen((o) => !o);
    setConfirming(false);
  }

  return (
    <div className="border-t border-white/20 p-3">
      <div className="rounded-lg bg-white/10 ring-1 ring-white/15">
        {/* Always visible: who you are and a glance at your allowance. */}
        <button
          onClick={toggle}
          aria-expanded={open}
          aria-controls="account-panel"
          className={`flex w-full items-center gap-2.5 rounded-lg p-3 text-left transition-colors hover:bg-white/5 ${focusRing}`}
        >
          {me.picture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.picture} alt="" referrerPolicy="no-referrer" className="size-9 shrink-0 rounded-full" />
          ) : (
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/20 font-bold">
              {(me.name || me.email).charAt(0).toUpperCase()}
            </span>
          )}
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[15px] font-semibold">{me.name || me.email}</span>
            {usage.unlimited ? (
              <span className="mt-1 block truncate text-xs text-peri">Admin · no daily limit</span>
            ) : (
              <span className="mt-1.5 flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
                  <span
                    className={`block h-full rounded-full transition-[width] duration-500 ${barColor}`}
                    style={{ width: `${Math.max(pct, usage.used > 0 ? 3 : 0)}%` }}
                  />
                </span>
                <span className={`shrink-0 text-xs ${exhausted ? "font-bold text-rose-200" : "text-peri"}`}>
                  {exhausted ? "Used up" : `${pct}%`}
                </span>
              </span>
            )}
          </span>
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            className={`size-4 shrink-0 fill-none stroke-peri transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12.5 5-5 5 5" />
          </svg>
        </button>

        {/* Details and sign out, only when expanded. */}
        <div
          id="account-panel"
          inert={!open}
          className={`grid motion-safe:transition-[grid-template-rows] motion-safe:duration-200 ${
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          }`}
        >
          <div className="overflow-hidden">
            <div className="border-t border-white/15 p-3">
              <p className="truncate text-xs text-peri">{me.email}</p>

              <div className="mt-3">
                {usage.unlimited ? (
                  <>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded bg-marker px-1.5 py-0.5 font-bold text-night">Admin</span>
                      <span className="font-semibold">No daily limit</span>
                    </div>
                    <p className="mt-1.5 text-xs text-peri">{fmt(usage.used)} tokens used today</p>
                  </>
                ) : (
                  <>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-semibold">Daily tokens</span>
                      <span className={exhausted ? "font-bold text-rose-200" : "text-peri"}>
                        {exhausted ? "Used up" : `${pct}% used`}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Tokens used today"
                      aria-valuemin={0}
                      aria-valuemax={limit}
                      aria-valuenow={usage.used}
                      aria-valuetext={`${fmt(usage.used)} of ${fmt(limit)} tokens used today`}
                      className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20"
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${barColor}`}
                        style={{ width: `${Math.max(pct, usage.used > 0 ? 2 : 0)}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-peri">
                      {fmt(usage.used)} of {fmt(limit)}
                      {!exhausted && <> · {fmt(usage.remaining ?? 0)} left</>}
                    </p>
                    <p className="mt-0.5 text-xs text-peri">
                      {minutes === null ? "Resets at midnight UTC" : `Resets in ${formatWait(minutes)}`}
                    </p>
                  </>
                )}
              </div>

              {confirming && building ? (
                <div className="mt-3 rounded-lg bg-marker p-3 text-night">
                  <p className="text-sm font-semibold">A build is still running.</p>
                  <p className="text-xs">Signing out stops it. Anything it already wrote is saved.</p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      onClick={onSignOut}
                      className={`flex-1 rounded-md border-2 border-night bg-white px-3 py-1.5 text-sm font-bold ${focusRing}`}
                    >
                      Sign out
                    </button>
                    <button
                      onClick={() => setConfirming(false)}
                      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-semibold underline underline-offset-2 ${focusRing}`}
                    >
                      Stay
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={signOutClicked}
                  className={`mt-3 flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-peri ring-1 ring-white/25 transition-colors hover:bg-white/10 hover:text-white ${focusRing}`}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4 fill-none stroke-current" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3.5H5.5A1.5 1.5 0 0 0 4 5v10a1.5 1.5 0 0 0 1.5 1.5H8" />
                    <path d="M12.5 6.5 16 10l-3.5 3.5M16 10H8.5" />
                  </svg>
                  Sign out
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
