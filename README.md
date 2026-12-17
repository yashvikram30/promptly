# Promptly

Describe a website in a chat. An AI agent writes the files while you watch, shows a live preview, and one click deploys it to a public URL.

## How it works

```mermaid
flowchart LR
    B[Browser: Next.js UI] -->|/api/*| F[FastAPI]
    F --> A[Agent loop: LLM + tools]
    A --> T[write_file / read_file / list_files]
    T --> D[(SQLite: projects, files, messages)]
    F -->|Deploy click| V[Vercel deployments API]
```

- **Agent loop** (`agent.py`): the model asks for a tool, the code runs it, the result goes back, until the site is done. Capped at 12 steps.
- **Tools** (`tools.py`): three file tools. Paths are validated, sizes are capped, and the model never sees a project id, so it cannot touch another user's files.
- **Streaming** (`main.py`): progress is sent as server-sent events, so the UI shows "Writing style.css..." live.
- **Per-user projects**: each visitor gets a `uid` cookie. Every query filters by user, and routes return 404 for projects that are not yours.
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

## Configuration (`.env`)

| Variable | What for |
|---|---|
| `GEMINI_API_KEY` | The model (Gemini through its OpenAI-compatible endpoint) |
| `VERCEL_TOKEN` | Deploying generated sites. Optional: without it, Deploy returns an error |

## Known limits

- Static sites only (HTML, CSS, JavaScript). No server-side code.
- Generated JavaScript is previewed in a sandbox but is not scanned or reviewed.
- Storage is SQLite. A hosted version needs Postgres.
- The anonymous cookie is the only identity: there is no login.
