// Thin wrappers around the FastAPI backend (reached through the /api rewrite).

export type Project = { id: number; name: string };
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type Files = Record<string, string>;

// Events sent by POST /projects/{id}/chat/stream
export type AgentEvent =
  | { type: "tool"; name: string; path: string }
  | { type: "reply"; text: string };

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json() as Promise<T>;
}

export const listProjects = () => fetch("/api/projects").then(json<Project[]>);

export const createProject = (name: string) =>
  fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  }).then(json<Project>);

export const getMessages = (id: number) =>
  fetch(`/api/projects/${id}/messages`).then(json<ChatMessage[]>);

export const getFiles = (id: number) =>
  fetch(`/api/projects/${id}/files`).then(json<Files>);

/**
 * Sends a message and calls onEvent for every server-sent event as it arrives.
 * Pass an AbortSignal to let the user stop a run.
 */
export async function streamChat(
  id: number,
  msg: string,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/projects/${id}/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ msg }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // One event = one "data: {...}" block, ended by a blank line.
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? ""; // the last piece may be incomplete: keep it
    for (const block of blocks) {
      const line = block.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)) as AgentEvent);
    }
  }
}

export type Deployment = { vercel_name: string; url: string } | null;

export const getDeployment = (id: number) =>
  fetch(`/api/projects/${id}/deployment`).then(json<Deployment>);

/** Publishes the project. Only ever called from a button click, never by the agent. */
export async function deployProject(id: number): Promise<{ url: string; live: boolean }> {
  const res = await fetch(`/api/projects/${id}/deploy`, { method: "POST" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail ?? `Deploy failed (${res.status})`);
  }
  return res.json();
}
