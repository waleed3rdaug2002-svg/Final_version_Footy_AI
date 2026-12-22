from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4
import re
import threading
from time import perf_counter

import cv2
import httpx
import numpy as np
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from highlights import REEL_FILE_NAME, clips_from_events
from feature_flags import load_features
from scorer_identifier import format_goal_event
from team_assigner import (
    TeamAssigner,
    TeamSample,
    crop_sharpness,
    rank_team_samples,
    kit_color_bgr,
    render_team_sample,
    safe_player_crop,
)

from .. import cleanup
from .. import written_summary, match_lineups
from feature_flags import separate_reels_enabled
from highlights.export import EVENT_REEL_FILES
from ..original_media import retain_original, original_path
from ..match_rosters import match_squad, team_key, verified_clip_fixture
from ..pipeline_runtime import job_queue, model_cache
from ..database import SessionLocal, get_db
from ..models import Event, Match, Occurrence, Play, Player, Team, User
from ..roster import confirmed_team, find_team, resolve_team
from ..schemas import TeamConfirmationRequest, VideoUrlRequest


router = APIRouter(tags=["processing"])
PROJECT_ROOT = Path(__file__).resolve().parents[2]
UPLOAD_DIR = PROJECT_ROOT / "backend" / "uploads"
ORIGINAL_DIR = PROJECT_ROOT / "backend" / "originals"
OUTPUT_DIR = PROJECT_ROOT / "backend" / "static" / "outputs"
OCR_DIR = PROJECT_ROOT / "backend" / "static" / "ocr_debug"
TEAM_SAMPLE_DIR = PROJECT_ROOT / "backend" / "static" / "team_samples"
PLAYER_IMAGE_DIR = PROJECT_ROOT / "backend" / "static" / "player_images"
CLIP_DIR = PROJECT_ROOT / "backend" / "static" / "clips"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
for directory in (
    UPLOAD_DIR,
    OUTPUT_DIR,
    OCR_DIR,
    TEAM_SAMPLE_DIR,
    PLAYER_IMAGE_DIR,
    CLIP_DIR,
):
    directory.mkdir(parents=True, exist_ok=True)

# Team calibration sampling. The old code hardcoded 12 frames over the first 45
# seconds and would accept a two-team model built from as few as two crops.
CALIBRATION_MIN_FRAMES = 24
CALIBRATION_MAX_FRAMES = 60
CALIBRATION_MIN_SAMPLES = 40
CALIBRATION_MIN_PER_CLUSTER = 12
CALIBRATION_MIN_SEPARATION = 12.0
# Player images per detected kit: the first plus alternatives the user can
# step through on the confirmation screen.
TEAM_SAMPLE_IMAGES_PER_TEAM = 6

# The band of the progress bar that the frame loop reports into.
PROGRESS_ANALYSIS_START = 15
PROGRESS_ANALYSIS_END = 90
PROGRESS_PERSIST = 94

# Clip URLs are built from a job uuid and a generated file name; both are matched
# strictly so a path cannot escape CLIP_DIR.
_SAFE_JOB_ID = re.compile(r"[0-9a-fA-F-]{8,64}")
_SAFE_CLIP_NAME = re.compile(r"[A-Za-z0-9_-]{1,64}\.mp4")

_jobs: dict[str, dict[str, Any]] = {}
_jobs_lock = threading.Lock()

def _get_tracker():
    """Per-task tracking state backed by the process-wide person model."""
    from trackers import Tracker

    path = PROJECT_ROOT / "models" / "best.pt"
    return Tracker(str(path), model=model_cache.yolo(path), image_size=640)


def _set_job(job_id: str, **changes) -> None:
    with _jobs_lock:
        _jobs[job_id].update(changes)


def _job_snapshot(job_id: str) -> dict[str, Any] | None:
    with _jobs_lock:
        job = _jobs.get(job_id)
        return dict(job) if job else None


def sweep_media() -> None:
    """Delete stale uploaded source videos (backend.cleanup).

    Highlights are never deleted: clips, reels and player images under
    backend/static stay so old matches can still show them.
    """
    with _jobs_lock:
        active = [
            job for job in _jobs.values() if job.get("status") not in ("completed", "failed")
        ]
    try:
        report = cleanup.sweep(UPLOAD_DIR, active_uploads=[job.get("video_path") for job in active])
    except OSError as exc:
        print(f"Upload clean-up failed: {exc}")
        return
    if report.deleted_uploads:
        print(f"Upload clean-up: {report.describe()}")


def _release_job_files(job_id: str) -> None:
    """Remove temporary uploads; completed originals have been retained separately."""
    job = _job_snapshot(job_id)
    if job is not None:
        cleanup.delete_upload(job.get("video_path"), UPLOAD_DIR)
    sweep_media()


def _create_job(video_path: Path, user_id: int | None) -> str:
    job_id = str(uuid4())
    with _jobs_lock:
        _jobs[job_id] = {
            "job_id": job_id,
            "status": "uploaded",
            "stage": "Video uploaded",
            "progress_percent": 10,
            "video_path": str(video_path),
            "user_id": user_id,
            "team_a_name": None,
            "team_a_color": None,
            "team_b_name": None,
            "team_b_color": None,
            "team_candidates": None,
            "result": None,
            "error": None,
        }
    return job_id


