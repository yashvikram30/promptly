"""Publishes a project's files to Vercel. No FastAPI in here: main.py calls it."""
import base64
import os
import time

import httpx
from dotenv import load_dotenv

load_dotenv()

API = "https://api.vercel.com"


class DeployError(Exception):
    """Something went wrong while deploying. The message is safe to show the user."""


def public_url(name: str) -> str:
    # The project's own production name is public. The "url" Vercel returns
    # in the API response is protected by a login, so we never use that one.
    return f"https://{name}.vercel.app"


def _headers() -> dict:
    token = os.environ.get("VERCEL_TOKEN")
    if not token:
        raise DeployError("Deploying is not set up on this server (missing VERCEL_TOKEN).")
    return {"Authorization": f"Bearer {token}"}


def deploy_site(
    name: str,
    files: dict[str, str],
    client: httpx.Client | None = None,
    wait_seconds: float = 60,
    poll_seconds: float = 2,
) -> str:
    """Send the files to Vercel, wait until the deployment is READY, return its public URL."""
    own_client = client is None
    client = client or httpx.Client(timeout=30)
    try:
        body = {
            "name": name,
            "target": "production",
            "projectSettings": {"framework": None},
            "files": [
                {
                    "file": path,
                    "data": base64.b64encode(content.encode()).decode(),
                    "encoding": "base64",
                }
                for path, content in files.items()
            ],
        }
        r = client.post(f"{API}/v13/deployments", headers=_headers(), json=body)
        if r.status_code >= 300:
            raise DeployError(f"Vercel rejected the deployment (status {r.status_code}).")
        deployment_id = r.json()["id"]
        state = r.json().get("readyState")

        deadline = time.monotonic() + wait_seconds
        while state != "READY":
            if state in ("ERROR", "CANCELED"):
                raise DeployError(f"The deployment failed ({state}).")
            if time.monotonic() > deadline:
                raise DeployError("The deployment took too long. Try again in a minute.")
            time.sleep(poll_seconds)
            check = client.get(f"{API}/v13/deployments/{deployment_id}", headers=_headers())
            state = check.json().get("readyState")
        return public_url(name)
    except httpx.HTTPError:
        raise DeployError("Could not reach Vercel.") from None
    finally:
        if own_client:
            client.close()


def wait_until_live(url: str, seconds: float = 25) -> bool:
    """Right after READY the short address can answer 404 for a few seconds. Wait for 200."""
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            if httpx.get(url, timeout=10).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(2)
    return False
