"""Persistent batch orchestration; does not modify per-clip detection."""
import json
import re
import threading
from pathlib import Path
from uuid import uuid4
from fastapi import APIRouter, HTTPException, File, Form, UploadFile
from pydantic import BaseModel
from feature_flags import load_features, separate_reels_enabled

router = APIRouter(prefix='/api/batches', tags=['batches'])
ROOT = Path(__file__).resolve().parents[1] / 'batch_state'
ROOT.mkdir(exist_ok=True)
lock = threading.RLock()

def recover_interrupted_combines():
    for path in ROOT.glob('*.json'):
        with lock:
            batch=load(path.stem)
            if batch.get('sequential') and batch['status'] not in ('completed', 'combine_failed'):
                restore_queue(batch)
            elif batch['status']=='combining':
                batch.update(status='combine_failed',error='Server restarted while combining. Retry the combined highlight.')
                save(batch)

def ordered(clips):
    return sorted(clips, key=lambda c: (c.get('clock') is None, c.get('clock') or 0, c['upload_index']))

def load(batch_id):
    if not re.fullmatch(r'[a-f0-9-]{36}', batch_id):
        raise HTTPException(404, 'Batch not found')
    path = ROOT / (batch_id + '.json')
    if not path.exists():
        raise HTTPException(404, 'Batch not found')
    return json.loads(path.read_text(encoding='utf-8'))

def save(batch):
    path = ROOT / (batch['id'] + '.json')
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(batch), encoding='utf-8')
    temp.replace(path)

def validate_teams(batch_id, first, second):
    with lock:
        batch=load(batch_id)
        pair=sorted([first,second])
        if batch.get('teams') and batch['teams']!=pair:
            raise HTTPException(422,'Use the same two match teams for every clip; kit order may differ')
        batch['teams']=pair
        save(batch)

class Create(BaseModel):
    user_id: int
    names: list[str]
    sequential: bool = False
    fixture_id: str | None = None

@router.post('')
def create(payload: Create):
    if not load_features(log=False)["batch_uploads"]:
        raise HTTPException(403, "Multiple uploads are disabled.")
    if payload.fixture_id:
        from ..match_lineups import validate_selection
        try:
            validate_selection(payload.fixture_id)
        except ValueError as err:
            raise HTTPException(422, str(err)) from err
    if not 2 <= len(payload.names) <= 50:
        raise HTTPException(422, 'Choose between 2 and 50 clips')
    batch = dict(id=str(uuid4()), user_id=payload.user_id, fixture_id=payload.fixture_id, sequential=payload.sequential, status='uploading', reel=None,
                 clips=[dict(id=str(uuid4()), name=n, upload_index=i, status='pending', clock=None,
                             job_id=None, excluded=False) for i,n in enumerate(payload.names)])
    with lock: save(batch)
    return batch

@router.get('/{batch_id}')
def status(batch_id: str):
    from . import processing as p
    with lock:
        batch = load(batch_id)
        for clip in batch['clips']:
            job = p._job_snapshot(clip.get('job_id'))
            if job and not (batch.get('sequential') and job['status']=='completed' and not clip.get('persistence_job')):
                clip.update(status=job['status'], progress_percent=job.get('progress_percent',0),
                            stage=job.get('stage'), error=job.get('error'),
                            team_candidates=job.get('team_candidates'), result=job.get('result'))
            elif not job and clip['status'] not in ('pending','completed','failed'):
                clip.update(status='failed', error='Server restarted. Retry this clip.')
        save(batch)
        result = dict(batch)
        result['clips'] = [{k:v for k,v in c.items() if k != 'queued_path'} for c in ordered(batch['clips'])]
        return result

class Attach(BaseModel):
    job_id: str


@router.post('/{batch_id}/clips/{clip_id}/written-summary')
def write_clip_summary(batch_id: str, clip_id: str):
    from ..written_summary import MODEL, generate_summary
    with lock:
        batch = load(batch_id)
    clip = next((item for item in batch['clips'] if item['id'] == clip_id), None)
    if not clip or clip.get('excluded'):
        raise HTTPException(404, 'Clip not found')
    if clip['status'] != 'completed' or not clip.get('result'):
        raise HTTPException(409, 'Finish analysing this clip first')
    result = clip['result']
    events = summary_events(result)
    teams = [{'teamName': row['team_name']} for row in result['score_sheet']]
    return {'clip_id': clip_id, 'model': MODEL,
            'summary': generate_summary({'events': events, 'teams': teams})}

