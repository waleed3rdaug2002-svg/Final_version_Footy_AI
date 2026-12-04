"""Exercise the original two-stage API using the committed Portugal/Egypt clip.

Writes one demo-user match to this project's independent database. No mocked
vision results or database writes are used. Start the copied backend first.
"""
import argparse
import json
from pathlib import Path
import time
import httpx


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--timeout", type=int, default=1800)
    parser.add_argument("--job", help="Resume monitoring an already submitted sample job")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    # Polling pauses for five seconds, equal to Uvicorn's default keep-alive;
    # expire idle sockets earlier so a poll cannot reuse one being closed.
    with httpx.Client(base_url=args.base, timeout=120, limits=httpx.Limits(keepalive_expiry=1)) as client:
        health = client.get("/health")
        health.raise_for_status()
        auth = client.post("/api/users/login", json={"email":"demo@footyai.com", "password":"password123"})
        auth.raise_for_status()
        user_id = auth.json()["user"]["userId"]
        if args.job:
            job_id = args.job
        else:
            with (root / "input_videos" / "test.mp4").open("rb") as video:
                upload = client.post("/api/processing/submit-file", files={"video":("test.mp4",video,"video/mp4")}, data={"user_id":str(user_id)})
            upload.raise_for_status()
            job_id = upload.json()["job_id"]
        print(f"Sample job: {job_id}", flush=True)
        deadline = time.monotonic() + args.timeout
        confirmed = False
        previous = None
        while time.monotonic() < deadline:
            try:
                response = client.get(f"/api/processing/status/{job_id}")
            except httpx.TransportError as error:
                print(f"Status connection interrupted ({type(error).__name__}); retrying", flush=True)
                time.sleep(5)
                continue
            response.raise_for_status()
            status = response.json()
            progress = (status["status"],status.get("stage"),status.get("progress_percent"))
            if progress != previous:
                print(progress, flush=True)
                previous = progress
            if status["status"] == "failed":
                raise RuntimeError(status.get("error"))
            if status["status"] == "awaiting_team_confirmation" and not confirmed:
                # The bundled clip's confirmed kit samples are red Portugal,
                # white Egypt. Egypt has no shipped squad, so use the original
                # typed-name API instead of substituting a different roster team.
                response = client.post(f"/api/processing/confirm-teams/{job_id}", json={"team_1_name":"Portugal", "team_2_name":"Egypt"})
                response.raise_for_status()
                confirmed = True
            if status["status"] == "completed":
                response = client.get(f"/api/processing/result/{job_id}")
                response.raise_for_status()
                result = response.json()["result"]
                summary = client.get(f"/api/matches/{result['match_id']}")
                summary.raise_for_status()
                checks = []
                for clip in result.get("clips", []):
                    response = client.get(clip["url"], headers={"Range":"bytes=0-1023"})
                    response.raise_for_status()
                    assert response.status_code == 206, "Clip range requests must work on native players"
                    checks.append({"url":clip["url"],"range_status":response.status_code})
                report = {"job_id":job_id,"result":result,"persisted_summary":summary.json(),"clip_checks":checks}
                (root / "docs" / "SAMPLE_RESULT.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
                print(json.dumps({"match_id":result['match_id'],"score":result.get('score_sheet'),"events":result.get('event_counts'),"clips":checks}),flush=True)
                return
            time.sleep(5)
        raise TimeoutError(f"Sample processing did not finish within {args.timeout} seconds; job {job_id} remains on the server")


if __name__ == "__main__":
    main()
