# 1. How it works, end to end

Follow one user message through the whole system. Open the files as you read.

## The big picture

```
Browser (Next.js, Vercel)
   │  /api/*  is rewritten by Next.js to the backend, so cookies stay on one origin
   ▼
FastAPI (Render, Docker)  ──►  Gemini (tool calling)
   │                           ▲
   │                           └─ agent loop: model asks for a tool, we run it
   ▼
Neon PostgreSQL: users, sessions, usage_daily, projects, files, messages, versions, deployments
   │
   └──► Vercel deployments API (only when the user clicks Deploy)
```

## Step by step

### 1. The page loads
Vercel serves the Next.js app. Any request to `/api/...` is rewritten (see `web/next.config.ts`) to `BACKEND_URL`. The browser thinks it talks to one site, so the session cookie is a normal same-site cookie. `BACKEND_URL` is read at **build** time, which is why changing it needs a redeploy.

While you read the landing page, the UI calls `/api/warm` so the sleeping Render server wakes up early (`web/app/warmup.tsx`).

### 2. Sign in (`auth.py`)
1. `GET /auth/google/login` creates a random `state` and a PKCE `verifier`, stores them in a short-lived cookie, and redirects to Google.
2. Google redirects back to `/auth/google/callback?code=...&state=...`.
3. The backend checks `state` matches the cookie, exchanges the `code` (plus the verifier) for the user's profile, and upserts the user.
4. It creates a random session token, stores **only its hash** in `sessions`, and sets it as an `HttpOnly`, `SameSite=Lax` cookie (and `Secure` when `PUBLIC_URL` is https).
5. Every later request goes through `require_user`, which looks up the cookie's hash.

### 3. Create a project and send a message
`POST /projects` inserts a row owned by the user. Sending a message calls `POST /projects/{id}/chat/stream` (`main.py`). In order, the route:

1. **Authenticates** (`require_user`).
2. **Checks ownership** (`owned_project`): a project that is not yours returns 404, the same as a project that does not exist.
3. **Checks the token budget**: if today's allowance is used, return 429.
4. **Takes the per-user lock**: if the user already has a build running, return 409.
5. Loads the saved chat history and starts the **stream**.
6. In a `finally` block (so it runs even if the browser disconnects): records the tokens used, saves the messages, snapshots a version if files changed, and releases the lock.

### 4. The agent loop (`agent.py`)
```
messages = [system prompt] + history + [user message]
repeat up to 12 times:
    response = model(messages, tools)
    if the response has tool calls:
        run each tool, append the result as a "tool" message
    else:
        this is the final reply, stop
```
The model never edits anything itself. It only asks: "call `write_file` with these arguments". Our code runs the tool and sends the result back. `run_tool` in `agent.py` dispatches by name and **adds the project id itself**, so the model cannot pick a different project.

### 5. The tools (`tools.py`)
`list_files`, `read_file`, `write_file`. `safe_path` rejects empty paths, a leading `/`, any backslash, a `..` part, and names over 100 characters. `write_file` also refuses content over 200,000 characters. File sizes are capped. All three read and write the `files` table, not the disk.

### 6. The review loop (`review.py`, `build_with_review` in `main.py`)
After a round that wrote files, `review.check_site(files)` runs. It is plain Python (an HTML parser), not an AI. If it finds problems (up to 12), they are sent back to the builder as a new message and the agent runs again. This repeats at most twice, and only while the token budget allows. The UI shows `Review: 3 issues, fixing`, then `Review: no issues`.

### 7. Streaming to the browser
The backend yields small JSON events as they happen: `tool` (a step), `review`, `reply` (the final text) and `error`. `StreamingResponse` sends them as server-sent events. The UI reads the body with `fetch` and a stream reader (`web/lib/api.ts`), because `EventSource` cannot send a POST. After each event it re-reads the files, so the preview updates live.

### 8. The preview (`web/lib/preview.ts`)
The saved files are turned into **one HTML string**: `style.css` and `script.js` are inlined, because a sandboxed frame has no cookies and cannot fetch them. It is shown in an `<iframe sandbox="allow-scripts" srcdoc=...>`. A tiny guard script inside the page handles `#anchor` clicks and blocks navigation.

### 9. History (`db.py`, `web/app/studio/history.tsx`)
After a build that changed files, `snapshot` saves all files as a JSON version with a content digest (identical content is skipped) and keeps the newest 30. `list_versions` compares each version with the one before it to give the `+/-` counts and the A/M/D file list. Restore saves the current files first, so a restore can be undone.

### 10. Deploy (`deploy.py`)
Only `POST /projects/{id}/deploy` (a user click) sends the files to Vercel's deployments API and waits until the site is ready. There is a 20 second cooldown per user. The URL is saved in `deployments`.

## File map

| File | Job |
|---|---|
| `main.py` | All HTTP routes, streaming, the lock, the review loop |
| `agent.py` | Model call, system prompt, tool schemas, `run_tool`, `stream_agent` |
| `tools.py` | The three file tools and `safe_path` |
| `review.py` | The site checker |
| `auth.py` | Google OAuth, sessions, `require_user`, daily usage |
| `db.py` | All SQL: tables, projects, files, messages, versions, usage |
| `deploy.py` | Vercel deployments API |
| `Dockerfile`, `render.yaml` | Backend hosting |
| `web/app/page.tsx` | Landing page |
| `web/app/studio/studio.tsx` | The studio: projects, chat, preview, per-project sessions |
| `web/app/studio/activity.tsx` | The collapsible steps panel |
| `web/app/studio/history.tsx` | The git-log style history |
| `web/lib/api.ts` | Typed fetch helpers and the stream reader |
| `web/lib/preview.ts` | Builds the iframe HTML |
