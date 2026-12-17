# Promptly

Describe a website in a chat. An AI agent writes the files while you watch, checks its own work, shows a live preview, and one click deploys it to a public URL.

**Live:** https://promptly-alpha-one.vercel.app (sign in with Google; each user has a daily token allowance)

![Landing page](docs/screenshots/landing-light.png)

![The studio: chat on the left, the agent's steps, and the live preview on the right](docs/screenshots/studio-build.png)

## What it does

- **Builds sites from chat.** The agent lists, reads and writes files (HTML, CSS, JavaScript) and replies when it is done.
- **Streams its work.** The UI shows each step as it happens (`Writing style.css`...) in a collapsible list, like a thinking panel.
- **Checks its own output.** After a build, a small checker looks for dead `#anchors`, missing files, images without `alt` and a missing viewport tag. Problems go back to the agent to fix, up to two rounds.
- **Keeps history like git.** Every build is saved as a version with a short hash and per-file `+/-` line counts. View any version, or restore it.
- **Deploys on click.** One button publishes the site to Vercel and returns a public link. The agent has no deploy tool.
- **Is multi-user.** Google sign-in, per-user projects and a daily token limit (admins are unlimited).

![Version history drawn like a git log](docs/screenshots/studio-history.png)

Dark mode is built in:

![Landing page in dark mode](docs/screenshots/landing-dark.png)

## How it works

```mermaid
flowchart LR
    B[Browser: Next.js on Vercel] -->|/api/* rewrite| F[FastAPI on Render]
    F --> A[Agent loop: Gemini + tools]
    A --> T[list_files / read_file / write_file]
    A --> R[Review: check the site, send problems back]
    T --> D[(Neon PostgreSQL)]
    F --> D
    F -->|Deploy click| V[Vercel deployments API]
    B -->|Sign in| G[Google OAuth]
```

- **Agent loop** (`agent.py`): the model asks for a tool, the code runs it, the result goes back, until the site is done. Capped at 12 steps per round.
- **Tools** (`tools.py`): three file tools. Paths are validated, sizes are capped, and the model never sees a project id, so it cannot touch another user's files.
- **Review loop** (`review.py`, `main.py`): plain Python, no AI. It reads the saved files, lists up to 12 problems and sends them back to the builder.
- **Streaming** (`main.py`): progress is sent as server-sent events. If a run fails halfway, an `error` event is sent, because the HTTP status is already 200 by then.
- **Sign in with Google** (`auth.py`): OAuth with PKCE, then a random session cookie (only its hash is stored). Every route requires it. Every query filters by user, and routes return 404 for projects that are not yours.
- **Daily token limit**: each model call's token usage is added to the user's total for the UTC day. A run stops when the allowance runs out, and new runs are refused with a 429.
- **One build at a time per user**: a second build gets a 409 until the first finishes. Switching projects in the UI does not stop a build.
- **Versions** (`db.py`): a snapshot after each build that changed files, capped at 30 per project, with duplicates skipped.
- **Preview**: a sandboxed iframe (`allow-scripts` only) built from the saved files. A small guard script keeps links and forms inside it from navigating the frame. The backend `/preview` route also sends a `sandbox` CSP.
- **Deploy** (`deploy.py`): only a user click calls it.

## Run it

Needs Python 3.12 and Node 20+.

```bash
# 1. backend
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env        # then fill in the keys
.venv/bin/uvicorn main:app --reload

# 2. frontend (second terminal)
cd web && npm install && npm run dev
```

Open http://localhost:3000.

Upgrading from the old SQLite version? Run `.venv/bin/python migrate_sqlite.py` once to copy `app.db` into Postgres. It only reads the SQLite file and is safe to run twice. Then sign in once and run `.venv/bin/python claim_legacy.py you@gmail.com` to move your old projects to your Google account.

## Configuration (`.env`)

| Variable | What for |
|---|---|
| `GEMINI_API_KEY` | The model (Gemini through its OpenAI-compatible endpoint) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google. Create an OAuth client (Web application) and add `http://localhost:3000/api/auth/google/callback` as an authorized redirect URI |
| `PUBLIC_URL` | Where the Next.js app is served. Default `http://localhost:3000` |
| `ADMIN_EMAILS` | Comma-separated emails with no daily token limit |
| `DAILY_TOKEN_LIMIT` | Tokens per user per UTC day. Default 200000 (a blank value also means the default) |
| `DATABASE_URL` | PostgreSQL connection string, for example from a free [Neon](https://neon.tech) project (keep `?sslmode=require`) |
| `VERCEL_TOKEN` | Deploying generated sites. Optional: without it, Deploy returns an error |

### Web app (`web/`)

| Variable | What for |
|---|---|
| `BACKEND_URL` | Address of the FastAPI backend. Not a secret. Optional locally (defaults to `http://127.0.0.1:8000`), required for a production build. It is read at build time, so redeploy after changing it. |

## Hosting

| Part | Where | Notes |
|---|---|---|
| UI (`web/`) | Vercel | Set `BACKEND_URL` to the Render address, then redeploy |
| API | Render (Docker, free plan) | `render.yaml` is the blueprint. The `Dockerfile` copies a fixed list of files, so a new Python module must be added to its `COPY` line |
| Database | Neon (free) | Serverless Postgres |

The free Render plan sleeps when idle and takes about a minute to wake. The UI pings `/api/warm` while you read the landing page, and shows a waiting screen with a small dino game if the backend is still asleep.

## Learn from this project

The [`learn/`](learn/README.md) folder explains how everything works, the bugs we hit and how we fixed them, and interview questions with answers.

## Future scope

Things I plan to add after I learn more about them:

- **Guardrails and safety.** Screen user prompts and the generated code for prompt injection and abuse, block risky patterns in generated JavaScript, add rate limits on top of the token limit, and log what the agent did.
- **RAG for context and history.** Today the agent re-reads whole files and the chat history grows every turn, which is expensive (three builds used about 90% of a 200k allowance in my screenshot session). Retrieve only the relevant files and past messages instead.
- **Evals.** A fixed set of prompts, scored automatically (does the site open, do the links work, does the review pass), to compare models and prompt changes.
- **More agents as separate offerings.** A research agent with citations, and a slide deck agent, on the same auth, token and deploy platform.
- **Background jobs.** Let a build continue after a page refresh or a closed tab, with a queue and workers instead of one in-memory lock.
- **Smaller things.** Choose the model with an env var (`GEMINI_MODEL`), a click-through code diff per file in History, and measuring the Render cold start.

## Known limits

- Static sites only (HTML, CSS, JavaScript). No server-side code.
- Generated JavaScript is previewed in a sandbox but is not scanned or reviewed for safety. The review loop checks for broken links, not for harmful code.
- The preview can show only one page. Links to other pages (`about.html`) are blocked in the preview and work after you deploy.
- A run can overshoot the daily allowance by one model call, because usage is known only after each call.
- The one-build-at-a-time lock lives in the server's memory, so it only works with a single backend process.
