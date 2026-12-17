"""Sign in with Google (OAuth 2.0 authorization-code flow with PKCE) and sessions.

Flow:  /auth/google/login  ->  Google  ->  /auth/google/callback  ->  session cookie.
Everything goes through the Next.js /api proxy, so cookies stay on one origin.

Settings (.env):
    GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   from Google Cloud Console
    PUBLIC_URL        where the Next.js app is served (default http://localhost:3000)
    ADMIN_EMAILS      comma-separated emails with no daily token limit
    DAILY_TOKEN_LIMIT tokens per user per UTC day (default 200000)
"""
import base64
import hashlib
import os
import secrets
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse

import db

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

SESSION_COOKIE = "promptly_session"
STATE_COOKIE = "promptly_oauth"
SESSION_SECONDS = db.SESSION_DAYS * 24 * 3600

router = APIRouter(prefix="/auth")


def public_url() -> str:
    return os.environ.get("PUBLIC_URL", "http://localhost:3000").rstrip("/")


def _secure() -> bool:
    return public_url().startswith("https://")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _to_login(reason: str) -> RedirectResponse:
    resp = RedirectResponse(f"{public_url()}/login?error={reason}", status_code=303)
    resp.delete_cookie(STATE_COOKIE, path="/")
    return resp


# ---------- who is signed in, and what they may use ----------

def require_user(request: Request) -> dict:
    """FastAPI dependency: the signed-in user, or a 401."""
    token = request.cookies.get(SESSION_COOKIE)
    user = db.get_session_user(_hash(token)) if token else None
    if user is None:
        raise HTTPException(status_code=401, detail="Sign in to use Promptly.")
    return user


def is_admin(user: dict) -> bool:
    admins = {e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()}
    return user["email"].lower() in admins


def daily_limit() -> int:
    # A blank value (DAILY_TOKEN_LIMIT=) means "not set", not a crash.
    return int(os.environ.get("DAILY_TOKEN_LIMIT", "").strip() or "200000")


def usage_for(user: dict) -> dict:
    used = db.get_usage_today(user["id"])
    if is_admin(user):
        return {"used": used, "limit": None, "remaining": None, "unlimited": True}
    limit = daily_limit()
    return {"used": used, "limit": limit, "remaining": max(limit - used, 0), "unlimited": False}


# ---------- Google sign-in ----------

@router.get("/google/login")
def google_login():
    client_id = os.environ.get("GOOGLE_CLIENT_ID")
    if not client_id or not os.environ.get("GOOGLE_CLIENT_SECRET"):
        return _to_login("not_configured")

    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    )
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": f"{public_url()}/api/auth/google/callback",
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )
    resp = RedirectResponse(f"{GOOGLE_AUTH_URL}?{query}", status_code=303)
    # Only this browser can finish the flow: the callback must present the same state.
    resp.set_cookie(
        STATE_COOKIE, f"{state}.{verifier}", max_age=600, httponly=True,
        samesite="lax", secure=_secure(), path="/",
    )
    return resp


@router.get("/google/callback")
def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    saved_state, _, verifier = request.cookies.get(STATE_COOKIE, "").partition(".")
    if error:
        return _to_login("denied")
    if not code or not state or not saved_state or not secrets.compare_digest(state, saved_state):
        return _to_login("failed")

    try:
        with httpx.Client(timeout=10) as http:
            token = http.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": os.environ["GOOGLE_CLIENT_ID"],
                    "client_secret": os.environ["GOOGLE_CLIENT_SECRET"],
                    "redirect_uri": f"{public_url()}/api/auth/google/callback",
                    "grant_type": "authorization_code",
                    "code_verifier": verifier,
                },
            )
            token.raise_for_status()
            info = http.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {token.json()['access_token']}"},
            )
            info.raise_for_status()
            profile = info.json()
    except (httpx.HTTPError, KeyError, ValueError):
        return _to_login("failed")

    if not (profile.get("sub") and profile.get("email") and profile.get("email_verified")):
        return _to_login("unverified")

    user_id = f"google:{profile['sub']}"
    db.upsert_user(user_id, profile["email"], profile.get("name", ""), profile.get("picture", ""))

    session = secrets.token_urlsafe(32)        # random; only its hash is stored
    db.create_session(_hash(session), user_id)

    resp = RedirectResponse(f"{public_url()}/studio", status_code=303)
    resp.delete_cookie(STATE_COOKIE, path="/")
    resp.set_cookie(
        SESSION_COOKIE, session, max_age=SESSION_SECONDS, httponly=True,
        samesite="lax", secure=_secure(), path="/",
    )
    return resp


@router.get("/me")
def me(user: dict = Depends(require_user)):
    return {
        "email": user["email"],
        "name": user["name"],
        "picture": user["picture"],
        "admin": is_admin(user),
        "usage": usage_for(user),
    }


@router.post("/logout")
def logout(request: Request):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        db.delete_session(_hash(token))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(SESSION_COOKIE, path="/")
    return resp