def _rgb_hex(rgb: list[int] | tuple[int, int, int]) -> str:
    return "#{:02X}{:02X}{:02X}".format(*[int(value) for value in rgb])


def _detect_team_candidates(job_id: str) -> None:
    job = _job_snapshot(job_id)
    if job is None:
        return
    started = perf_counter()
    try:
        _set_job(
            job_id,
            status="detecting_teams",
            stage="Finding representative players",
            progress_percent=11,
        )

        capture = cv2.VideoCapture(job["video_path"])
        if not capture.isOpened():
            raise RuntimeError("The uploaded video could not be opened.")
        try:
            fps = float(capture.get(cv2.CAP_PROP_FPS)) or 25.0
            frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
            frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 480

            # Scan the whole video, not just the first 45 seconds, and take more
            # frames from longer clips. The old fixed 12 frames over the opening
            # 45s is how the two-team model could end up resting on a couple of
            # players.
            duration = frame_count / max(fps, 1.0)
            sample_frames = int(
                min(CALIBRATION_MAX_FRAMES, max(CALIBRATION_MIN_FRAMES, duration / 2.0))
            )
            last_frame = max(frame_count - 1, 0)
            positions = (
                np.linspace(0, last_frame, num=sample_frames, dtype=int)
                if last_frame
                else np.asarray([0])
            )

            frames = []
            for position in positions:
                capture.set(cv2.CAP_PROP_POS_FRAMES, int(position))
                ok, frame = capture.read()
                if ok:
                    frames.append(frame)
        finally:
            capture.release()
        if not frames:
            raise RuntimeError("No readable frames were found in the uploaded video.")

        tracker = _get_tracker()
        detections = tracker.detect_outfield_players(frames)
        # Do not admit crops so small the kit colour is mostly noise, but scale the
        # floor to the source resolution so 720p and 1080p are not held to a 480p
        # threshold.
        min_crop_height = max(28, int(frame_height * 0.06))
        samples: list[TeamSample] = []
        for frame, boxes in zip(frames, detections):
            for bbox in boxes:
                crop = safe_player_crop(
                    frame, bbox, min_height=min_crop_height, min_width=12
                )
                if crop is None:
                    continue
                color = kit_color_bgr(frame, bbox)
                if color is None:
                    continue
                samples.append(
                    TeamSample(
                        color=color,
                        crop=crop,
                        frame=frame,
                        bbox=bbox,
                        sharpness=crop_sharpness(crop),
                    )
                )

        centers_rgb, ranked = rank_team_samples(
            samples,
            min_samples=CALIBRATION_MIN_SAMPLES,
            min_per_cluster=CALIBRATION_MIN_PER_CLUSTER,
            min_separation=CALIBRATION_MIN_SEPARATION,
            per_team=TEAM_SAMPLE_IMAGES_PER_TEAM,
        )
        candidates = []
        for index, choices in enumerate(ranked, start=1):
            # A zoomed-out view with the player outlined, at a fixed readable size.
            # Writing the raw box produced 28x46 px files the app then blew up ~25x.
            # Alternatives let the user step to another player of the same kit
            # when the first image shows the other team (sample_images).
            urls = []
            for choice_index, choice in enumerate(choices):
                suffix = "" if choice_index == 0 else f"-{choice_index}"
                image_path = TEAM_SAMPLE_DIR / f"{job_id}-team-{index}{suffix}.jpg"
                if not cv2.imwrite(str(image_path), render_team_sample(choice), [cv2.IMWRITE_JPEG_QUALITY, 90]):
                    raise RuntimeError("A representative player image could not be saved.")
                urls.append(f"/static/team_samples/{image_path.name}")
            candidates.append(
                {
                    "cluster_id": index,
                    "label": f"Detected team {index}",
                    "sample_image": urls[0],
                    "sample_images": urls,
                }
            )
        _set_job(
            job_id,
            status="awaiting_team_confirmation",
            stage="Name the detected teams",
            progress_percent=13,
            team_candidates=candidates,
            detected_team_colors=centers_rgb,
            team_sampling_seconds=round(perf_counter() - started, 3),
        )
    except Exception as exc:
        _set_job(
            job_id,
            status="failed",
            stage="Team detection failed",
            progress_percent=0,
            error=str(exc),
        )
        _release_job_files(job_id)


def _get_or_create_team(db: Session, name: str, color: str) -> Team:
    """The team row for a name the user typed at the confirmation step.

    Resolution lives in backend.roster so the seeder matches teams the same
    way. Without that, "Real Madrid" and "real madrid cf" become two rows and
    the seeded squad attaches to only one of them, so _roster_player below
    finds nothing and every scorer comes back as a bare number.
    """
    return resolve_team(db, name, color)


def _roster_player(db: Session, team: Team | None, jersey_number, create_slot: bool = True) -> Player | None:
    """Roster row for a (team, shirt number), creating an unnamed slot if needed.

    The roster is the authority on names, never OCR. A slot with no name is
    inserted so a real line-up can fill it in later, keyed on the
    (team_id, jersey_no) unique constraint.
    """
    if jersey_number is None or team is None:
        return None
    player = db.scalar(
        select(Player).where(
            Player.team_id == team.team_id,
            Player.jersey_no == int(jersey_number),
        )
    )
    if player is None and create_slot:
        player = Player(team_id=team.team_id, jersey_no=int(jersey_number), name=None)
        db.add(player)
        db.flush()
    return player


