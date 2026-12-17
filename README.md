# Promptly

Describe a website in a chat. An AI agent writes the files while you watch, shows a live preview, and one click deploys it to a public URL.

## How it works

```mermaid
flowchart LR
    B[Browser: Next.js UI] -->|/api/*| F[FastAPI]
    F --> A[Agent loop: LLM + tools]
    A --> T[write_file / read_file / list_files]
    T --> D[(PostgreSQL: projects, files, messages)]
    F -->|Deploy click| V[Vercel deployments API]
```

- **Agent loop** (`agent.py`): the model asks for a tool, the code runs it, the result goes back, until the site is done. Capped at 12 steps.
- **Tools** (`tools.py`): three file tools. Paths are validated, sizes are capped, and the model never sees a project id, so it cannot touch another user's files.
- **Streaming** (`main.py`): progress is sent as server-sent events, so the UI shows "Writing style.css..." live.
- **Sign in with Google** (`auth.py`): OAuth with PKCE, then a random session cookie (only its hash is stored). Every route requires it. Every query filters by user, and routes return 404 for projects that are not yours.
- **Daily token limit**: each model call's token usage is added to the user's total for the UTC day. A run stops when the allowance runs out, and new runs are refused with a 429. Admins have no limit.
- **Preview**: a sandboxed iframe built from the saved files.
- **Deploy** (`deploy.py`): only a user click calls it. The agent has no deploy tool.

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
| `DAILY_TOKEN_LIMIT` | Tokens per user per UTC day. Default 200000 |
| `DATABASE_URL` | PostgreSQL connection string, for example from a free [Neon](https://neon.tech) project (keep `?sslmode=require`) |
| `VERCEL_TOKEN` | Deploying generated sites. Optional: without it, Deploy returns an error |

### Web app (`web/`)

| Variable | What for |
|---|---|
| `BACKEND_URL` | Address of the FastAPI backend. Not a secret. Optional locally (defaults to `http://127.0.0.1:8000`), required for a production build. It is read at build time, so redeploy after changing it. |

## Known limits

- Static sites only (HTML, CSS, JavaScript). No server-side code.
- Generated JavaScript is previewed in a sandbox but is not scanned or reviewed.
- A run can overshoot the daily allowance by one model call, because usage is known only after each call.
