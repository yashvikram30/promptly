// Thin wrappers around the FastAPI backend (reached through the /api rewrite).

export type Project = { id: number; name: string };
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type Files = Record<string, string>;

// Events sent by POST /projects/{id}/chat/stream
export type AgentEvent =
  | { type: "tool"; name: string; path: string }
  | { type: "review"; count: number; fixing: boolean }
  | { type: "reply"; text: string }
  | { type: "error"; message: string };

/** The session is missing or expired: the page should send the user to /login. */
export class AuthError extends Error {
  constructor() {
    super("Please sign in.");
    this.name = "AuthError";
  }
}

/** Turns a failed response into an error with the server's own explanation. */
async function failure(res: Response, fallback: string): Promise<Error> {
  if (res.status === 401) return new AuthError();
  const body = await res.json().catch(() => ({}));
  return new Error(typeof body.detail === "string" ? body.detail : `${fallback} (${res.status})`);
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw await failure(res, "Request failed");
  return res.json() as Promise<T>;
}

export type Usage = {
  used: number;
  limit: number | null;
  remaining: number | null;
  unlimited: boolean;
};
export type Me = { email: string; name: string; picture: string; admin: boolean; usage: Usage };

export const getMe = () => fetch("/api/auth/me").then(json<Me>);
export const getUsage = () => fetch("/api/usage").then(json<Usage>);
export const logout = () => fetch("/api/auth/logout", { method: "POST" });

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
  if (!res.ok) throw await failure(res, "Request failed");
  if (!res.body) throw new Error("The server sent no data.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  // One event = one "data: {...}" block. A block we cannot read is skipped, not fatal.
  const emit = (block: string) => {
    const line = block.split("\n").find((l) => l.startsWith("data: "));
    if (!line) return;
    let event: AgentEvent;
    try {
      event = JSON.parse(line.slice(6)) as AgentEvent;
    } catch {
      return; // malformed event: skip it
    }
    onEvent(event);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    // Normalise line endings, because a proxy may turn "\n" into "\r\n".
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

    const blocks = buffer.split("\n\n"); // blocks end with a blank line
    buffer = blocks.pop() ?? ""; // the last piece may be incomplete: keep it
    blocks.forEach(emit);
  }
  if (buffer.trim()) emit(buffer); // the stream ended without a final blank line
}

export type Deployment = { vercel_name: string; url: string } | null;

export const getDeployment = (id: number) =>
  fetch(`/api/projects/${id}/deployment`).then(json<Deployment>);

/** Publishes the project. Only ever called from a button click, never by the agent. */
export async function deployProject(id: number): Promise<{ url: string; live: boolean }> {
  const res = await fetch(`/api/projects/${id}/deploy`, { method: "POST" });
  if (!res.ok) throw await failure(res, "Deploy failed");
  return res.json();
}

// Version history: a full copy of the files is saved after each build.
export type VersionFile = { path: string; status: "A" | "M" | "D"; add: number; del: number };
export type Version = {
  id: number;
  label: string;
  hash: string; // short content hash, like a git commit id
  created_at: string;
  files: VersionFile[]; // what this version changed compared with the one before it
  add: number; // lines added in total
  del: number; // lines removed in total
  current: boolean;
};

export const listVersions = (id: number) =>
  fetch(`/api/projects/${id}/versions`).then(json<Version[]>);

export const getVersionFiles = (id: number, versionId: number) =>
  fetch(`/api/projects/${id}/versions/${versionId}/files`).then(json<Files>);

export const restoreVersion = (id: number, versionId: number) =>
  fetch(`/api/projects/${id}/versions/${versionId}/restore`, { method: "POST" }).then(json<Files>);
