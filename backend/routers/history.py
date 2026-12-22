"""Delete one saved card. Each combined card owns a single SQL match."""

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from feature_flags import load_features
from ..database import get_db
from . import batches, processing


def check_delete_enabled(request: Request):
    if request.client and request.client.host not in {"localhost", "127.0.0.1", "::1", "testclient"}:
        raise HTTPException(403, "Use the local or USB connection to delete a match.")
    flags = load_features(log=False)
    if not flags["delete_match"]:
        raise HTTPException(403, "Match deletion is disabled.")
    # The local app uses different ports for React and FastAPI.
    origin = request.headers.get("origin")
    if origin:
        host = urlsplit(origin).hostname
        if host not in {"localhost", "127.0.0.1", "::1"}:
            raise HTTPException(403, "Open Footy AI locally to delete a match.")


router = APIRouter(tags=["history"])


@router.get("/api/history/summaries")
def history_summaries(limit: int = 0, db: Session = Depends(get_db), performance: bool = False):
    # Reuse the saved summary contract. Do not open original media in a list.
    cards = processing.get_matches(db=db)
    if limit > 0:
        cards = cards[:limit]
    flags = load_features(log=False)
    # Read saved roles independently of the switches for future detection jobs.
    if performance:
        flags = {**flags, "include_saved_assists": (
            flags["player_performance"] and flags["performance_include_assisters"]
        )}
    return [processing._summary(card["matchId"], db, include_media=False, flags=flags) for card in cards]


def delete_results(db, match_id, batch_id=None, expected_job=None):
    parameters = {"match_id": match_id}
    query = text("SELECT job_id, status FROM matches WHERE match_id = :match_id")
    result = db.execute(query, parameters)
    match = result.first()
    if match is None:
        raise HTTPException(404, "Match not found.")

    job = processing._job_snapshot(match.job_id)
    finished = match.status == "completed"
    if finished and job:
        finished = job["status"] in ("completed", "failed")
    if not finished:
        raise HTTPException(409, "Wait for this match to finish.")
    if batch_id and (not expected_job or match.job_id != expected_job):
        raise HTTPException(409, "The clip does not belong to this saved match.")

    # Delete the linked rows first and the match last.
    queries = [
        """DELETE FROM occurrences
           WHERE event_id IN (
               SELECT event_id FROM events WHERE match_id = :match_id
           )""",
        "DELETE FROM events WHERE match_id = :match_id",
        "DELETE FROM plays WHERE match_id = :match_id",
        "DELETE FROM matches WHERE match_id = :match_id",
    ]

    for query in queries:
        db.execute(text(query), parameters)

    return match.job_id


def forget_jobs(job_ids):
    with processing._jobs_lock:
        for job_id in job_ids:
            processing._jobs.pop(job_id, None)


def clear_card_favorites(db, card_id):
    # Only permanent History deletion removes the card from everyone's list.
    db.execute(text("DELETE FROM favorites WHERE card_id = :card_id"), {"card_id": card_id})


@router.delete("/api/matches/{match_id}", status_code=204, dependencies=[Depends(check_delete_enabled)])
def delete_match(match_id: int, db: Session = Depends(get_db)):
    with batches.lock:
        with db.begin():
            job_id = delete_results(db, match_id)
            clear_card_favorites(db, "match:" + str(match_id))
        forget_jobs([job_id])
        if job_id and processing._SAFE_JOB_ID.fullmatch(job_id):
            (batches.ROOT / (job_id + ".json")).unlink(missing_ok=True)


