"use client";

import { useEffect, useRef, useState } from "react";
import { getVersionFiles, listVersions, restoreVersion, type Files, type Version } from "@/lib/api";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ultra dark:focus-visible:outline-marker";

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function changes(v: Version): string {
  const parts = [];
  if (v.added) parts.push(`${v.added} new`);
  if (v.changed) parts.push(`${v.changed} edited`);
  if (v.removed) parts.push(`${v.removed} removed`);
  return parts.join(", ") || "no file changes";
}

/**
 * The History button and its list of saved versions. Pick "View" to look at an old
 * version in the preview, or "Restore" to make it the live one. Restoring saves the
 * current files first, so it can be undone from this same list.
 * Give it key={projectId}, so it starts fresh for each project.
 */
export default function History({
  projectId,
  disabled,
  viewingId,
  onView,
  onRestored,
}: {
  projectId: number;
  disabled: boolean;
  viewingId: number | null;
  onView: (version: Version, files: Files) => void;
  onRestored: (version: Version, files: Files) => void;
}) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  async function load() {
    setError(null);
    try {
      setVersions(await listVersions(projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load history.");
    }
  }

  function toggle() {
    if (!open) {
      setVersions(null);
      void load();
    }
    setOpen(!open);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  async function act(v: Version, kind: "view" | "restore") {
    setBusyId(v.id);
    setError(null);
    try {
      if (kind === "view") {
        onView(v, await getVersionFiles(projectId, v.id));
        setOpen(false);
      } else {
        onRestored(v, await restoreVersion(projectId, v.id));
        setOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  const shown = open && !disabled; // a build starting closes the list

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-expanded={shown}
        aria-haspopup="dialog"
        title={disabled ? "Available when the build finishes" : "Earlier versions of this site"}
        className={`rounded-md bg-raised px-3 py-1.5 text-[15px] font-semibold ring-1 ring-fg/30 hover:bg-fg/10 disabled:opacity-40 ${focusRing}`}
      >
        History
      </button>

      {shown && (
        <div
          role="dialog"
          aria-label="Version history"
          className="absolute right-0 z-20 mt-2 w-[min(22rem,90vw)] rounded-lg bg-raised p-2 shadow-[4px_4px_0_0_var(--color-fg)] ring-2 ring-fg"
        >
          {error && <p className="px-2 py-1.5 text-sm text-red-600 dark:text-red-400">{error}</p>}
          {!versions && !error && <p className="px-2 py-2 text-sm text-fg/60">Loading…</p>}
          {versions && versions.length === 0 && (
            <p className="px-2 py-2 text-sm text-fg/60">Nothing saved yet. A version is saved after each build.</p>
          )}
          <ul className="max-h-80 overflow-y-auto">
            {versions?.map((v) => (
              <li key={v.id} className="rounded-md px-2 py-2 hover:bg-fg/5">
                <p className="line-clamp-2 text-[15px] leading-snug font-semibold">{v.label}</p>
                <p className="mt-0.5 text-xs text-fg/60">
                  {ago(v.created_at)} · {changes(v)}
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  {v.current ? (
                    <span className="rounded-full bg-marker px-2 py-0.5 text-xs font-bold text-night">Current</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => act(v, "restore")}
                      disabled={busyId !== null}
                      className={`rounded-md border-2 border-fg bg-marker px-2.5 py-0.5 text-sm font-bold text-night disabled:opacity-50 ${focusRing}`}
                    >
                      {busyId === v.id ? "Working…" : "Restore"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => act(v, "view")}
                    disabled={busyId !== null || v.id === viewingId}
                    className={`rounded-md px-2.5 py-0.5 text-sm font-semibold ring-1 ring-fg/30 hover:bg-fg/10 disabled:opacity-50 ${focusRing}`}
                  >
                    {v.id === viewingId ? "Viewing" : "View"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