def _clean_team_name(raw_team_name) -> str | None:
    # "unknown_team" is an internal token. Store NULL instead so the app can
    # degrade gracefully rather than printing it as a team name.
    if raw_team_name and str(raw_team_name) != "unknown_team":
        return str(raw_team_name)
    return None


def _persist_match(
    job: dict[str, Any],
    events: list[dict],
    fps: float,
    final_score: dict[int, int] | None = None,
) -> int:
    from main import describe_event

    with SessionLocal() as db:
        user_id = job.get("user_id")
        if user_id is not None and db.get(User, user_id) is None:
            user_id = None

        team_a = _get_or_create_team(db, job["team_a_name"], job["team_a_color"])
        team_b = _get_or_create_team(db, job["team_b_name"], job["team_b_color"])
        match = Match(
            match_date=(datetime.fromisoformat(job["match_date"]) if job.get("match_date")
                        else datetime.now(timezone.utc).replace(tzinfo=None)),
            location="Uploaded video",
            user_id=user_id,
            job_id=job["job_id"],
            source_video=job.get("original_video_path") or job["video_path"],
            status="completed",
        )
        db.add(match)
        db.flush()
        plays = {
            team_a.team_name: Play(team_id=team_a.team_id, match_id=match.match_id, score=0),
            team_b.team_name: Play(team_id=team_b.team_id, match_id=match.match_id, score=0),
        }
        db.add_all(plays.values())
        db.flush()

        teams_by_name = {team_a.team_name: team_a, team_b.team_name: team_b}
        for detected in events:
            event_type = str(detected.get("event", "event")).lower()
            scorer = detected.get("scorer") or {}
            # Every participant of the event: passer and receiver, shooter and
            # keeper, booked player and referee. The primary actor comes first
            # and is the one the old single-occurrence readers see.
            actors = [dict(actor) for actor in (detected.get("actors") or [])]
            if not actors and scorer:
                actors = [dict(scorer)]
            if actors and scorer and actors[0].get("track_id") != scorer.get("track_id"):
                actors.sort(key=lambda actor: 0 if actor.get("track_id") == scorer.get("track_id") else 1)

            frame_number = int(detected.get("frame", 0))
            time_seconds = frame_number / max(fps, 1.0)
            end_frame = int(detected.get("end_frame", frame_number))
            end_seconds = max(time_seconds, end_frame / max(fps, 1.0))

            # Resolve every actor against the roster before writing anything, so
            # the description can carry the roster names.
            resolved: list[tuple[dict, Player | None, Team | None, str | None]] = []
            for actor in actors:
                team_name = _clean_team_name(actor.get("team_name"))
                team = teams_by_name.get(team_name) if team_name else None
                detected_name = actor.get("player_name")
                player = _roster_player(db, team, actor.get("jersey_number"), create_slot=not (job.get("match_date") or job.get("fixture_id")))
                # A historical number may now belong to somebody else. Keep
                # evidenced names in the occurrence without a false foreign key.
                if job.get("fixture_id") or job.get("match_date") or (detected_name and player and player.name != detected_name):
                    if not detected_name or not player or player.name != detected_name:
                        player = None
                if actor.get("unconfirmed"):
                    # Goal scorer evidence too thin to name (goal_scorer.fuse_scorer):
                    # keep the number, attach no roster player or name.
                    player = None
                actor["player_name"] = (None if actor.get("unconfirmed") else
                                        detected_name or (player.name if player is not None else None))
                resolved.append((actor, player, team, team_name))

            event_team_name = _clean_team_name(detected.get("team_name")) or (
                resolved[0][3] if resolved else None
            )
            play = plays.get(event_team_name) if event_team_name else None

            if event_type == "goal":
                primary_name = resolved[0][0].get("player_name") if resolved else None
                description = format_goal_event(
                    {**detected, "scorer": {**scorer, "player_name": primary_name}}
                )
            elif actors:
                description = describe_event({**detected, "actors": [row[0] for row in resolved]})
            else:
                description = detected.get("description") or f"{event_type.upper()} detected"

            event = Event(
                match_id=match.match_id,
                event_type=event_type,
                event_name=event_type.replace("_", " ").title(),
                description=description[:500],
                # Passes are recorded without a clip; highlight events carry one.
                video_path=detected.get("clip_url") or detected.get("clip_path"),
                time_seconds=time_seconds,
                clip_start_seconds=detected.get("clip_start_seconds"),
                clip_end_seconds=detected.get("clip_end_seconds"),
            )
            db.add(event)
            db.flush()

            if not resolved:
                db.add(
                    Occurrence(
                        event_id=event.event_id,
                        play_id=play.play_id if play else None,
                        start_time=time_seconds,
                        end_time=end_seconds,
                        detected_team_name=event_team_name,
                    )
                )
            for actor, player, team, team_name in resolved:
                actor_play = plays.get(team_name) if team_name else play
                db.add(
                    Occurrence(
                        event_id=event.event_id,
                        play_id=actor_play.play_id if actor_play else None,
                        player_id=player.player_id if player else None,
                        start_time=time_seconds,
                        end_time=end_seconds,
                        detected_track_id=actor.get("track_id"),
                        detected_jersey_no=actor.get("jersey_number"),
                        detected_player_name=actor.get("player_name"),
                        detected_team_name=team_name,
                        team_confidence=actor.get("team_confidence"),
                        jersey_confidence=actor.get("jersey_confidence"),
                        name_confidence=actor.get("name_confidence"),
                        role=actor.get("role"),
                    )
                )
            if event_type == "goal" and play is not None and final_score is None:
                play.score += 1

        if final_score is not None:
            plays[team_a.team_name].score = int(final_score.get(1, 0))
            plays[team_b.team_name].score = int(final_score.get(2, 0))

        db.commit()
        return match.match_id


