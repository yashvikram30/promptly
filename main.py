import json
import logging
import mimetypes
import secrets
import time

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import agent
import auth
import db
import deploy
import review

log = logging.getLogger("promptly")

# One build at a time per person. Without this, someone could start several builds in
# different projects, and each would be allowed the whole remaining token allowance.
# It lives in this process's memory, which is correct for a single backend instance.
_active_runs: dict[str, tuple[int, float]] = {}   # user id -> (project id, started at)
RUN_STALE_AFTER = 900                              # seconds: a lock this old is ignored


def _running_project(user_id: str) -> int | None:
    entry = _active_runs.get(user_id)
    if entry and time.time() - entry[1] < RUN_STALE_AFTER:
        return entry[0]
    return None
ERROR_MESSAGE = "Something went wrong while building. Try sending your message again."

app = FastAPI(title="Promptly")
db.init_db()
app.include_router(auth.router)


class ChatRequest(BaseModel):
    msg: str = Field(min_length=1, max_length=4000)


class ProjectRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)


def owned_project(user: dict, project_id: int) -> dict:
    """The project if it belongs to this user. Anyone else's looks like a 404."""
    project = db.get_project(user["id"], project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/warm")
def warm():
    """Wakes the database (Neon sleeps when idle). The web app calls this as soon as a
    page opens, so the first real request is fast. /health stays free of database work."""
    with db.connect() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok"}


@app.get("/usage")
def usage(user: dict = Depends(auth.require_user)):
    return auth.usage_for(user)


@app.post("/projects")
def create_project(req: ProjectRequest, user: dict = Depends(auth.require_user)):
    project_id = db.create_project(user["id"], req.name)
    return {"id": project_id, "name": req.name}


@app.get("/projects")
def get_projects(user: dict = Depends(auth.require_user)):
    return db.list_projects(user["id"])


@app.get("/projects/{project_id}/messages")
def get_messages(project_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    return db.list_messages(project_id)


@app.get("/projects/{project_id}/files")
def get_files(project_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    return db.get_all_files(project_id)


MAX_REVIEW_ROUNDS = 2      # how many times problems are sent back to the builder
FIX_PROMPT = (
    "An automatic check of the site you just built found these problems:\n{problems}\n\n"
    "Fix them by editing the files. Then reply with one short sentence saying what you changed."
)


def build_with_review(project_id: int, msg: str, history: list[dict], budget: int | None):
    """Run the builder, then check the files it wrote. If the check finds problems, send them
    back to the builder, up to MAX_REVIEW_ROUNDS times. Yields the same events as the builder,
    plus {"type": "review", "count", "fixing"} after each check.

    Only the last reply is sent. The tokens of every round are counted."""
    prompt, convo, used = msg, history, 0
    reply = ""
    for round_no in range(MAX_REVIEW_ROUNDS + 1):
        left = None if budget is None else budget - used
        reply, wrote = "", False
        for event in agent.stream_agent(project_id, prompt, convo, left):
            if event["type"] == "usage":
                used += event["tokens"]
                yield event
                continue
            if event["type"] == "reply":
                reply = event["text"]          # held back until the review is done
                continue
            if event["type"] == "tool" and event["name"] == "write_file":
                wrote = True
            yield event

        if not wrote:
            break                              # nothing was written, so there is nothing to check
        problems = review.check_site(db.get_all_files(project_id))
        has_budget = budget is None or budget - used > 0
        fixing = bool(problems) and round_no < MAX_REVIEW_ROUNDS and has_budget
        yield {"type": "review", "count": len(problems), "fixing": fixing}
        if not fixing:
            break
        log.info("review round %s found %s problems in project %s", round_no + 1, len(problems), project_id)
        convo = convo + [{"role": "user", "content": prompt}, {"role": "assistant", "content": reply}]
        prompt = FIX_PROMPT.format(problems="\n".join(f"- {p}" for p in problems))
    yield {"type": "reply", "text": reply}


@app.get("/projects/{project_id}/versions")
def get_versions(project_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    return db.list_versions(project_id)


@app.get("/projects/{project_id}/versions/{version_id}/files")
def get_version_files(project_id: int, version_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    files = db.get_version_files(project_id, version_id)
    if files is None:
        raise HTTPException(status_code=404, detail="Version not found")
    return files


@app.post("/projects/{project_id}/versions/{version_id}/restore")
def restore_version(project_id: int, version_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    if _running_project(user["id"]) == project_id:
        raise HTTPException(
            status_code=409,
            detail="This project is still building. Stop it or wait, then restore.",
        )
    if not db.restore_version(project_id, version_id):
        raise HTTPException(status_code=404, detail="Version not found")
    return db.get_all_files(project_id)


@app.post("/projects/{project_id}/chat/stream")
def chat_stream(project_id: int, req: ChatRequest, user: dict = Depends(auth.require_user)):
    # Every check happens BEFORE streaming starts: after the first byte the status is fixed at 200.
    owned_project(user, project_id)

    allowance = auth.usage_for(user)
    if not allowance["unlimited"] and allowance["remaining"] <= 0:
        raise HTTPException(
            status_code=429,
            detail="You've used today's token allowance. It resets at midnight UTC.",
        )
    if _running_project(user["id"]) is not None:
        raise HTTPException(
            status_code=409,
            detail="Another build is still running. Wait for it to finish, or stop it, then try again.",
        )
    budget = None if allowance["unlimited"] else allowance["remaining"]
    history = db.list_messages(project_id)

    def event_stream():
        reply = ""
        used = 0
        try:
            _active_runs[user["id"]] = (project_id, time.time())
            for event in build_with_review(project_id, req.msg, history, budget):
                if event["type"] == "usage":
                    used += event["tokens"]     # bookkeeping only, not sent to the browser
                    continue
                if event["type"] == "reply":
                    reply = event["text"]
                yield f"data: {json.dumps(event)}\n\n"   # one server-sent event
            if reply:
                db.save_message(project_id, "user", req.msg)
                db.save_message(project_id, "assistant", reply)
        except Exception:
            # The status line (200) is already sent, so tell the browser inside the stream.
            # The details go to the server log, never to the user.
            log.exception("agent run failed for project %s", project_id)
            yield "data: " + json.dumps({"type": "error", "message": ERROR_MESSAGE}) + "\n\n"
        finally:
            # Runs on success, on errors and when the browser disconnects mid-run.
            if _active_runs.get(user["id"], (None,))[0] == project_id:
                del _active_runs[user["id"]]
            db.add_usage(user["id"], used)
            try:
                # Save what the build produced as a version. Skipped if no file changed.
                db.snapshot_project(project_id, " ".join(req.msg.split()))
            except Exception:
                log.exception("could not save a version for project %s", project_id)

    return StreamingResponse(event_stream(), media_type="text/event-stream")


DEPLOY_COOLDOWN = 20          # seconds a user must wait between deploys
_last_deploy: dict[str, float] = {}


@app.get("/projects/{project_id}/deployment")
def get_deployment(project_id: int, user: dict = Depends(auth.require_user)):
    owned_project(user, project_id)
    return db.get_deployment(project_id)      # {"vercel_name", "url"} or null


@app.post("/projects/{project_id}/deploy")
def deploy_project(project_id: int, user: dict = Depends(auth.require_user)):
    """Publish the project's files. Only ever called by a user clicking Deploy."""
    owned_project(user, project_id)

    files = db.get_all_files(project_id)
    if "index.html" not in files:
        raise HTTPException(status_code=400, detail="Nothing to deploy yet: there is no index.html.")

    wait = DEPLOY_COOLDOWN - (time.monotonic() - _last_deploy.get(user["id"], -1e9))
    if wait > 0:
        raise HTTPException(status_code=429, detail=f"Please wait {int(wait) + 1}s before deploying again.")
    _last_deploy[user["id"]] = time.monotonic()

    # Redeploys reuse the same Vercel project name, so the public link stays the same.
    existing = db.get_deployment(project_id)
    name = existing["vercel_name"] if existing else f"site-{project_id}-{secrets.token_hex(3)}"

    try:
        url = deploy.deploy_site(name, files)
    except deploy.DeployError as err:
        raise HTTPException(status_code=502, detail=str(err))

    db.save_deployment(project_id, name, url)
    return {"url": url, "live": deploy.wait_until_live(url)}


@app.get("/preview/{project_id}/{path:path}")
def preview(project_id: int, path: str, user: dict = Depends(auth.require_user)):
    """Serve one generated file so the site can be opened in the browser."""
    owned_project(user, project_id)

    path = path or "index.html"
    content = db.get_file(project_id, path)
    if content is None:
        raise HTTPException(status_code=404, detail=f"File not found: {path}")

    media_type = mimetypes.guess_type(path)[0] or "text/plain"
    # Generated files are untrusted. "sandbox" makes the browser treat this page as
    # a foreign origin, so its scripts cannot use the user's cookies to call our API.
    return Response(
        content,
        media_type=media_type,
        headers={
            "Content-Security-Policy": "sandbox allow-scripts",
            "X-Content-Type-Options": "nosniff",
        },
    )
