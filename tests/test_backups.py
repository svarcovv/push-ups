from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import sqlite3
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloud"))
from backup import snapshot


class Backups(unittest.TestCase):
    def test_hot_snapshot_and_retention(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "club.sqlite"
            date = datetime(2026, 12, 1, tzinfo=timezone.utc)
            with closing(sqlite3.connect(file)) as db:
                db.executescript("""
                    PRAGMA journal_mode=WAL;
                    CREATE TABLE sessions(id INTEGER PRIMARY KEY);
                    INSERT INTO sessions VALUES (1);
                    CREATE TABLE workouts(id INTEGER PRIMARY KEY);
                    INSERT INTO workouts VALUES (1);
                """)
                for i in range(10):
                    db.execute("INSERT INTO workouts DEFAULT VALUES")
                    db.commit()
                    recent = snapshot(file, date + timedelta(days=i))
                # The club is still open. Only snapshots have empty session tables.
                self.assertEqual(db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 1)
                backups = file.parent / "backups"
                self.assertEqual(len(list(backups.glob("*.sqlite"))), 7)
                self.assertFalse((backups / "club-2026-12-03.sqlite").exists())
                self.assertEqual(recent, snapshot(file, date + timedelta(days=9)))
                with closing(sqlite3.connect(backups / recent)) as copy:
                    self.assertEqual(copy.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 0)
                    self.assertEqual(copy.execute("SELECT COUNT(*) FROM workouts").fetchone()[0], 11)
                    self.assertEqual(copy.execute("PRAGMA quick_check").fetchone()[0], "ok")
                self.assertEqual(len(list(backups.glob("*.pending"))), 0)

    def test_missing_database_does_not_create_empty_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "absent.sqlite"
            with self.assertRaises(FileNotFoundError):
                snapshot(file)
            self.assertFalse(file.exists())


if __name__ == "__main__":
    unittest.main()
