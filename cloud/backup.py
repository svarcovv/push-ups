"""Local backups of the club on a live SQLite database. No Minecraft files."""
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


def snapshot(source, now=None):
    source = Path(source).resolve(strict=True)
    now = now or datetime.now(timezone.utc)
    folder = source.parent / "backups"
    folder.mkdir(mode=0o700, exist_ok=True)
    name = "club-" + now.strftime("%Y-%m-%d") + ".sqlite"
    target = folder / name
    pending = folder / (name + ".pending")
    pending.unlink(missing_ok=True)
    try:
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=5)) as db:
            with closing(sqlite3.connect(pending)) as copy:
                db.backup(copy, pages=128, sleep=0.1)
                copy.execute("PRAGMA journal_mode=DELETE")
                copy.execute("PRAGMA secure_delete=ON")
                copy.execute("DELETE FROM sessions")
                if copy.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='islands'").fetchone():
                    copy.execute("DELETE FROM islands")
                copy.commit()
                if copy.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise RuntimeError("Backup integrity check failed")
                copy.execute("SELECT id FROM workouts LIMIT 1")
        os.chmod(pending, 0o600)
        os.replace(pending, target)
    finally:
        pending.unlink(missing_ok=True)
    history = sorted(folder.glob("club-????-??-??.sqlite"), reverse=True)
    for old in history[7:]:
        old.unlink()
    return target.name


if __name__ == "__main__":
    os.umask(0o077)
    print("Verified backup:", snapshot("/var/lib/push-ups/club.sqlite"))
