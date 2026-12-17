"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AuthError,
  createProject,
  deployProject,
  getDeployment,
  getFiles,
  getMe,
  getMessages,
  getUsage,
  listProjects,
  logout,
  restoreVersion,
  streamChat,
  type Files,
  type Me,
  type Project,
  type Version,
} from "@/lib/api";
import { useBackendReady } from "@/lib/backend";
import { buildSrcDoc } from "@/lib/preview";
import ThemeToggle from "../theme-toggle";
import Account from "./account";
import History from "./history";
import SessionCheck from "./session-check";
import { WakingScreen } from "../waking";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marker";

type Step = { id: number; label: string };
// The chat is one list, in the order things happened: your message, the agent's steps, its reply.
type Item =
  | { kind: "msg"; role: "user" | "assistant"; content: string }
  | { kind: "steps"; steps: Step[] };

// Everything about one project's chat. Runs keep going when you look at another project,
// so each project keeps its own copy.
type Session = { items: Item[]; running: boolean; startedAt: number; error: string | null };
const EMPTY_SESSION: Session = { items: [], running: false, startedAt: 0, error: null };

/** The server's own message (for example the token limit), or a fallback for network errors. */
function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && !(err instanceof TypeError) ? err.message : fallback;
}

/** Adds a step to the newest step group (which is the last item while a run is going). */
function addStep(items: Item[], label: string): Item[] {
  const last = items[items.length - 1];
  if (last?.kind !== "steps") return [...items, { kind: "steps", steps: [{ id: 0, label }] }];
  const steps = [...last.steps, { id: last.steps.length, label }];
  return [...items.slice(0, -1), { kind: "steps", steps }];
}

function reviewLabel(count: number, fixing: boolean): string {
  if (count === 0) return "Review: no issues";
  const n = `${count} issue${count === 1 ? "" : "s"}`;
  return fixing ? `Review: ${n}, fixing` : `Review: ${n} left`;
}

function stepLabel(name: string, path: string): string {
  if (name === "write_file") return `Writing ${path}`;
  if (name === "read_file") return `Reading ${path}`;
  if (name === "list_files") return "Checking files";
  return name;
}