def _team_codes(name: str) -> str:
    """Scoreboard codes for a typed team name, from teams.short_code and
    three-letter aliases. Empty when the team or the database is unavailable -
    the pipeline then falls back to data/rosters and to spelling."""
    try:
        with SessionLocal() as db:
            team = find_team(db, name)
            if team is None:
                return ""
            codes = {team.short_code.upper()} if team.short_code else set()
            codes.update(
                alias.alias.upper()
                for alias in team.aliases
                if len(alias.alias) == 3 and alias.alias.isalpha()
            )
            return ",".join(sorted(codes))
    except Exception:
        return ""


def _db_squad(name: str, match_date: str | None = None) -> list[dict]:
    """The team's players from the database ([] when unknown or unreachable).

    The pipeline names players from this: commentary mentions, shirt numbers,
    and the number-one keeper for saves (players.position = 'GK').
    """
    if match_date:
        return match_squad(name, match_date)
    try:
        with SessionLocal() as db:
            team = find_team(db, name)
            if team is None:
                return []
            return [
                {"jersey_no": p.jersey_no, "name": p.name, "position": p.position}
                for p in team.players
                if p.jersey_no is not None and p.name
            ]
    except Exception:
        return []


def _job_squad(job, name):
    # Only an explicit archive selection replaces the input roster.
    if job.get("fixture_id"):
        fixture = match_lineups.validate_teams(job["fixture_id"], job["team_a_name"], job["team_b_name"])
        return match_lineups.squad(fixture, name)
    return _db_squad(name, job.get("match_date"))


