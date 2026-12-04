"""Audit all tracked upstream files against the working copy without importing code."""
import ast
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / ".source-reference"
GIT = ["git", "-c", f"safe.directory={SOURCE.as_posix()}", "-C", str(SOURCE)]


def main():
    paths = subprocess.check_output(GIT + ["ls-files", "-z"]).decode().split("\0")
    files = []
    missing = []
    for name in filter(None, paths):
        source, target = SOURCE / name, ROOT / name
        if not target.is_file():
            missing.append(name)
            continue
        digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
        entry = {"path": name, "source_sha256": digest(source), "copy_sha256": digest(target)}
        entry["unchanged"] = entry["source_sha256"] == entry["copy_sha256"]
        if source.suffix == ".py":
            tree = ast.parse(source.read_text(encoding="utf-8-sig"))
            entry["definitions"] = [n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))]
        files.append(entry)
    report = {"source_commit": subprocess.check_output(GIT + ["rev-parse", "HEAD"]).decode().strip(), "files":files,"missing":missing}
    path = ROOT / "docs" / "SOURCE_MANIFEST.json"
    path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"files":len(files),"unchanged":sum(f['unchanged'] for f in files),"modified":[f['path'] for f in files if not f['unchanged']],"missing":missing},indent=2))
    if missing:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
