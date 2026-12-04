import tempfile
import unittest
from pathlib import Path

from backend.cleanup import delete_upload, sweep
from backend.original_media import original_path, retain_original


class OriginalMediaTests(unittest.TestCase):
    def test_original_survives_upload_cleanup_with_identical_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            uploads, originals = root / "uploads", root / "originals"
            uploads.mkdir()
            source = uploads / "01234567-1234-1234-1234-123456789abc.mp4"
            source.write_bytes(b"original video bytes")
            saved = retain_original(str(source), "12345678-abcd", uploads, originals)
            delete_upload(source, uploads)
            sweep(uploads, now=10**12)
            self.assertEqual(saved.read_bytes(), b"original video bytes")
            self.assertEqual(original_path(str(saved), originals, uploads), saved)

    def test_rejects_escape_and_missing_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            uploads, originals = root / "uploads", root / "originals"
            uploads.mkdir()
            outside = root / "private.mp4"
            outside.write_bytes(b"private")
            self.assertIsNone(original_path(str(outside), originals, uploads))
            self.assertIsNone(original_path(str(uploads / "missing.mp4"), originals, uploads))
            with self.assertRaises(ValueError):
                retain_original(str(outside), "12345678-abcd", uploads, originals)
            with self.assertRaises(ValueError):
                retain_original(str(outside), "../../outside", uploads, originals)


if __name__ == "__main__":
    unittest.main()