def summary_events(result):
    fps = result.get('fps') or 0
    events = []
    for event in result['events']:
        actor = next((a for a in event.get('actors', []) if a.get('role') == 'fouler'), None) or event.get('scorer') or {}
        events.append({
            'eventType': event['event'],
            'timeSec': event['frame'] / fps if fps > 0 and event.get('frame') is not None else None,
            'teamName': actor.get('team_name') or event.get('team_name'),
            'playerName': actor.get('player_name'),
            'identityUnconfirmed': actor.get('unconfirmed'),
        })
    return events


@router.get('/{batch_id}/written-summary')
def saved_batch_summary(batch_id: str, team: str | None = None):
    from .processing import read_match_summary
    with lock:
        match_id = load(batch_id).get("match_id")
    return read_match_summary(match_id, team) if match_id else {"summary": None}


@router.post('/{batch_id}/written-summary')
def write_batch_summary(batch_id: str, team: str | None = None):
    from .. import written_summary as recaps
    with lock:
        batch = load(batch_id)
    if batch.get("match_id"):
        from .processing import write_match_summary
        return write_match_summary(batch["match_id"], team)
    clips = [{"teams": [{"teamName": r["team_name"]} for r in c["result"]["score_sheet"]],
              "events": summary_events(c["result"])} for c in ordered(batch["clips"])
             if not c["excluded"] and c["status"] == "completed" and c.get("result")]
    if not clips:
        raise HTTPException(409, "Waiting for the first completed clip")
    selected = recaps.selected_team(team, load_features(log=False), clips)
    if selected:
        clips = [recaps.for_team(c, selected) for c in clips]
    return {"model": recaps.MODEL, "summary": recaps.generate_batch_summary(clips)}


@router.post('/{batch_id}/clips/{clip_id}/attach')
def attach(batch_id: str, clip_id: str, payload: Attach):
    from . import processing as p
    with lock:
        batch = load(batch_id)
        clip = next((c for c in batch['clips'] if c['id']==clip_id), None)
        job = p._job_snapshot(payload.job_id)
        if not clip or not job or job.get('user_id') != batch['user_id']:
            raise HTTPException(404, 'Clip not found')
        if clip['status'] not in ('pending','failed') or batch['status'] in ('combining','completed'):
            raise HTTPException(409, 'This clip cannot be replaced')
        if batch.get('sequential'):
            raise HTTPException(409, 'Use the batch clip upload endpoint')
        if job.get('batch_id'):
            raise HTTPException(409, 'Job already belongs to a batch')
        if job['status'] not in ('queued','detecting_teams','awaiting_team_confirmation'):
            raise HTTPException(409, 'Clip is already analysing')
        clip.update(job_id=payload.job_id, status=job['status'], excluded=False,
                    clock=None, clock_checked=False, result=None, error=None)
        p._set_job(payload.job_id, batch_id=batch_id)
        batch.update(reel=None, status='processing')
        save(batch)
    p.job_queue.submit(read_clock, batch_id, clip_id, payload.job_id)
    return status(batch_id)

REFERENCE_FIELDS = ('team_a_name', 'team_a_color', 'team_b_name', 'team_b_color', 'match_date')


def next_clip(batch):
    """Analyse in selection order; present results in match-clock order."""
    included = sorted((c for c in batch['clips'] if not c['excluded']),
                      key=lambda c: c['upload_index'])
    return next((c for c in included if c['status'] != 'completed'), None)


@router.post('/{batch_id}/clips/{clip_id}/upload', status_code=202)
async def upload_clip(batch_id: str, clip_id: str, user_id: int = Form(...), video: UploadFile = File(...)):
    from . import processing as p

    def target():
        batch = load(batch_id)
        clip = next((c for c in batch['clips'] if c['id'] == clip_id), None)
        if not clip or batch['user_id'] != user_id or not batch.get('sequential'):
            raise HTTPException(404, 'Batch clip not found')
        if clip['excluded'] or batch['status'] in ('completed','combining'):
            raise HTTPException(409, 'Batch clip is closed')
        return batch, clip

    with lock:
        _, clip = target()
        if clip.get('job_id') and clip['status'] != 'failed':
            return {'job_id': clip['job_id']}
    path = await p._store_upload(video)
    try:
        with lock:
            batch, clip = target()
            if clip.get('job_id') and clip['status'] != 'failed':
                path.unlink(missing_ok=True)
                return {'job_id': clip['job_id']}
            job_id = p._create_job(path, user_id)
            p._set_job(job_id, batch_id=batch_id, serial_batch=True, status='waiting', stage='In queue')
            clip.update(job_id=job_id, queued_path=str(path), status='waiting', clock=None,
                        clock_checked=False, result=None, error=None)
            batch['status'] = 'processing'
            save(batch)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    advance(batch_id)
    return {'job_id': job_id}