export default function Studio() {
  const router = useRouter();
  const { ready, wasWaking, seconds } = useBackendReady();
  const [wakeDone, setWakeDone] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [sessions, setSessions] = useState<Record<number, Session>>({});
  const [files, setFiles] = useState<Files>({});
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(0);
  const [input, setInput] = useState("");
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [liveUrl, setLiveUrl] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [deployNote, setDeployNote] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ version: Version; files: Files } | null>(null); // an old version shown in the preview

  const controllers = useRef<Record<number, AbortController>>({}); // one per running build
  const loaded = useRef<Set<number>>(new Set()); // projects whose history is already on screen
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEnd = useRef<HTMLDivElement | null>(null);
  // Slow requests finish after you have moved on. These let late answers be ignored.
  const activeRef = useRef<number | null>(null); // the project on screen right now
  const loadSeq = useRef(0); // the newest project load wins

  // The chat on screen, plus whether a build is running somewhere else.
  const session = (activeId !== null && sessions[activeId]) || EMPTY_SESSION;
  const { items, running } = session;
  const busyEntry = Object.entries(sessions).find(([k, s]) => s.running && Number(k) !== activeId);
  const busyId = busyEntry ? Number(busyEntry[0]) : null;
  const busyName = projects.find((p) => p.id === busyId)?.name ?? "Another project";
  const anyRunning = Object.values(sessions).some((s) => s.running);
  const elapsed = Math.max(0, Math.floor((now - session.startedAt) / 1000));

  function patch(id: number, change: (s: Session) => Session) {
    setSessions((all) => ({ ...all, [id]: change(all[id] ?? EMPTY_SESSION) }));
  }

  // Who is signed in? Signed-out visitors go to /login. Then load their projects.
  useEffect(() => {
    if (!ready) return; // the server may still be waking up
    getMe()
      .then((m) => {
        setMe(m);
        return listProjects().then(setProjects);
      })
      .catch((err) => {
        if (err instanceof AuthError) router.replace("/login");
        else setError("Cannot reach the backend. Is FastAPI running on port 8000?");
      });
  }, [ready, router]);

  /** Shows the server's own message (for example the token limit), or a fallback. */
  function fail(err: unknown, fallback: string) {
    if (err instanceof AuthError) {
      router.replace("/login");
      return;
    }
    setError(messageOf(err, fallback));
  }

  async function signOut() {
    Object.values(controllers.current).forEach((c) => c.abort());
    await logout().catch(() => {});
    router.replace("/login");
  }

  function refreshUsage() {
    getUsage()
      .then((usage) => setMe((m) => (m ? { ...m, usage } : m)))
      .catch(() => {});
  }

  // Keep the newest message in view.
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [items]);

  // A seconds counter while a build runs, so a long wait does not look stuck.
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  // Leaving the studio page ends any build that is still running.
  useEffect(() => {
    const all = controllers.current;
    return () => Object.values(all).forEach((c) => c.abort());
  }, []);

  const shownFiles = viewing ? viewing.files : files;
  const srcDoc = useMemo(() => buildSrcDoc(shownFiles), [shownFiles]);
  const fileNames = Object.keys(files);

  async function openProject(id: number) {
    if (id === activeRef.current) return;
    // Leaving a project does not stop its build: it keeps running and keeps its own chat.
    // Clear the other parts now, so nothing from the old project stays on screen.
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    const seq = ++loadSeq.current;
    const needHistory = !loaded.current.has(id);
    activeRef.current = id;
    setActiveId(id);
    setFiles({});
    setLiveUrl(null);
    setError(null);
    setDeployNote(null);
    setViewing(null);
    setLoading(needHistory);
    try {
      const [msgs, fs, dep] = await Promise.all([
        needHistory ? getMessages(id) : Promise.resolve(null),
        getFiles(id),
        getDeployment(id),
      ]);
      if (seq !== loadSeq.current) return; // you already moved to another project
      if (msgs) {
        loaded.current.add(id);
        patch(id, (s) => ({
          ...s,
          items: msgs.map((m) => ({ kind: "msg", role: m.role, content: m.content })),
        }));
      }
      setFiles(fs);
      setLiveUrl(dep?.url ?? null);
    } catch (err) {
      if (seq === loadSeq.current) fail(err, "Could not load that project.");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    try {
      const project = await createProject(name);
      setProjects((p) => [...p, project]);
      setNewName("");
      await openProject(project.id);
    } catch (err) {
      fail(err, "Could not create the project.");
    }
  }

  // Re-read the files shortly after each agent event, so the preview updates live.
  function scheduleRefresh(id: number) {
    if (activeRef.current !== id) return; // a build in the background: nothing on screen to update
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      getFiles(id)
        .then((fs) => activeRef.current === id && setFiles(fs))
        .catch(() => {});
    }, 300);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || activeId === null || running || busyId !== null || loading) return;

    const id = activeId;
    const controller = new AbortController();
    controllers.current[id] = controller;
    let finished = false; // got a reply or an error from the server
    const startedAt = Date.now();

    setInput("");
    setError(null);
    setViewing(null);
    setNow(startedAt);
    patch(id, (s) => ({
      items: [...s.items, { kind: "msg", role: "user", content: text }, { kind: "steps", steps: [] }],
      running: true,
      startedAt,
      error: null,
    }));

    try {
      await streamChat(
        id,
        text,
        (event) => {
          if (event.type === "tool") {
            patch(id, (s) => ({ ...s, items: addStep(s.items, stepLabel(event.name, event.path)) }));
          } else if (event.type === "review") {
            patch(id, (s) => ({ ...s, items: addStep(s.items, reviewLabel(event.count, event.fixing)) }));
          } else if (event.type === "reply") {
            finished = true;
            patch(id, (s) => ({
              ...s,
              items: [...s.items, { kind: "msg", role: "assistant", content: event.text }],
            }));
          } else {
            finished = true;
            patch(id, (s) => ({ ...s, error: event.message }));
          }
          scheduleRefresh(id);
        },
        controller.signal,
      );
      if (!finished) {
        patch(id, (s) => ({
          ...s,
          error: "The connection closed before the agent finished. Try sending it again.",
        }));
      }
    } catch (err) {
      if (err instanceof AuthError) {
        router.replace("/login");
      } else if ((err as Error).name === "AbortError") {
        patch(id, (s) => ({
          ...s,
          items: [...s.items, { kind: "msg", role: "assistant", content: "Stopped." }],
        }));
      } else {
        const message = messageOf(err, "Something went wrong while building. Try again.");
        patch(id, (s) => ({ ...s, error: message }));
      }
    } finally {
      delete controllers.current[id];
      patch(id, (s) => ({
        ...s,
        running: false,
        // Drop the step group if the agent never used a tool.
        items: s.items.filter((i) => !(i.kind === "steps" && i.steps.length === 0)),
      }));
      if (activeRef.current === id) {
        getFiles(id)
          .then((fs) => activeRef.current === id && setFiles(fs))
          .catch(() => {});
      }
      refreshUsage();
    }
  }

  function restored(id: number, v: Version, fs: Files) {
    if (activeRef.current !== id) return;
    setFiles(fs);
    setViewing(null);
    setDeployNote(`Restored \u201c${v.label}\u201d. Deploy to publish it.`);
  }

  async function restoreViewing() {
    const id = activeId;
    if (id === null || !viewing) return;
    try {
      restored(id, viewing.version, await restoreVersion(id, viewing.version.id));
    } catch (err) {
      if (activeRef.current === id) fail(err, "Could not restore that version.");
    }
  }

  async function deploy() {
    if (activeId === null || deploying) return;
    const id = activeId;
    setDeploying(true);
    setError(null);
    setDeployNote(null);
    try {
      const result = await deployProject(id);
      if (activeRef.current !== id) return; // you switched projects while it deployed
      setLiveUrl(result.url);
      if (!result.live) setDeployNote("Deployed. The link may take a few more seconds to start working.");
    } catch (err) {
      if (activeRef.current === id) fail(err, "Deploy failed. Try again.");
    } finally {
      setDeploying(false);
    }
  }

  const active = projects.find((p) => p.id === activeId);
  const outOfTokens = !!me && !me.usage.unlimited && me.usage.remaining === 0;
  const canDeploy = activeId !== null && "index.html" in files && !running && !deploying && !viewing;

  if (!me) {
    if (!error && wasWaking && !wakeDone) {
      return <WakingScreen seconds={seconds} ready={ready} onContinue={() => setWakeDone(true)} />;
    }
    return <SessionCheck error={error} />;
  }

  return (
    <div className="flex h-screen flex-col bg-bg text-fg lg:flex-row">
      {/* Projects */}
      <aside className="flex w-full shrink-0 flex-col bg-ultra text-white lg:w-64">
        <div className="flex items-center justify-between px-4 py-4">
          <Link href="/" className={`display text-2xl font-extrabold tracking-tight ${focusRing}`}>
            promptly<span className="caret" aria-hidden="true" />
          </Link>
          <ThemeToggle className="text-peri hover:bg-white/10 hover:text-white" />
        </div>

        <nav aria-label="Projects" className="max-h-40 flex-1 overflow-y-auto px-3 lg:max-h-none">
          {projects.length === 0 && <p className="px-2 py-1 text-sm text-peri">No projects yet.</p>}
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => openProject(p.id)}
              aria-current={p.id === activeId}
              className={`mb-1 flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[15px] transition-colors ${focusRing} ${
                p.id === activeId
                  ? "bg-white font-semibold text-night"
                  : "text-peri hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="truncate">{p.name}</span>
              {sessions[p.id]?.running && (
                <>
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full bg-marker motion-safe:animate-pulse"
                  />
                  <span className="sr-only">(building)</span>
                </>
              )}
            </button>
          ))}
        </nav>

        <form onSubmit={addProject} className="flex gap-2 border-t border-white/20 p-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project"
            aria-label="New project name"
            className="min-w-0 flex-1 rounded-md bg-white/10 px-3 py-2 text-[15px] text-white ring-1 ring-white/30 outline-none placeholder:text-peri focus:ring-2 focus:ring-marker"
          />
          <button
            className={`rounded-md border-2 border-night bg-marker px-3 py-2 text-[15px] font-bold text-night shadow-[3px_3px_0_0_var(--color-night)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none ${focusRing}`}
          >
            Add
          </button>
        </form>

        <Account me={me} building={anyRunning} onSignOut={signOut} />
      </aside>

      {/* Chat */}
      <section className="flex min-h-0 w-full flex-1 flex-col border-b border-fg/15 lg:w-[27rem] lg:flex-none lg:border-r lg:border-b-0">
        <header className="truncate border-b border-fg/15 px-4 py-3 text-[15px] font-semibold">
          {active ? active.name : "Pick or create a project"}
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {loading && <p className="text-[15px] text-fg/60">Loading project…</p>}
          {active && !loading && items.length === 0 && !running && (
            <p className="text-[15px] text-fg/60">
              Describe the site you want, for example: “A landing page for a coffee shop called
              Bean There.”
            </p>
          )}
          {items.map((item, i) => {
            if (item.kind === "msg") {
              return (
                <div
                  key={i}
                  className={`max-w-[90%] rounded-lg px-3 py-2 text-[15px] leading-relaxed whitespace-pre-wrap ${
                    item.role === "user"
                      ? "ml-auto bg-ultra text-white"
                      : "bg-raised ring-1 ring-fg/15"
                  }`}
                >
                  {item.content}
                </div>
              );
            }
            // The agent's steps, shown where they happened: between your message and its reply.
            const working = running && i === items.length - 1;
            if (item.steps.length === 0 && !working) return null;
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                {item.steps.map((s, k) => (
                  <span
                    key={s.id}
                    className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs ring-1 ${
                      working && k === item.steps.length - 1
                        ? "bg-marker text-night ring-night/40"
                        : "bg-raised text-fg/70 ring-fg/15"
                    }`}
                  >
                    <span className="inline-block size-1.5 rounded-full bg-accent" />
                    {s.label}
                  </span>
                ))}
                {working && (
                  <span className="text-xs text-fg/60">
                    {item.steps.length === 0 ? "Thinking" : "Working"}… {elapsed}s
                  </span>
                )}
              </div>
            );
          })}
          {(session.error ?? error) && (
            <p className="text-[15px] text-red-600 dark:text-red-400">{session.error ?? error}</p>
          )}
          {deployNote && <p className="text-[15px] text-fg/60">{deployNote}</p>}
          <div ref={chatEnd} />
        </div>

        {busyId !== null && (
          <div className="flex items-center justify-between gap-3 border-t border-fg/15 bg-marker/30 px-4 py-2 text-sm">
            <span className="truncate">“{busyName}” is still building.</span>
            <button
              type="button"
              onClick={() => openProject(busyId)}
              className={`shrink-0 font-semibold underline underline-offset-2 ${focusRing}`}
            >
              Go to it
            </button>
          </div>
        )}
        <form onSubmit={send} className="flex gap-2 border-t border-fg/15 p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={activeId === null || outOfTokens || loading || busyId !== null}
            placeholder={
              outOfTokens
                ? "Daily allowance used. Resets at midnight UTC."
                : busyId !== null
                  ? `Wait for “${busyName}” to finish, or stop it first.`
                  : activeId === null
                  ? "Create a project first"
                  : "Describe your site…"
            }
            aria-label="Message"
            className="min-w-0 flex-1 rounded-md bg-raised px-3 py-2 text-[15px] ring-1 ring-fg/20 outline-none placeholder:text-fg/40 focus:ring-2 focus:ring-ultra disabled:opacity-50 dark:focus:ring-marker"
          />
          {running ? (
            <button
              type="button"
              onClick={() => activeId !== null && controllers.current[activeId]?.abort()}
              className={`rounded-md bg-raised px-4 py-2 text-[15px] font-semibold ring-1 ring-fg/30 hover:bg-fg/10 ${focusRing}`}
            >
              Stop
            </button>
          ) : (
            <button
              disabled={activeId === null || outOfTokens || loading || busyId !== null || !input.trim()}
              className={`rounded-md border-2 border-fg bg-marker px-4 py-2 text-[15px] font-bold text-night shadow-[3px_3px_0_0_var(--color-fg)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none disabled:border-transparent disabled:bg-fg/10 disabled:text-fg/40 disabled:shadow-none ${focusRing}`}
            >
              Send
            </button>
          )}
        </form>
      </section>

      {/* Preview */}
      <section className="flex min-h-0 w-full flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-fg/15 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-raised px-3 py-1.5 font-mono text-xs ring-1 ring-fg/15">
            {liveUrl ? (
              <>
                <span className="inline-block size-1.5 shrink-0 rounded-full bg-emerald-500" />
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate hover:underline"
                >
                  {liveUrl.replace("https://", "")}
                </a>
              </>
            ) : (
              <span className="truncate text-fg/50">
                preview{fileNames.length > 0 && `: ${fileNames.join(", ")}`}
              </span>
            )}
          </div>
          {activeId !== null && (
            <History
              key={activeId}
              projectId={activeId}
              disabled={running || deploying || fileNames.length === 0}
              viewingId={viewing?.version.id ?? null}
              onView={(version, fs) => activeRef.current === activeId && setViewing({ version, files: fs })}
              onRestored={(version, fs) => restored(activeId, version, fs)}
            />
          )}
          <button
            onClick={deploy}
            disabled={!canDeploy}
            title={canDeploy ? "Publish this site" : "Build a site first"}
            className={`shrink-0 rounded-md border-2 border-fg bg-marker px-4 py-1.5 text-[15px] font-bold text-night shadow-[3px_3px_0_0_var(--color-fg)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none disabled:border-transparent disabled:bg-fg/10 disabled:text-fg/40 disabled:shadow-none ${focusRing}`}
          >
            {deploying ? "Deploying…" : liveUrl ? "Redeploy" : "Deploy"}
          </button>
        </header>
        {viewing && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-fg/15 bg-marker/40 px-4 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              Viewing an older version: <strong>{viewing.version.label}</strong>
            </span>
            <button
              type="button"
              onClick={restoreViewing}
              className={`rounded-md border-2 border-fg bg-marker px-2.5 py-0.5 font-bold text-night ${focusRing}`}
            >
              Restore this version
            </button>
            <button
              type="button"
              onClick={() => setViewing(null)}
              className={`font-semibold underline underline-offset-2 ${focusRing}`}
            >
              Back to current
            </button>
          </div>
        )}
        <div className="flex-1 bg-soft">
          {srcDoc ? (
            <iframe
              title="Site preview"
              srcDoc={srcDoc}
              sandbox="allow-scripts"
              className="h-full w-full bg-white"
            />
          ) : (
            <div className="display flex h-full items-center justify-center p-8 text-center text-3xl font-extrabold text-fg/30">
              {loading ? "Loading project…" : active ? "Your site will appear here." : "Pick a project to start."}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
