"use client";

import { useEffect, useRef, useState } from "react";
import { getVersionFiles, listVersions, restoreVersion, type Files, type Version } from "@/lib/api";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ultra dark:focus-visible:outline-marker";
const GREEN = "text-emerald-700 dark:text-emerald-400";
const RED = "text-red-700 dark:text-red-400";

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

const isSafetySave = (v: Version) => v.label.startsWith("Before restoring");

function Stat({ add, del }: { add: number; del: number }) {
  return (
    <span className="font-mono text-xs">
      <span className={GREEN}>+{add}</span> <span className={RED}>−{del}</span>
    </span>
  );
}

/**
 * The History button and its list of saved versions, drawn like a git log:
 * a rail with one dot per version, a short hash, and the files each one changed.
 * "View" shows an old version in the preview. "Restore" makes it the live one.
 * Restoring saves the current files first, so it can be undone from this same list.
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
  const [expanded, setExpanded] = useState<number | null>(null);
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
      setExpanded(null);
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
      if (kind === "view") onView(v, await getVersionFiles(projectId, v.id));
      else onRestored(v, await restoreVersion(projectId, v.id));
      setOpen(false);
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
          className="absolute right-0 z-20 mt-2 w-[min(28rem,92vw)] rounded-lg bg-raised shadow-[4px_4px_0_0_var(--color-fg)] ring-2 ring-fg"
        >
          <p className="flex items-baseline justify-between border-b border-fg/15 px-4 py-2.5 text-sm">
            <span className="font-bold">History</span>
            {versions && <span className="text-fg/60">{versions.length} saved</span>}
          </p>
          {error && <p className="px-4 py-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
          {!versions && !error && <p className="px-4 py-3 text-sm text-fg/60">Loading…</p>}
          {versions && versions.length === 0 && (
            <p className="px-4 py-3 text-sm text-fg/60">Nothing saved yet. A version is saved after each build.</p>
          )}

          <ol className="max-h-[26rem] overflow-y-auto py-2">
            {versions?.map((v, i) => {
              const first = i === 0;
              const last = i === versions.length - 1;
              const safety = isSafetySave(v);
              const isOpen = expanded === v.id;
              return (
                <li key={v.id} className="relative pr-4 pl-11">
                  {/* the rail: a line through every version, with a dot for this one */}
                  <span
                    aria-hidden="true"
                    className={`absolute left-[21px] w-px bg-fg/30 ${first ? "top-4" : "top-0"} ${last ? "h-4" : "bottom-0"}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`absolute top-3 left-4 size-3 rounded-full border-2 ${
                      v.current
                        ? "border-fg bg-marker ring-4 ring-marker/40"
                        : safety
                          ? "border-dashed border-fg/60 bg-raised"
                          : "border-fg/70 bg-raised"
                    }`}
                  />

                  <div className="pb-4">
                    <p className="line-clamp-2 pt-1.5 text-[15px] leading-snug font-semibold">{v.label}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg/60">
                      <code className="rounded bg-fg/10 px-1.5 py-0.5 font-mono text-fg/80">{v.hash}</code>
                      {v.current && (
                        <span className="rounded-full bg-marker px-2 py-0.5 font-bold text-night">HEAD</span>
                      )}
                      <span>{ago(v.created_at)}</span>
                      {v.files.length > 0 && <Stat add={v.add} del={v.del} />}
                      {v.files.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : v.id)}
                          aria-expanded={isOpen}
                          className={`rounded font-semibold underline underline-offset-2 ${focusRing}`}
                        >
                          {v.files.length} {v.files.length === 1 ? "file" : "files"}
                        </button>
                      )}
                    </p>

                    {isOpen && (
                      <ul className="mt-2 space-y-1 rounded-md bg-fg/5 p-2 font-mono text-xs">
                        {v.files.map((f) => (
                          <li key={f.path} className="flex items-center gap-2">
                            <span
                              className={`w-3 font-bold ${f.status === "A" ? GREEN : f.status === "D" ? RED : "text-fg/60"}`}
                              title={f.status === "A" ? "Added" : f.status === "D" ? "Deleted" : "Modified"}
                            >
                              {f.status}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{f.path}</span>
                            <Stat add={f.add} del={f.del} />
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-2 flex items-center gap-2">
                      {!v.current && (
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
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