def advance(batch_id):
    """Claim one ready upload, or enqueue the final reel, even with the app closed."""
    from . import processing as p
    with lock:
        batch = load(batch_id)
        if batch['status'] in ('completed', 'combining', 'combine_failed'):
            return
        clip = next_clip(batch)
        if clip is None:
            if any(not c['excluded'] for c in batch['clips']):
                finish(batch_id)
            return
        if clip['status'] != 'waiting':
            return
        reference = batch.get('kit_reference')
        job_id = clip['job_id']
        clip['status'] = 'queued'
        p._set_job(job_id, status='queued', stage='Starting clip', fixture_id=batch.get('fixture_id'), **(reference or {}))
        save(batch)
        p.job_queue.submit(start_clip, batch_id, clip['id'], job_id, bool(reference))


def start_clip(batch_id, clip_id, job_id, has_reference):
    from . import processing as p
    read_clock(batch_id, clip_id, job_id)
    if has_reference:
        run_analysis(batch_id, job_id)
    else:
        p._detect_team_candidates(job_id)
        record_failure(batch_id, job_id)


def confirm_reference(batch_id, job_id, job):
    from . import processing as p
    with lock:
        batch = load(batch_id)
        batch['kit_reference'] = {key: job.get(key) for key in REFERENCE_FIELDS}
        save(batch)
        p.job_queue.submit(run_analysis, batch_id, job_id)


def record_failure(batch_id, job_id):
    from . import processing as p
    job = p._job_snapshot(job_id)
    if job and job['status'] == 'failed':
        with lock:
            batch = load(batch_id)
            clip = next((c for c in batch['clips'] if c['job_id'] == job_id), None)
            if clip:
                clip.update(status='failed', error=job.get('error'))
                save(batch)


def run_analysis(batch_id, job_id):
    from . import processing as p
    p._process_job(job_id)
    record_failure(batch_id, job_id)
    advance(batch_id)


def restore_queue(batch):
    from . import processing as p
    if batch['status'] == 'combining':
        batch.update(status='combine_failed', error='Combining was interrupted. Resume to finish.')
        save(batch)
        return
    for clip in batch['clips']:
        if clip['excluded'] or clip['status'] in ('completed','failed','pending'):
            continue
        path = Path(clip.get('queued_path') or '')
        if not path.is_file():
            clip.update(status='failed', error='Upload unavailable after restart.')
            continue
        job_id = p._create_job(path, batch['user_id'])
        p._set_job(job_id, batch_id=batch['id'], serial_batch=True, status='waiting', stage='In queue')
        clip.update(job_id=job_id, status='waiting')
    save(batch)
    advance(batch['id'])


def read_clock(batch_id, clip_id, job_id):
    import cv2
    from . import processing as p
    from scoreboard.reader import paddle_ocr_fn
    capture = None
    value = None
    try:
        job = p._job_snapshot(job_id)
        capture = cv2.VideoCapture(job['video_path'])
        fps = capture.get(cv2.CAP_PROP_FPS) or 25
        count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        read = paddle_ocr_fn(p.model_cache.paddle_ocr())
        readings = []
        for second in (0, 1, 2, 4, 8):
            frame_no = int(second*fps)
            if frame_no >= count: break
            capture.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
            ok, frame = capture.read()
            if not ok: continue
            for text, confidence, box in read(frame[:int(frame.shape[0]*.3)]):
                match = re.fullmatch(r'\s*(\d{1,3}):([0-5]\d)\s*', text)
                if match and confidence >= .8:
                    readings.append((second,int(match[1])*60+int(match[2])))
        # Two agreeing observations reduce accidental timestamps; no detector state is changed.
        for t,a in readings:
            if any(u>t and abs((b-a)-(u-t))<=2 for u,b in readings):
                value=a; break
    except Exception:
        pass  # Unreadable clocks intentionally fall back to upload order.
    finally:
        if capture: capture.release()
    with lock:
        batch=load(batch_id)
        clip=next(c for c in batch['clips'] if c['id']==clip_id)
        if clip.get('job_id') != job_id:
            return
        clip.update(clock=value, clock_checked=True)
        save(batch)

@router.post('/{batch_id}/clips/{clip_id}/exclude')
def exclude(batch_id: str, clip_id: str):
    with lock:
        batch=load(batch_id)
        clip=next((c for c in batch['clips'] if c['id']==clip_id),None)
        if not clip or clip['status'] not in ('failed','pending'):
            raise HTTPException(409,'Only failed or unuploaded clips can be excluded')
        clip['excluded']=True
        save(batch)
        if batch.get('sequential'):
            advance(batch_id)
    return status(batch_id)