def _process_job(job_id: str) -> None:
    job = _job_snapshot(job_id)
    if job is None:
        return
    try:
        _set_job(job_id, status="processing", stage="Detecting match events", progress_percent=15)
        capture = cv2.VideoCapture(job["video_path"])
        fps = float(capture.get(cv2.CAP_PROP_FPS)) or 25.0
        capture.release()

        from main import DEFAULT_BALL_MODEL, process_video
        from pipeline_config import PipelineConfig

        config = PipelineConfig.short_clip(debug_ocr=False)
        tracking_path = PROJECT_ROOT / "models" / "best.pt"
        ball_path = Path(DEFAULT_BALL_MODEL)
        ocr_engine = model_cache.paddle_ocr()

        def report_progress(frame_index: int, total_frames: int) -> None:
            # The frame loop used to run start to finish with no progress channel
            # at all, so the bar sat at 15% for the whole job.
            if total_frames > 0:
                fraction = min(1.0, max(0.0, frame_index / float(total_frames)))
            else:
                fraction = 0.0
            _set_job(
                job_id,
                stage=f"Analysing frame {frame_index} of {total_frames or '?'}",
                progress_percent=int(
                    PROGRESS_ANALYSIS_START
                    + fraction * (PROGRESS_ANALYSIS_END - PROGRESS_ANALYSIS_START)
                ),
            )

        clip_dir = CLIP_DIR / job_id
        arguments = SimpleNamespace(
            video=job["video_path"],
            output=str(OUTPUT_DIR / f"{job_id}.mp4"),
            tracking_model=str(tracking_path),
            person_model=model_cache.yolo(tracking_path),
            ball_model_instance=model_cache.yolo(ball_path) if ball_path.is_file() else None,
            ocr_engine=ocr_engine,
            pipeline_config=config,
            spotting_bundle=model_cache.spotting(),
            reid_embedder=model_cache.reid(),
            whisper_model_instance=model_cache.whisper(),
            squads={i: _job_squad(job, name) for i, name in
                    enumerate((job["team_a_name"], job["team_b_name"]), 1)},
            confirmed_team_centers=True,
            return_pipeline_result=True,
            team_a_name=job["team_a_name"],
            team_a_color=job["team_a_color"],
            team_b_name=job["team_b_name"],
            team_b_color=job["team_b_color"],
            team_a_code=_team_codes(job["team_a_name"]),
            team_b_code=_team_codes(job["team_b_name"]),
            ocr_debug_dir=None,
            player_image_dir=str(PLAYER_IMAGE_DIR / job_id),
            player_image_url_prefix=f"/static/player_images/{job_id}",
            clip_dir=str(clip_dir),
            clip_url_prefix=f"/api/processing/clips/{job_id}",
            # Disable the pitch-keypoint/field-calibration pipeline for web jobs.
            # It runs an extra YOLO pass every few frames and the current model's
            # homographies are rejected, so it adds substantial latency without
            # contributing usable event evidence. Player and ball tracking remain on.
            pitch_model=None,
            # Yellow/red cards follow features.yaml (detect_cards).
            detect_cards=config.detect_cards,
            no_ocr=ocr_engine is None,
            no_scoreboard=ocr_engine is None,
            no_scorer_captions=False,
            # The full annotated render is off: it produced a 327 MB MJPG AVI that
            # Android cannot decode, and cost a copy and an encode every frame.
            write_annotated_video=False,
            no_display=True,
        )
        pipeline_result = process_video(arguments, progress_cb=report_progress)
        events = pipeline_result["events"]
        score_by_team_id = pipeline_result["score_by_team_id"]
        _set_job(job_id, stage="Saving match summary", progress_percent=PROGRESS_PERSIST)
        persistence_started = perf_counter()
        job["original_video_path"] = str(retain_original(
            job["video_path"], job_id, UPLOAD_DIR, ORIGINAL_DIR,
        ))
        _set_job(job_id, original_video_path=job["original_video_path"])
        match_id = None if job.get("batch_id") else _persist_match(job, events, fps, score_by_team_id)
        pipeline_metrics = pipeline_result.setdefault("metrics", {})
        phases = pipeline_metrics.setdefault("phases_seconds", {})
        phases["team_sampling"] = float(job.get("team_sampling_seconds", 0.0))
        phases["persistence"] = round(perf_counter() - persistence_started, 3)

        # Keyed by team id, not by the typed name. Matching on the name string
        # meant any event without a confident team silently left the sheet 0-0.
        team_names = {1: job["team_a_name"], 2: job["team_b_name"]}
        player_results = []
        for event in events:
            if str(event.get("event", "")).lower() != "goal":
                continue
            scorer = event.get("scorer") or {}
            team_id = int(scorer.get("team_id") or 0)
            assister = next((a for a in event.get("actors") or [] if a.get("role") == "assister"), None)
            player_results.append(
                {
                    "team_name": team_names.get(team_id),
                    "jersey_number": scorer.get("jersey_number"),
                    "player_name": scorer.get("player_name"),
                    "player_image": scorer.get("player_image"),
                    "name_source": scorer.get("identity_source"),
                    "assister": (
                        {
                            "jersey_number": assister.get("jersey_number"),
                            "player_name": assister.get("player_name"),
                            "name_source": assister.get("identity_source"),
                        }
                        if assister
                        else None
                    ),
                    "time_seconds": int(event.get("frame", 0)) / max(fps, 1.0),
                    "clip_url": event.get("clip_url"),
                }
            )
        from track_events import summarise_passes

        event_counts: dict[str, int] = {}
        # Shots on target per team. Stored in the events table like every
        # other event; the app's summary page does not list them.
        shots_on_target: dict[str, int] = {}
        for event in events:
            key = str(event.get("event", "event")).lower()
            event_counts[key] = event_counts.get(key, 0) + 1
            if key == "shot" and (event.get("details") or {}).get("on_target", True):
                team = _clean_team_name(event.get("team_name")) or "unknown team"
                shots_on_target[team] = shots_on_target.get(team, 0) + 1
        result = {
            "fps": fps,
            "db_response": {"success": True, "matchId": match_id},
            "match_id": match_id,
            "original_video_url": f"/api/matches/{match_id}/video" if match_id else None,
            "events": events,
            "event_counts": event_counts,
            "shots_on_target": shots_on_target,
            "pass_summary": summarise_passes(events),
            "score_sheet": [
                {"team_name": team_names[team_id], "score": score}
                for team_id, score in score_by_team_id.items()
            ],
            "broadcast_score_sheet": [
                {"team_name": team_names[int(team_id)], "score": score}
                for team_id, score in (pipeline_result.get("broadcast_score_by_team_id") or {}).items()
            ],
            "players": player_results,
            # One entry per merged clip; a goal and the shot before it share one.
            "clips": clips_from_events(events),
            "reel": _reel(job_id),
            "pipeline_metrics": pipeline_metrics,
            "commentary": pipeline_result.get("commentary", {}),
            "foul_diagnostics": pipeline_result.get("foul_diagnostics", []),
            # The features.yaml switches this analysis ran with.
            "features": pipeline_result.get("features", {}),
        }
        _set_job(
            job_id,
            status="completed",
            stage="Analysis complete",
            progress_percent=100,
            result=result,
        )
        if job.get("batch_id"):
            from .batches import checkpoint
            checkpoint(job["batch_id"], job_id)
    except Exception as exc:
        _set_job(
            job_id,
            status="failed",
            stage="Processing failed",
            progress_percent=0,
            error=str(exc),
        )
    finally:
        _release_job_files(job_id)


def _reel(job_id: str | None) -> dict | None:
    """The joined highlight reel of a job, if one was written and not yet expired."""
    if not job_id or not _SAFE_JOB_ID.fullmatch(job_id):
        return None
    path = CLIP_DIR / job_id / REEL_FILE_NAME
    if not path.is_file():
        return None
    return {
        "url": f"/api/processing/clips/{job_id}/{REEL_FILE_NAME}",
        "size_bytes": path.stat().st_size,
    }


@router.get("/api/processing/lineups")
def available_lineups():
    return match_lineups.options()


