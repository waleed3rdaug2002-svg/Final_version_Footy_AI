"""Retain original footage outside the temporary upload cleanup directory."""

from pathlib import Path
import re
import shutil


def retain_original(source: str, job_id: str, upload_dir: Path, original_dir: Path) -> Path:
    if not re.fullmatch(r"[0-9a-fA-F-]{8,64}", job_id):
        raise ValueError("Invalid video job id.")
    path = Path(source).resolve()
    if upload_dir.resolve() not in path.parents or not path.is_file():
        raise ValueError("Original video must be an existing uploaded file.")
    if path.suffix.lower() not in {".mp4", ".mov", ".avi", ".mkv"}:
        raise ValueError("Unsupported original video format.")
    original_dir.mkdir(parents=True, exist_ok=True)
    target = original_dir / f"{job_id}{path.suffix.lower()}"
    temporary = target.with_suffix(target.suffix + ".part")
    try:
        shutil.copyfile(path, temporary)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return target.resolve()


def original_path(value: str | None, original_dir: Path, upload_dir: Path) -> Path | None:
    """Only serve recorded files inside managed media folders, never arbitrary paths."""
    if not value:
        return None
    path = Path(value).resolve()
    if not any(folder.resolve() in path.parents for folder in (original_dir, upload_dir)):
        return None
    return path if path.is_file() else None