def checkpoint(batch_id, job_id):
    from . import processing as p
    with lock:
        batch=load(batch_id)
        clip=next(c for c in batch['clips'] if c['job_id']==job_id)
        job=p._job_snapshot(job_id)
        clip.update(result=job['result'], status=job['status'], progress_percent=100,
                    persistence_job={k:job.get(k) for k in ('job_id','video_path','original_video_path','user_id','team_a_name','team_a_color','team_b_name','team_b_color','match_date','fixture_id')})
        save(batch)

@router.post('/{batch_id}/finish')
def finish(batch_id: str):
    from . import processing as p
    with lock:
        status(batch_id)
        batch=load(batch_id)
        included=[c for c in batch['clips'] if not c['excluded']]
        if not included or any(c['status']!='completed' or not c.get('clock_checked') or not c.get('persistence_job') for c in included):
            raise HTTPException(409,'All included clips must finish first')
        if batch['status'] in ('combining','completed'): return batch
        teams=[{c['persistence_job']['team_a_name'],c['persistence_job']['team_b_name']} for c in included]
        if any(pair!=teams[0] for pair in teams):
            raise HTTPException(409,'All clips must belong to the same two teams')
        batch.update(status='combining', error=None)
        save(batch)
    p.job_queue.submit(combine, batch_id)
    return batch

def combine(batch_id):
    import copy
    import subprocess
    from highlights.encoder import ffmpeg_binary, concat_clips
    from . import processing as p
    try:
        batch=load(batch_id)
        clips=[c for c in ordered(batch['clips']) if not c['excluded']]
        folder=p.CLIP_DIR / batch_id
        folder.mkdir(exist_ok=True)
        normalized=[]
        kinds=[]
        events=[]
        first=clips[0]['persistence_job']
        for clip in clips:
            result=clip['result']
            for event in result['events']:
                event=copy.deepcopy(event)
                frame=event.get('frame',0)
                event['frame']=frame/max(result.get('fps',25),1)
                event['end_frame']=event.get('end_frame',frame)/max(result.get('fps',25),1)
                events.append(event)
            for highlight in result['clips']:
                source=p.CLIP_DIR / clip['job_id'] / Path(highlight['url']).name
                target=folder / f'part-{len(normalized)}.mp4'
                # Normalize differing resolutions, frame rates and audio before concatenation.
                command=[ffmpeg_binary(),'-y','-i',str(source),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo',
                         '-map','0:v:0','-map','0:a:0?', '-vf','scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
                         '-r','25','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p',
                         '-c:a','aac','-ar','48000','-ac','2','-shortest',str(target)]
                # For silent sources explicitly select generated silence.
                # Existing event exports generally retain audio; probe streams without changing detection.
                from highlights.encoder import probe
                info=probe(str(source))
                if info is None:
                    inspection=subprocess.run([ffmpeg_binary(),'-hide_banner','-i',str(source)],capture_output=True,text=True,timeout=60)
                    if 'Video:' not in inspection.stderr:
                        raise RuntimeError('Could not read highlight media properties')
                    has_audio='Audio:' in inspection.stderr
                else:
                    has_audio=info.has_audio
                if not has_audio:
                    command[command.index('0:a:0?')]='1:a:0'
                subprocess.run(command,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=600)
                normalized.append(str(target))
                kinds.append(highlight.get("event_types", []))
        reel=folder/'reel.mp4'
        if normalized and not concat_clips(normalized,str(reel)):
            raise RuntimeError('Could not combine highlights')
        if separate_reels_enabled():
            from highlights.export import EVENT_REEL_FILES
            import logging
            for kind, name in EVENT_REEL_FILES.items():
                paths = [path for path, types in zip(normalized, kinds) if kind in types]
                if paths:
                    try:
                        concat_clips(paths, str(folder / name))
                    except OSError:
                        logging.exception("Using individual highlights for %s", kind)
        # One persisted match for the batch; per-clip URLs and local times stay intact.
        job=dict(first, job_id=batch_id)
        match_id=p._persist_match(job,events,1.0)
        with lock:
            batch=load(batch_id)
            batch.update(status='completed',match_id=match_id,reel=f'/api/processing/clips/{batch_id}/reel.mp4' if normalized else None)
            save(batch)
    except Exception as exc:
        with lock:
            batch=load(batch_id); batch.update(status='combine_failed',error=str(exc)); save(batch)
