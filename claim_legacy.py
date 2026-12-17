"""Give the projects made before sign-in existed to your Google account.

    .venv/bin/python claim_legacy.py you@gmail.com

Sign in once first, so the account exists. Run it after migrate_sqlite.py.
Only projects owned by anonymous cookies move; other people's accounts are untouched.
"""
import sys

import db

if len(sys.argv) != 2:
    sys.exit("Usage: claim_legacy.py you@gmail.com")

user = db.get_user_by_email(sys.argv[1])
if user is None:
    sys.exit(f"No signed-in user with the email {sys.argv[1]}. Sign in to Promptly once, then retry.")

moved = db.claim_legacy_projects(user["id"])
print(f"Moved {moved} project(s) to {user['email']}.")
