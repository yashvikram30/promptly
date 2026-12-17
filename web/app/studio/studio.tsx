"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createProject,
  deployProject,
  getDeployment,
  getFiles,
  getMessages,
  listProjects,
  streamChat,
  type ChatMessage,
  type Files,
  type Project,
} from "@/lib/api";
import { buildSrcDoc } from "@/lib/preview";

type Step = { id: number; label: string };

function stepLabel(name: string, path: string): string {
  if (name === "write_file") return `Writing ${path}`;
  if (name === "read_file") return `Reading ${path}`;
  if (name === "list_files") return "Checking files";
  return name;
}

export default function Studio() {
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

  // Load this user's projects once.
  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setError("Cannot reach the backend. Is FastAPI running on port 8000?"));
  }, []);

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
    } catch {
      setError("Could not load that project.");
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
    } catch {
      setError("Could not create the project.");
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
        setError("Something went wrong while building. Try again.");
      }
    } finally {
      setRunning(false);
      getFiles(id).then(setFiles).catch(() => {});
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
      setError((err as Error).message);
    } finally {
      setDeploying(false);
    }
  }

  const active = projects.find((p) => p.id === activeId);
  const canDeploy = activeId !== null && "index.html" in files && !running && !deploying;

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      {/* Projects */}
      <aside className="flex w-full shrink-0 flex-col border-b border-zinc-800 lg:w-60 lg:border-r lg:border-b-0">
        <div className="px-4 py-4 text-sm font-semibold tracking-tight">Promptly</div>
        <nav aria-label="Projects" className="max-h-40 flex-1 overflow-y-auto px-2 lg:max-h-none">
          {projects.length === 0 && (
            <p className="px-2 py-1 text-sm text-zinc-500">No projects yet.</p>
          )}
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => openProject(p.id)}
              aria-current={p.id === activeId}
              className={`mb-1 block w-full truncate rounded-md px-3 py-2 text-left text-sm transition-colors ${
                p.id === activeId
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              }`}
            >
              {p.name}
            </button>
          ))}
        </nav>
        <form onSubmit={addProject} className="flex gap-2 border-t border-zinc-800 p-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project"
            aria-label="New project name"
            className="min-w-0 flex-1 rounded-md bg-zinc-900 px-3 py-2 text-sm outline-none ring-1 ring-zinc-800 focus:ring-zinc-600"
          />
          <button className="rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-white">
            Add
          </button>
        </form>
      </aside>

      {/* Chat */}
      <section className="flex min-h-0 w-full flex-1 flex-col border-b border-zinc-800 lg:w-[26rem] lg:flex-none lg:border-r lg:border-b-0">
        <header className="truncate border-b border-zinc-800 px-4 py-3 text-sm text-zinc-400">
          {active ? active.name : "Pick or create a project"}
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {active && messages.length === 0 && !running && (
            <p className="text-sm text-zinc-500">
              Describe the site you want, for example: “A landing page for a coffee shop called
              Bean There.”
            </p>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm leading-relaxed ${
                m.role === "user"
                  ? "ml-auto bg-zinc-100 text-zinc-900"
                  : "bg-zinc-900 text-zinc-200 ring-1 ring-zinc-800"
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
                  className={`rounded-full px-2.5 py-1 font-mono text-xs ring-1 ${
                    running && i === steps.length - 1
                      ? "bg-amber-950 text-amber-300 ring-amber-800"
                      : "bg-zinc-900 text-zinc-400 ring-zinc-800"
                  }`}
                >
                  {s.label}
                </span>
              ))}
              {running && steps.length === 0 && (
                <span className="text-xs text-zinc-500">Thinking…</span>
              )}
            </div>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
          {deployNote && <p className="text-sm text-zinc-400">{deployNote}</p>}
          <div ref={chatEnd} />
        </div>

        <form onSubmit={send} className="flex gap-2 border-t border-zinc-800 p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={activeId === null}
            placeholder={activeId === null ? "Create a project first" : "Describe your site…"}
            aria-label="Message"
            className="min-w-0 flex-1 rounded-md bg-zinc-900 px-3 py-2 text-sm outline-none ring-1 ring-zinc-800 focus:ring-zinc-600 disabled:opacity-50"
          />
          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-md bg-zinc-800 px-4 py-2 text-sm font-medium hover:bg-zinc-700"
            >
              Stop
            </button>
          ) : (
            <button
              disabled={activeId === null || !input.trim()}
              className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-40"
            >
              Send
            </button>
          )}
        </form>
      </section>

      {/* Preview */}
      <section className="flex min-h-0 w-full flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
          <span className="truncate text-sm text-zinc-400">
            Preview{fileNames.length > 0 && ` · ${fileNames.join(", ")}`}
          </span>
          <div className="flex min-w-0 shrink-0 items-center gap-3">
            {liveUrl && (
              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-sm text-emerald-400 hover:underline"
              >
                {liveUrl.replace("https://", "")}
              </a>
            )}
            <button
              onClick={deploy}
              disabled={!canDeploy}
              title={canDeploy ? "Publish this site" : "Build a site first"}
              className="shrink-0 rounded-md bg-emerald-500 px-3 py-1.5 text-sm font-medium text-emerald-950 hover:bg-emerald-400 disabled:bg-transparent disabled:text-zinc-500 disabled:ring-1 disabled:ring-zinc-800"
            >
              {deploying ? "Deploying…" : liveUrl ? "Redeploy" : "Deploy"}
            </button>
          </div>
        </header>
        <div className="flex-1 bg-zinc-900">
          {srcDoc ? (
            <iframe
              title="Site preview"
              srcDoc={srcDoc}
              sandbox="allow-scripts"
              className="h-full w-full bg-white"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-zinc-500">
              {active ? "Your site will appear here." : "No project selected."}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
