# 2. Concepts behind the project

For each idea: what it is, where it lives here, and the trap to avoid.

## 1. Tool calling and the agent loop
An LLM can only produce text. **Tool calling** lets it produce a structured request ("call `write_file` with `path` and `content`") instead. Your code runs the function and returns the result as a message. Repeating that until the model stops asking for tools is an **agent loop**.

- **Here:** `agent.py`. Tools are described to the model as JSON schemas in `TOOLS`. The loop is capped at `MAX_STEPS = 12`.
- **Why a cap:** a model can loop forever or burn tokens. Always bound loops.
- **Trap:** the model's arguments are untrusted input, like form data from a stranger. Validate every one (`safe_path`) and parse JSON defensively (`run_tool` returns an error string for bad JSON or unknown tools, so the model can recover).
- **Design choice:** the model never receives the project id. The code injects it. That removes a whole class of "the model touched someone else's data" bugs.

## 2. The system prompt is not a security boundary
The system prompt tells the model how to behave (build static sites, read before editing, link CSS and JS). But a prompt can be ignored or overridden by a user message. Anything that must be true is enforced **in code**: path checks, size limits, per-user queries, the token limit, no deploy tool.

Rule of thumb: prompts guide, code guarantees.

## 3. Streaming with server-sent events (SSE)
SSE is one long HTTP response where the server writes `data: {...}\n\n` frames over time.

| Option | Direction | Good for |
|---|---|---|
| Polling | client asks repeatedly | simple, wasteful |
| **SSE** | server to client | progress and token streams (used here) |
| WebSocket | both ways | chat apps, games, collaboration |

- **Here:** a Python generator in `agent.py` yields dicts, `main.py` wraps them in `StreamingResponse`, and `web/lib/api.ts` reads them with `fetch` plus a stream reader (`EventSource` cannot POST).
- **Trap 1:** once the first byte is sent, the status code is already 200. If something fails halfway you cannot change it, so send an `error` **event** and let the UI show it.
- **Trap 2:** frames can be split across network chunks and may use `\r\n`. The reader buffers and handles both, and handles an unfinished last event.

## 4. FastAPI patterns used
- **Dependency injection:** `Depends(auth.require_user)` runs before the route and gives it the current user. Auth is written once.
- **Request models:** Pydantic classes validate JSON bodies and generate the `/docs` page for free.
- **Sync routes run in a thread pool.** Plain `def` routes (most of ours) do not block the event loop. Blocking calls inside an `async def` route would.
- **Generators for streaming:** a route returns `StreamingResponse(generator)`.
- **Startup:** create tables with `CREATE TABLE IF NOT EXISTS` so a fresh database just works.

## 5. OAuth 2.0 login with PKCE, and sessions
You never see the user's Google password. The flow:

1. Send the user to Google with `client_id`, `redirect_uri`, a random **state** and a **PKCE challenge**.
2. Google sends them back with a one-time `code`.
3. The backend swaps the `code` for tokens, proving it started the flow with the PKCE **verifier**.
4. It reads the user's profile and creates **its own session**.

- **state** stops cross-site request forgery on the callback. **PKCE** stops a stolen `code` from being used by someone else.
- **Session cookie:** random token, stored hashed in the database (a leaked database does not leak usable sessions). Flags: `HttpOnly` (JavaScript cannot read it), `Secure` (HTTPS only; we turn it on when `PUBLIC_URL` is https), `SameSite=Lax` (not sent on cross-site POSTs).
- **404 instead of 403** for other people's projects, so you cannot learn which ids exist.
- **Trap:** the redirect URI must match exactly what is registered in Google Cloud, including the scheme and path. Production and localhost are separate entries.

## 6. Multi-tenancy
Every query that touches user data includes the user id (`WHERE id = %s AND user_id = %s`). The routes call `owned_project` first. There is no "admin sees all" shortcut in queries; admin only changes the token limit.

## 7. Token accounting
LLM APIs bill by tokens, and the response reports `usage.total_tokens`. We add it to `usage_daily` (one row per user per UTC day, updated with an upsert).

- **Limit check:** before starting a run and between loop rounds.
- **Known gap:** usage is only known after a call, so a run can overshoot by one call.
- **Cost shape:** each loop step resends the whole conversation, so cost grows with the number of steps and the size of the files the agent reads. In our screenshot session three builds used about 90% of a 200k allowance. This is the main motivation for RAG and context trimming (see file 5).

## 8. Running untrusted code safely
The agent writes JavaScript and we run it in the user's browser. Treat that code as hostile.

- **Origin:** browsers isolate pages by origin (scheme + host + port). Code on our origin can call our API with the user's cookie.
- **`<iframe sandbox="allow-scripts">`** without `allow-same-origin` gives the frame an **opaque origin**: no cookies, no storage, cannot read our responses.
- **`srcdoc` quirk:** a `srcdoc` page has no URL, so relative links resolve against the parent page (see bug 2 in file 3). We add a guard script.
- **CSP `sandbox` header** on the backend `/preview` route gives the same isolation if someone opens that URL directly.
- **What this does not stop:** the sandboxed page can still make requests to other sites (including ours, without cookies), mine crypto, or show a phishing form. A fuller answer needs scanning, a separate domain for previews, and a CSP for `connect-src`. That is future scope.

## 9. The review loop (verification)
Models make mistakes they could catch by looking at their own output. **Generate, check, fix** is a general pattern.

- **Deterministic checks first.** Our checker is plain Python: it is fast, free, repeatable and never hallucinates. Use an LLM judge only for what code cannot check (is this design nice?).
- **Bounded:** at most two fix rounds, and only while the token budget allows.
- **Visible:** the UI shows the review result as a step, so the user can see it work.

## 10. Versioning by content
Each build that changed files is saved as a snapshot of all files plus a short hash of the content. If the content is identical to the latest version, nothing is saved. We keep 30 per project so storage stays bounded. Diff stats are computed on read by comparing a version with the previous one.

## 11. Concurrency and its limits
`_active_runs` is a dict in the server's memory: user id to (project id, start time). It gives one build per user and returns 409 for a second. A lock older than 900 seconds is treated as stale so a crashed run cannot block a user forever.

- **Limit:** it only works with one server process. With several workers or servers you need a shared store (Redis, or a row in Postgres).
- **Related UI decision:** switching projects must not cancel a build, so the UI keeps a map of per-project sessions instead of one global chat state.

## 12. Deployment topology
| Piece | Choice | Why | Gotcha |
|---|---|---|---|
| UI | Vercel | Natural home for Next.js | `BACKEND_URL` is read at build time |
| API | Render free, Docker | Free, runs Python | Sleeps when idle, about 1 minute to wake |
| DB | Neon | Free serverless Postgres | Needs `sslmode=require`; the first query after idle is slower |

- **Rewrites as a proxy:** the browser only talks to the Vercel domain. No CORS setup, and cookies work.
- **Cold start mitigation:** warm the backend while the user reads the landing page, and show a friendly waiting screen if it is still asleep.
- **Docker:** the image only contains files listed in the `COPY` line. A new module that is not listed crashes the app at startup (bug 1).

## 13. Secrets
- Keys live in `.env` locally (git-ignored) and in the host's dashboard in production. `render.yaml` lists secret names with `sync: false`, never values.
- Never paste a key into chat, an issue or a screenshot. If it leaks, rotate it.
- `.env.example` documents the names with empty values.
