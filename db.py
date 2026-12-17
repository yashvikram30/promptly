import os
import sqlite3

# SQLite keeps everything in this one file. SITE_DB lets tests use a different file.
DB_FILE = os.environ.get("SITE_DB", "app.db")


def connect():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row  # lets us read columns by name: row["name"]
    return conn


def init_db():
    """Create the tables if they don't exist yet. Safe to run many times."""
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id     TEXT NOT NULL,
                name        TEXT NOT NULL,
                created_at  TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS files (
                project_id  INTEGER NOT NULL,
                path        TEXT NOT NULL,
                content     TEXT NOT NULL,
                PRIMARY KEY (project_id, path)
            );

            CREATE TABLE IF NOT EXISTS messages (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id  INTEGER NOT NULL,
                role        TEXT NOT NULL,
                content     TEXT NOT NULL,
                created_at  TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS deployments (
                project_id   INTEGER PRIMARY KEY,
                vercel_name  TEXT NOT NULL,
                url          TEXT NOT NULL,
                deployed_at  TEXT DEFAULT CURRENT_TIMESTAMP
            );
            """
        )


def create_project(user_id: str, name: str) -> int:
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO projects (user_id, name) VALUES (?, ?)", (user_id, name)
        )
        return cur.lastrowid


def list_projects(user_id: str) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, name FROM projects WHERE user_id = ?", (user_id,)
        ).fetchall()
        return [dict(r) for r in rows]


def save_file(project_id: int, path: str, content: str) -> None:
    """Create the file, or overwrite it if the path already exists."""
    with connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO files (project_id, path, content) VALUES (?, ?, ?)",
            (project_id, path, content),
        )


def get_file(project_id: int, path: str) -> str | None:
    """Return the file's content, or None if it doesn't exist."""
    with connect() as conn:
        row = conn.execute(
            "SELECT content FROM files WHERE project_id = ? AND path = ?",
            (project_id, path),
        ).fetchone()
        return row["content"] if row else None


def list_file_paths(project_id: int) -> list[str]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT path FROM files WHERE project_id = ? ORDER BY path", (project_id,)
        ).fetchall()
        return [r["path"] for r in rows]


def get_project(user_id: str, project_id: int) -> dict | None:
    """Return the project only if it belongs to this user, otherwise None."""
    with connect() as conn:
        row = conn.execute(
            "SELECT id, name FROM projects WHERE id = ? AND user_id = ?",
            (project_id, user_id),
        ).fetchone()
        return dict(row) if row else None


def save_message(project_id: int, role: str, content: str) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO messages (project_id, role, content) VALUES (?, ?, ?)",
            (project_id, role, content),
        )


def list_messages(project_id: int) -> list[dict]:
    """Chat history of one project, oldest first."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT role, content FROM messages WHERE project_id = ? ORDER BY id",
            (project_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_all_files(project_id: int) -> dict[str, str]:
    """Every file of one project as {path: content}."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT path, content FROM files WHERE project_id = ? ORDER BY path",
            (project_id,),
        ).fetchall()
        return {r["path"]: r["content"] for r in rows}


def get_deployment(project_id: int) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT vercel_name, url FROM deployments WHERE project_id = ?", (project_id,)
        ).fetchone()
        return dict(row) if row else None


def save_deployment(project_id: int, vercel_name: str, url: str) -> None:
    """One row per project: a redeploy updates the same row, so the link never changes."""
    with connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO deployments (project_id, vercel_name, url) VALUES (?, ?, ?)",
            (project_id, vercel_name, url),
        )
