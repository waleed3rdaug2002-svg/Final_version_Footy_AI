"""Persistent batch orchestration; does not modify per-clip detection."""
import json
import re
import threading
from pathlib import Path
from uuid import uuid4
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix='/api/batches', tags=['batches'])
ROOT = Path(__file__).resolve().parents[1] / 'batch_state'
ROOT.mkdir(exist_ok=True)
lock = threading.RLock()

def recover_interrupted_combines():
    for path in ROOT.glob('*.json'):
        with lock:
            batch=load(path.stem)
            if batch['status']=='combining':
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

@router.post('')
def create(payload: Create):
    if not 2 <= len(payload.names) <= 50:
        raise HTTPException(422, 'Choose between 2 and 50 clips')
    batch = dict(id=str(uuid4()), user_id=payload.user_id, status='uploading', reel=None,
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
            if job:
                clip.update(status=job['status'], progress_percent=job.get('progress_percent',0),
                            stage=job.get('stage'), error=job.get('error'),
                            team_candidates=job.get('team_candidates'), result=job.get('result'))
            elif clip['status'] not in ('pending','completed','failed'):
                clip.update(status='failed', error='Server restarted. Retry this clip.')
        save(batch)
        result = dict(batch)
        result['clips'] = ordered(batch['clips'])
        return result

class Attach(BaseModel):
    job_id: str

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
    return status(batch_id)

def checkpoint(batch_id, job_id):
    from . import processing as p
    with lock:
        batch=load(batch_id)
        clip=next(c for c in batch['clips'] if c['job_id']==job_id)
        job=p._job_snapshot(job_id)
        clip.update(result=job['result'], status=job['status'], progress_percent=100,
                    persistence_job={k:job.get(k) for k in ('job_id','video_path','original_video_path','user_id','team_a_name','team_a_color','team_b_name','team_b_color','match_date')})
        save(batch)

@router.post('/{batch_id}/finish')
def finish(batch_id: str):
    from . import processing as p
    with lock:
        batch=status(batch_id)
        included=[c for c in batch['clips'] if not c['excluded']]
        if not included or any(c['status']!='completed' or not c.get('clock_checked') for c in included):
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
        reel=folder/'reel.mp4'
        if normalized and not concat_clips(normalized,str(reel)):
            raise RuntimeError('Could not combine highlights')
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
