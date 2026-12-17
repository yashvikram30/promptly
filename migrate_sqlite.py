"""One-time copy of the old SQLite database (app.db) into PostgreSQL.

    .venv/bin/python migrate_sqlite.py            # copies ./app.db
    .venv/bin/python migrate_sqlite.py path/to.db

Reads DATABASE_URL from .env. Safe to run twice: rows that already exist are
skipped, so it never duplicates or overwrites anything. The SQLite file is only
read, never changed.
"""
import sqlite3
import sys

import db

# Parents before children, because of the foreign keys.
TABLES = [
    ("projects", ["id", "user_id", "name", "created_at"]),
    ("files", ["project_id", "path", "content"]),
    ("messages", ["id", "project_id", "role", "content", "created_at"]),
    ("deployments", ["project_id", "vercel_name", "url", "deployed_at"]),
]


def main(path: str) -> None:
    src = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    db.init_db()

    with db.connect() as conn:
        for table, cols in TABLES:
            rows = src.execute(f"SELECT {', '.join(cols)} FROM {table}").fetchall()
            marks = ", ".join(["%s"] * len(cols))
            added = 0
            for r in rows:
                cur = conn.execute(
                    f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({marks}) ON CONFLICT DO NOTHING",
                    tuple(r),
                )
                added += cur.rowcount
            print(f"{table}: {added} copied, {len(rows) - added} already there")

        # We inserted explicit ids, so move the id counters past the largest one.
        for table in ("projects", "messages"):
            conn.execute(
                f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                f"GREATEST((SELECT COALESCE(MAX(id), 0) FROM {table}), 1))"
            )
    print("Done.")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "app.db")
