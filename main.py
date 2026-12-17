import json
import mimetypes
import secrets
import time
import uuid
from fastapi import FastAPI, Request, Response, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import db
import agent
import deploy

app = FastAPI(title="Promptly")
db.init_db()

class ChatRequest(BaseModel):
    msg: str

class ProjectRequest(BaseModel):
    name: str

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/chat")
def chat(req: ChatRequest):
    return {"reply": f"You said: {req.msg}"}

def get_user_id(request: Request, response: Response) -> str:
    uid = request.cookies.get("uid")
    if not uid:
        uid = uuid.uuid4().hex
        response.set_cookie("uid", uid, httponly=True, samesite="lax")
    return uid

@app.post("/projects")
def create_project(req: ProjectRequest, request: Request, response: Response):
    user_id = get_user_id(request, response)
    project_id = db.create_project(user_id, req.name)
    return {"id": project_id, "name": req.name}

@app.get("/projects")
def get_projects(request: Request, response: Response):
    user_id = get_user_id(request, response)
    return db.list_projects(user_id)

@app.post("/projects/{project_id}/chat")
def chat_in_project(project_id: int, req: ChatRequest, request: Request, response: Response):
    user_id = get_user_id(request, response)
    project = db.get_project(user_id, project_id)
    if project is None: 
        raise HTTPException(status_code=404, detail="Project not found")
    
    history = db.list_messages(project_id)
    reply = agent.run_agent(project_id, req.msg, history)
    
    if reply: 
        # saving user message
        db.save_message(project_id, "user", req.msg )
        # saving agent reply
        db.save_message(project_id, "assistant", reply)
    
    return {"reply": reply}

@app.get("/projects/{project_id}/messages")
def get_messages(project_id: int, request: Request, response: Response):
    user_id = get_user_id(request, response)
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return db.list_messages(project_id)


@app.get("/projects/{project_id}/files")
def get_files(project_id: int, request: Request, response: Response):
    user_id = get_user_id(request, response)
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return db.get_all_files(project_id)


@app.post("/projects/{project_id}/chat/stream")
def chat_stream(project_id: int, req: ChatRequest, request: Request, response: Response):
    user_id = get_user_id(request, response)
    # Check ownership BEFORE streaming starts: after the first byte the status is fixed at 200.
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")

    history = db.list_messages(project_id)

    def event_stream():
        reply = ""
        for event in agent.stream_agent(project_id, req.msg, history):
            if event["type"] == "reply":
                reply = event["text"]
            yield f"data: {json.dumps(event)}\n\n"   # one server-sent event
        if reply:
            db.save_message(project_id, "user", req.msg)
            db.save_message(project_id, "assistant", reply)

    return StreamingResponse(event_stream(), media_type="text/event-stream")


DEPLOY_COOLDOWN = 20          # seconds a user must wait between deploys
_last_deploy: dict[str, float] = {}


@app.get("/projects/{project_id}/deployment")
def get_deployment(project_id: int, request: Request, response: Response):
    user_id = get_user_id(request, response)
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return db.get_deployment(project_id)      # {"vercel_name", "url"} or null


@app.post("/projects/{project_id}/deploy")
def deploy_project(project_id: int, request: Request, response: Response):
    """Publish the project's files. Only ever called by a user clicking Deploy."""
    user_id = get_user_id(request, response)
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")

    files = db.get_all_files(project_id)
    if "index.html" not in files:
        raise HTTPException(status_code=400, detail="Nothing to deploy yet: there is no index.html.")

    wait = DEPLOY_COOLDOWN - (time.monotonic() - _last_deploy.get(user_id, -1e9))
    if wait > 0:
        raise HTTPException(status_code=429, detail=f"Please wait {int(wait) + 1}s before deploying again.")
    _last_deploy[user_id] = time.monotonic()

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
def preview(project_id: int, path: str, request: Request, response: Response):
    """Serve one generated file so the site can be opened in the browser."""
    user_id = get_user_id(request, response)
    if db.get_project(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found")

    path = path or "index.html"
    content = db.get_file(project_id, path)
    if content is None:
        raise HTTPException(status_code=404, detail=f"File not found: {path}")

    media_type = mimetypes.guess_type(path)[0] or "text/plain"
    # TODO (before real users): generated JS runs on our origin and could call our
    # API as the user. Fix by serving previews from a separate origin or inside a
    # sandboxed iframe (Step 5), or by deploying them (Step 6).
    return Response(content, media_type=media_type)
