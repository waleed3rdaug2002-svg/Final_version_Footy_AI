"""Fetch the original default public Whisper weights into its existing cache.

Uses ordinary HTTPS with a bounded per-read timeout for Windows networks where
the optional Xet transport stalls. Verifies the publisher's SHA-256 before use.
"""
import hashlib
from pathlib import Path
import httpx


def main():
    root = Path(__file__).resolve().parents[1]
    cache = root / "models" / "whisper" / "models--Systran--faster-whisper-small"
    url = "https://huggingface.co/Systran/faster-whisper-small/resolve/main/model.bin"
    with httpx.Client(timeout=60, follow_redirects=False) as client:
        response = client.head(url)
        response.raise_for_status() if response.status_code >= 400 else None
        revision = response.headers["x-repo-commit"]
        expected = response.headers["x-linked-etag"].strip('"')
        size = int(response.headers["x-linked-size"])
        if not all(c in "0123456789abcdef" for c in revision) or len(expected) != 64:
            raise ValueError("Unexpected model metadata")
        target = cache / "snapshots" / revision / "model.bin"
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(".download")
        digest = hashlib.sha256()
        downloaded = 0
        last_report = 0
        with client.stream("GET", url, follow_redirects=True) as stream:
            stream.raise_for_status()
            with temporary.open("wb") as output:
                for chunk in stream.iter_bytes(1024 * 1024):
                    output.write(chunk)
                    digest.update(chunk)
                    downloaded += len(chunk)
                    if downloaded - last_report >= 50 * 1024 * 1024:
                        print(f"Speech model: {downloaded // 1024**2}/{size // 1024**2} MiB", flush=True)
                        last_report = downloaded
        if downloaded != size or digest.hexdigest() != expected:
            raise ValueError("Downloaded speech model did not match publisher checksum")
        temporary.replace(target)
        (cache / "refs").mkdir(exist_ok=True)
        (cache / "refs" / "main").write_text(revision)
        print(f"Verified original speech weights: {target}", flush=True)


if __name__ == "__main__":
    main()
