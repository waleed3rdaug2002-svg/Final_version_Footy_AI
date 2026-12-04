"""Check isolation in a subprocess, separate from upstream SQLite test doubles."""
import os
import subprocess
import sys
import unittest


class DatabaseIsolationTests(unittest.TestCase):
    def test_other_database_is_rejected_before_connection(self):
        environment = {**os.environ, "FOOTY_SQL_DATABASE": "unrelated_database"}
        result = subprocess.run(
            [sys.executable, "-c", "import backend.database"],
            env=environment, capture_output=True, text=True, timeout=30,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("This project only uses Final_version_Footy_Ai_DB", result.stderr)
        self.assertNotIn("SQLDriverConnect", result.stderr)
