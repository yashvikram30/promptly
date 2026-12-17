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
  streamChat,
  type ChatMessage,
  type Files,
  type Me,
  type Project,
} from "@/lib/api";
import { useBackendReady } from "@/lib/backend";
import { buildSrcDoc } from "@/lib/preview";
import ThemeToggle from "../theme-toggle";
import { WakingScreen } from "../waking";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marker";

type Step = { id: number; label: string };

function stepLabel(name: string, path: string): string {
  if (name === "write_file") return `Writing ${path}`;
  if (name === "read_file") return `Reading ${path}`;
  if (name === "list_files") return "Checking files";
  return name;
}

function fmt(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

export default function Studio() {
  const router = useRouter();
  const { ready, wasWaking, seconds } = useBackendReady();
  const [wakeDone, setWakeDone] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [files, setFiles] = useState<Files>({});
  const [steps, setSteps] = useState<Step[]>([]);
  const [input, setInput] = useState("");
  const [newName, setNewName] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveUrl, setLiveUrl] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [deployNote, setDeployNote] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEnd = useRef<HTMLDivElement | null>(null);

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
    setError(err instanceof Error && !(err instanceof TypeError) ? err.message : fallback);
  }

  async function signOut() {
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
  }, [messages, steps]);

  const srcDoc = useMemo(() => buildSrcDoc(files), [files]);
  const fileNames = Object.keys(files);

  async function openProject(id: number) {
    abortRef.current?.abort();
    setActiveId(id);
    setSteps([]);
    setError(null);
    setDeployNote(null);
    try {
      const [msgs, fs, dep] = await Promise.all([getMessages(id), getFiles(id), getDeployment(id)]);
      setMessages(msgs);
      setFiles(fs);
      setLiveUrl(dep?.url ?? null);
    } catch (err) {
      fail(err, "Could not load that project.");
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
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      getFiles(id).then(setFiles).catch(() => {});
    }, 300);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || activeId === null || running) return;

    const id = activeId;
    const controller = new AbortController();
    abortRef.current = controller;

    setInput("");
    setError(null);
    setSteps([]);
    setRunning(true);
    setMessages((m) => [...m, { role: "user", content: text }]);

    try {
      await streamChat(
        id,
        text,
        (event) => {
          if (event.type === "tool") {
            setSteps((s) => [...s, { id: s.length, label: stepLabel(event.name, event.path) }]);
          } else {
            setMessages((m) => [...m, { role: "assistant", content: event.text }]);
          }
          scheduleRefresh(id);
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setMessages((m) => [...m, { role: "assistant", content: "Stopped." }]);
      } else {
        fail(err, "Something went wrong while building. Try again.");
      }
    } finally {
      setRunning(false);
      getFiles(id).then(setFiles).catch(() => {});
      refreshUsage();
    }
  }

  async function deploy() {
    if (activeId === null || deploying) return;
    setDeploying(true);
    setError(null);
    setDeployNote(null);
    try {
      const result = await deployProject(activeId);
      setLiveUrl(result.url);
      if (!result.live) setDeployNote("Deployed. The link may take a few more seconds to start working.");
    } catch (err) {
      fail(err, "Deploy failed. Try again.");
    } finally {
      setDeploying(false);
    }
  }

  const active = projects.find((p) => p.id === activeId);
  const outOfTokens = !!me && !me.usage.unlimited && me.usage.remaining === 0;
  const canDeploy = activeId !== null && "index.html" in files && !running && !deploying;

  if (!me) {
    if (!error && wasWaking && !wakeDone) {
      return <WakingScreen seconds={seconds} ready={ready} onContinue={() => setWakeDone(true)} />;
    }
    return (
      <div className="display grid h-screen place-items-center bg-bg px-6 text-center text-lg text-fg/60">
        {error ?? "Checking your session…"}
      </div>
    );
  }

  const pct = me.usage.limit ? Math.min(100, Math.round((me.usage.used / me.usage.limit) * 100)) : 0;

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
              className={`mb-1 block w-full truncate rounded-md px-3 py-2 text-left text-[15px] transition-colors ${focusRing} ${
                p.id === activeId
                  ? "bg-white font-semibold text-night"
                  : "text-peri hover:bg-white/10 hover:text-white"
              }`}
            >
              {p.name}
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

        <div className="border-t border-white/20 p-3">
          <div className="flex items-center gap-2.5">
            {me.picture ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={me.picture} alt="" referrerPolicy="no-referrer" className="size-8 shrink-0 rounded-full" />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20 font-bold">
                {(me.name || me.email).charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[15px] font-semibold">{me.name || me.email}</p>
              <p className="truncate text-xs text-peri">{me.email}</p>
            </div>
            <button
              onClick={signOut}
              className={`shrink-0 rounded-md px-2 py-1 text-xs text-peri underline underline-offset-2 hover:text-white ${focusRing}`}
            >
              Sign out
            </button>
          </div>

          <div className="mt-3 text-xs text-peri">
            {me.usage.unlimited ? (
              <p>
                <span className="rounded bg-marker px-1.5 py-0.5 font-bold text-night">Admin</span>{" "}
                No daily limit
              </p>
            ) : (
              <>
                <div
                  role="progressbar"
                  aria-label="Tokens used today"
                  aria-valuemin={0}
                  aria-valuemax={me.usage.limit ?? 0}
                  aria-valuenow={me.usage.used}
                  className="h-1.5 overflow-hidden rounded-full bg-white/20"
                >
                  <div className="h-full rounded-full bg-marker" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5">
                  {outOfTokens
                    ? "Allowance used. Resets at midnight UTC."
                    : `${fmt(me.usage.used)} of ${fmt(me.usage.limit ?? 0)} tokens used today`}
                </p>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Chat */}
      <section className="flex min-h-0 w-full flex-1 flex-col border-b border-fg/15 lg:w-[27rem] lg:flex-none lg:border-r lg:border-b-0">
        <header className="truncate border-b border-fg/15 px-4 py-3 text-[15px] font-semibold">
          {active ? active.name : "Pick or create a project"}
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {active && messages.length === 0 && !running && (
            <p className="text-[15px] text-fg/60">
              Describe the site you want, for example: “A landing page for a coffee shop called
              Bean There.”
            </p>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[90%] rounded-lg px-3 py-2 text-[15px] leading-relaxed whitespace-pre-wrap ${
                m.role === "user"
                  ? "ml-auto bg-ultra text-white"
                  : "bg-raised ring-1 ring-fg/15"
              }`}
            >
              {m.content}
            </div>
          ))}

          {(running || steps.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {steps.map((s, i) => (
                <span
                  key={s.id}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs ring-1 ${
                    running && i === steps.length - 1
                      ? "bg-marker text-night ring-night/40"
                      : "bg-raised text-fg/70 ring-fg/15"
                  }`}
                >
                  <span className="inline-block size-1.5 rounded-full bg-accent" />
                  {s.label}
                </span>
              ))}
              {running && steps.length === 0 && (
                <span className="text-xs text-fg/60">Thinking…</span>
              )}
            </div>
          )}
          {error && <p className="text-[15px] text-red-600 dark:text-red-400">{error}</p>}
          {deployNote && <p className="text-[15px] text-fg/60">{deployNote}</p>}
          <div ref={chatEnd} />
        </div>

        <form onSubmit={send} className="flex gap-2 border-t border-fg/15 p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={activeId === null || outOfTokens}
            placeholder={
              outOfTokens
                ? "Daily allowance used. Resets at midnight UTC."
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
              onClick={() => abortRef.current?.abort()}
              className={`rounded-md bg-raised px-4 py-2 text-[15px] font-semibold ring-1 ring-fg/30 hover:bg-fg/10 ${focusRing}`}
            >
              Stop
            </button>
          ) : (
            <button
              disabled={activeId === null || outOfTokens || !input.trim()}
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
          <button
            onClick={deploy}
            disabled={!canDeploy}
            title={canDeploy ? "Publish this site" : "Build a site first"}
            className={`shrink-0 rounded-md border-2 border-fg bg-marker px-4 py-1.5 text-[15px] font-bold text-night shadow-[3px_3px_0_0_var(--color-fg)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none disabled:border-transparent disabled:bg-fg/10 disabled:text-fg/40 disabled:shadow-none ${focusRing}`}
          >
            {deploying ? "Deploying…" : liveUrl ? "Redeploy" : "Deploy"}
          </button>
        </header>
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
              {active ? "Your site will appear here." : "Pick a project to start."}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