@router.post("/api/processing/submit-file", status_code=202)
async def submit_file(
    background_tasks: BackgroundTasks,
    video: UploadFile = File(...),
    user_id: int | None = Form(None),
    fixture_id: str | None = Depends(match_lineups.upload_selection),
):
    temporary_path = await _store_upload(video)
    job_id = _create_job(temporary_path, user_id)
    if isinstance(fixture_id, str):
        _set_job(job_id, fixture_id=fixture_id)
    _set_job(job_id, status="queued", stage="Queued for team detection")
    job_queue.submit(_detect_team_candidates, job_id)
    return {"job_id": job_id, "status": "queued"}


async def _store_upload(video: UploadFile) -> Path:
    suffix = Path(video.filename or "match.mp4").suffix.lower()
    if suffix not in {".mp4", ".mov", ".avi", ".mkv"}:
        raise HTTPException(status_code=415, detail="Unsupported video format.")
    temporary_path = UPLOAD_DIR / f"{uuid4()}{suffix}"
    size = 0
    try:
        with temporary_path.open("wb") as destination:
            while chunk := await video.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Video exceeds the 2 GB limit.")
                destination.write(chunk)
    except Exception:
        temporary_path.unlink(missing_ok=True)
        raise
    finally:
        await video.close()

    return temporary_path


@router.post("/api/processing/submit-url", status_code=202)
def submit_url(payload: VideoUrlRequest, background_tasks: BackgroundTasks):
    target = UPLOAD_DIR / f"{uuid4()}.mp4"
    try:
        with httpx.stream("GET", str(payload.video_url), follow_redirects=True, timeout=90) as response:
            response.raise_for_status()
            size = 0
            with target.open("wb") as destination:
                for chunk in response.iter_bytes(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(status_code=413, detail="Video exceeds the 2 GB limit.")
                    destination.write(chunk)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    job_id = _create_job(target, payload.user_id)
    _set_job(job_id, status="queued", stage="Queued for team detection")
    job_queue.submit(_detect_team_candidates, job_id)
    return {"job_id": job_id, "status": "queued"}


def _confirmed_team_names(payload: TeamConfirmationRequest) -> tuple[str, str]:
    """The stored team names for a confirmation, so no new spelling is created.

    A team id (the web dropdown sends one) must name an existing team. A typed
    name (older app builds) is mapped to the team it already refers to - literal
    name, alias or normalised spelling - and kept as typed only when no team
    matches, so those clients keep working.
    """
    names = []
    with SessionLocal() as db:
        for team_id, raw_name in (
            (payload.team_1_id, payload.team_1_name),
            (payload.team_2_id, payload.team_2_name),
        ):
            if team_id is not None:
                team = db.get(Team, team_id)
                if team is None:
                    raise HTTPException(status_code=422, detail="Choose a team from the list.")
                names.append(team.team_name)
                continue
            name = (raw_name or "").strip()
            if not name:
                raise HTTPException(status_code=422, detail="Choose a team for each kit.")
            existing = confirmed_team(db, name)
            names.append(existing.team_name if existing is not None else name)
    return names[0], names[1]


@router.post("/api/processing/confirm-teams/{job_id}", status_code=202)
def confirm_teams(
    job_id: str,
    payload: TeamConfirmationRequest,
    background_tasks: BackgroundTasks,
):
    team_1_name, team_2_name = _confirmed_team_names(payload)
    snapshot = _job_snapshot(job_id)
    match_date = payload.match_date.isoformat() if payload.match_date else None
    if team_1_name.casefold() == team_2_name.casefold():
        raise HTTPException(status_code=422, detail="Choose a different team for each kit.")
    if snapshot and snapshot["status"] == "awaiting_team_confirmation":
        if snapshot.get("fixture_id"):
            try:
                match_lineups.validate_teams(snapshot["fixture_id"], team_1_name, team_2_name)
            except ValueError as error:
                raise HTTPException(422, str(error)) from error
        fixture = verified_clip_fixture(Path(snapshot["video_path"]))
        if fixture:
            expected = fixture["teams"]
            if {team_key(t) for t in expected} != {team_key(team_1_name), team_key(team_2_name)}:
                raise HTTPException(422, f"This clip is {expected[0]} vs {expected[1]}. Enter these two teams for the pictured kits.")
            match_date = match_date or fixture["match_date"]
    if snapshot and snapshot.get("batch_id"):
        from .batches import validate_teams
        validate_teams(snapshot["batch_id"], team_1_name, team_2_name)
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Processing job not found.")
        if job["status"] != "awaiting_team_confirmation":
            raise HTTPException(
                status_code=409,
                detail=f"Team names cannot be confirmed while the job is {job['status']}.",
            )
        colors = job.get("detected_team_colors")
        if not colors or len(colors) != 2:
            raise HTTPException(status_code=409, detail="Detected team colors are unavailable.")
        job.update(
            {
                "team_a_name": team_1_name,
                "match_date": match_date,
                "team_a_color": _rgb_hex(colors[0]),
                "team_b_name": team_2_name,
                "team_b_color": _rgb_hex(colors[1]),
                "status": "queued",
                "stage": "Team names confirmed",
                "progress_percent": 14,
            }
        )
    if job.get("serial_batch"):
        from .batches import confirm_reference
        confirm_reference(job["batch_id"], job_id, job)
    else:
        job_queue.submit(_process_job, job_id)
    return {"job_id": job_id, "status": "queued"}


@router.get("/api/processing/clips/{job_id}/{file_name}")
def job_clip(job_id: str, file_name: str):
    """Serve one highlight clip.

    ExoPlayer will not play a stream without byte-range support, so this goes
    through FileResponse rather than returning the bytes directly.
    """
    if file_name.lower() in EVENT_REEL_FILES.values() and not separate_reels_enabled():
        raise HTTPException(404, "Reel disabled.")
    if not _SAFE_JOB_ID.fullmatch(job_id) or not _SAFE_CLIP_NAME.fullmatch(file_name):
        raise HTTPException(status_code=404, detail="Clip not found.")

    path = (CLIP_DIR / job_id / file_name).resolve()
    # Defence in depth: the patterns above already exclude separators and dots.
    if not path.is_file() or CLIP_DIR.resolve() not in path.parents:
        raise HTTPException(status_code=404, detail="Clip not found.")
    return FileResponse(
        path,
        media_type="video/mp4",
        headers={"Accept-Ranges": "bytes", "Cache-Control": "public, max-age=3600"},
    )


@router.get("/api/processing/status/{job_id}")
def job_status(job_id: str):
    job = _job_snapshot(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Processing job not found.")
    return {
        key: job.get(key)
        for key in (
            "job_id",
            "status",
            "stage",
            "progress_percent",
            "team_candidates",
            "error",
        )
    }


@router.get("/api/processing/result/{job_id}")
def job_result(job_id: str):
    job = _job_snapshot(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Processing job not found.")
    if job["status"] != "completed":
        raise HTTPException(status_code=409, detail=f"Job is {job['status']}.")
    return {"job_id": job_id, "status": "completed", "result": job["result"]}


@router.get("/api/history")
@router.get("/api/matches")
def get_matches(user_id: int | None = None, db: Session = Depends(get_db)):
    statement = select(Match).order_by(Match.match_date.desc())
    if user_id is not None:
        statement = statement.where(Match.user_id == user_id)
    matches = db.scalars(statement).all()
    return [
        {
            "matchId": match.match_id,
            "matchDate": match.match_date,
            "location": match.location,
            "userId": match.user_id,
            "status": match.status,
        }
        for match in matches
    ]


def _detected(occurrence_by_event: dict, event: Event, field: str):
    occurrence = occurrence_by_event.get(event.event_id)
    return getattr(occurrence, field, None) if occurrence is not None else None


@router.get("/api/matches/{match_id}/video")
def get_original_video(match_id: int, db: Session = Depends(get_db)):
    match = db.get(Match, match_id)
    path = original_path(match.source_video, ORIGINAL_DIR, UPLOAD_DIR) if match else None
    if path is None:
        raise HTTPException(status_code=404, detail="Original video is unavailable for this match.")
    return FileResponse(path, headers={"Accept-Ranges": "bytes"})


@router.get("/api/matches/{match_id}")
def get_match_summary(match_id: int, db: Session = Depends(get_db)):
    return _summary(match_id, db)


def _summary(match_id, db, *, include_media=True, flags=None):
    if flags is None:
        flags = load_features(log=False)
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=404, detail="Match not found.")
    plays = db.scalars(select(Play).where(Play.match_id == match_id)).all()
    events = db.scalars(select(Event).where(Event.match_id == match_id).order_by(Event.event_id)).all()
    event_ids = [event.event_id for event in events]
    occurrences = (
        # In insertion order: _persist_match writes the primary actor (scorer,
        # passer, shooter...) first, and readers take the first row as the event's.
        db.scalars(
            select(Occurrence)
            .where(Occurrence.event_id.in_(event_ids))
            .order_by(Occurrence.occurrence_id)
        ).all()
        if event_ids
        else []
    )
    if not flags.get("include_saved_assists", flags["assister_name"]):
        occurrences = [row for row in occurrences if row.role != "assister"]
    team_ids = [play.team_id for play in plays if play.team_id is not None]
    teams = db.scalars(select(Team).where(Team.team_id.in_(team_ids))).all() if team_ids else []
    player_ids = [row.player_id for row in occurrences if row.player_id is not None]
    players = db.scalars(select(Player).where(Player.player_id.in_(player_ids))).all() if player_ids else []
    # The event's own player is its FIRST occurrence (the primary actor). A dict
    # comprehension kept the last one, so a goal with an assist reported the
    # assister as the scorer in events[].jerseyNumber / playerName.
    occurrence_by_event = {}
    for row in occurrences:
        occurrence_by_event.setdefault(row.event_id, row)
    # Summaries and history must never present the fouled player as the fouler.
    foul_ids = {e.event_id for e in events if e.event_type == "foul"}
    for row in occurrences:
        if row.event_id in foul_ids and row.role == "fouler":
            occurrence_by_event[row.event_id] = row
    for key in foul_ids:
        if getattr(occurrence_by_event.get(key), "role", None) == "fouled":
            del occurrence_by_event[key]
    clip_scores = {play.play_id: 0 for play in plays}
    for event in events:
        primary = occurrence_by_event.get(event.event_id)
        if event.event_type == "goal" and primary and primary.play_id in clip_scores:
            clip_scores[primary.play_id] += 1
    reel = _reel(match.job_id)
    reel_urls = _event_reels(match.job_id, flags)
    sources = _clip_sources(match.job_id, len(events))
    jerseys = {o.player_id: o.detected_jersey_no for o in occurrences
               if o.player_id and o.detected_jersey_no is not None}
    return {
        "match": {
            "matchId": match.match_id,
            "matchDate": match.match_date,
            "location": match.location,
            "userId": match.user_id,
        },
        "reelUrl": reel["url"] if reel else _only_clip(events),
        "eventReels": reel_urls,
        "originalVideoUrl": (
            f"/api/matches/{match_id}/video"
            if include_media and original_path(match.source_video, ORIGINAL_DIR, UPLOAD_DIR) else None
        ),
        "teams": [
            {
                "teamId": team.team_id,
                "teamName": team.team_name,
                "primaryColor": team.primary_color,
            }
            for team in teams
        ],
        "play": [
            {
                "playId": play.play_id,
                "teamId": play.team_id,
                "matchId": play.match_id,
                "score": clip_scores[play.play_id],
            }
            for play in plays
        ],
        "events": [
            {
                "eventId": event.event_id,
                "sourceMatchId": sources[index] if sources else match_id,
                "eventType": event.event_type,
                "typeReelUrl": reel_urls.get(event.event_type),
                "eventName": event.event_name,
                "description": event.description,
                "clipFileLocation": event.video_path,
                "timeSec": event.time_seconds,
                # Clip bounds in the source video; timeSec - clipStartSec is
                # where the event happens inside the clip.
                "clipStartSec": event.clip_start_seconds,
                "clipEndSec": event.clip_end_seconds,
                # An event with no occurrence row used to raise KeyError here and
                # fail the whole summary with a 500.
                "teamName": _detected(occurrence_by_event, event, "detected_team_name"),
                "jerseyNumber": _detected(occurrence_by_event, event, "detected_jersey_no"),
                "playerName": _detected(occurrence_by_event, event, "detected_player_name"),
            }
            for index, event in enumerate(events)
        ],
        "occurBy": [
            {
                "occurId": row.occurrence_id,
                "eventId": row.event_id,
                "playId": row.play_id,
                "playerId": row.player_id,
                "startTime": row.start_time,
                "endTime": row.end_time,
                "detectedPlayerTrackId": row.detected_track_id,
                "detectedJerseyNo": row.detected_jersey_no,
                "detectedPlayerName": row.detected_player_name,
                "teamName": row.detected_team_name,
                "teamConfidence": row.team_confidence,
                "jerseyConfidence": row.jersey_confidence,
                "nameConfidence": row.name_confidence,
                # passer / receiver / scorer / assister / shooter / goalkeeper ...
                "role": row.role,
            }
            for row in occurrences
        ],
        "players": [
            {
                "playerId": player.player_id,
                "name": player.name,
                "jerseyNo": jerseys.get(player.player_id, player.jersey_no),
                "teamId": player.team_id,
            }
            for player in players
        ],
    }



def _only_clip(events):
    paths = {event.video_path for event in events if event.video_path}
    return next(iter(paths)) if len(paths) == 1 else None


def _event_reels(job_id, flags):
    if not job_id or not _SAFE_JOB_ID.fullmatch(job_id) or not separate_reels_enabled(flags):
        return {}
    return {kind: f"/api/processing/clips/{job_id}/{name}"
            for kind, name in EVENT_REEL_FILES.items() if (CLIP_DIR / job_id / name).is_file()}


def _clip_sources(job_id, size):
    """Preserve clip boundaries when the match clock restarts in a batch."""
    from . import batches
    if not job_id or not _SAFE_JOB_ID.fullmatch(job_id) or not (batches.ROOT / (job_id + ".json")).exists():
        return []
    with batches.lock:
        batch = batches.load(job_id)
    ids = [clip["id"] for clip in batches.ordered(batch["clips"]) if not clip["excluded"]
           for event in (clip.get("result") or {}).get("events", [])]
    # Never join a pass and goal across clips when old metadata is incomplete.
    return ids if len(ids) == size else list(range(size))


@router.get("/api/matches/{match_id}/written-summary")
def read_match_summary(match_id: int, team: str | None = None):
    flags = load_features(log=False)
    if not flags["save_written_summary"]:
        return {"summary": None}
    team = written_summary.selected_team(team, flags)
    with SessionLocal() as db:
        saved = written_summary.find_saved_summary(db, team, match_id=match_id)
        if not saved:
            return {"summary": None}
        return {"summary": saved.summary_text}


@router.post("/api/matches/{match_id}/written-summary")
def write_match_summary(match_id: int, team: str | None = None):
    # Release the database connection before waiting for local text generation.
    with SessionLocal() as db:
        saved_match = get_match_summary(match_id, db)

    flags = load_features(log=False)
    team = written_summary.selected_team(team, flags, [saved_match])
    groups = {}
    for event in saved_match["events"]:
        groups.setdefault(event["sourceMatchId"], []).append(event)
    if len(groups) > 1:
        clips = [dict(saved_match, events=events) for events in groups.values()]
        paragraph = written_summary.generate_batch_summary(
            [written_summary.for_team(clip, team) for clip in clips] if team else clips)
    else:
        facts = written_summary.for_team(saved_match, team) if team else saved_match
        paragraph = written_summary.generate_summary(facts)
    if flags["save_written_summary"]:
        with SessionLocal.begin() as db:
            written_summary.save_summary(db, paragraph, team, match_id=match_id)
    return {"match_id": match_id, "model": written_summary.MODEL, "summary": paragraph}


