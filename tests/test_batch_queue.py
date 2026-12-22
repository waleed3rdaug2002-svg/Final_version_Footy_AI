"""Exercise the queue through the mobile HTTP contract, without running detection models."""
from collections import deque
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from unittest.mock import patch
from backend.routers import batches


def test_progressive_match_queue(tmp_path, monkeypatch):
    with patch('pyodbc.connect'):
        from backend.routers import processing
    monkeypatch.setattr(batches, 'ROOT', tmp_path)
    monkeypatch.setattr(processing, 'UPLOAD_DIR', tmp_path)
    monkeypatch.setattr(processing, '_jobs', {})
    work = deque()
    monkeypatch.setattr(processing.job_queue, 'submit', lambda fn, *args: work.append((fn, args)))
    def step():
        fn, args = work.popleft()
        fn(*args)
    def read_clock(batch_id, clip_id, job_id):
        batch = batches.load(batch_id)
        clip = next(c for c in batch['clips'] if c['id'] == clip_id)
        clip.update(clock=[100, 50, None][clip['upload_index']], clock_checked=True)
        batches.save(batch)
    monkeypatch.setattr(batches, 'read_clock', read_clock)
    sampled = []
    def sample(job):
        sampled.append(job)
        processing._set_job(job, status='awaiting_team_confirmation',
                            detected_team_colors=[[4, 8, 250], [240, 50, 30]])
    monkeypatch.setattr(processing, '_detect_team_candidates', sample)
    monkeypatch.setattr(processing, '_confirmed_team_names', lambda payload: ('Blue', 'Red'))
    monkeypatch.setattr(processing, 'verified_clip_fixture', lambda path: None)
    seen = []
    def detect(job_id):
        job = processing._job_snapshot(job_id)
        seen.append(tuple(job[k] for k in batches.REFERENCE_FIELDS))
        result = dict(events=[dict(event='goal', frame=25)], fps=25, clips=[],
                      score_sheet=[dict(team_name='Blue', score=1), dict(team_name='Red',score=0)])
        processing._set_job(job_id, result=result, status='completed')
        batches.checkpoint(job['batch_id'], job_id)
    monkeypatch.setattr(processing, '_process_job', detect)
    app = FastAPI()
    app.include_router(batches.router)
    app.include_router(processing.router)
    client = TestClient(app)
    batch = client.post('/api/batches', json=dict(user_id=7,names=['a','b','c'],sequential=True)).json()
    url = '/api/batches/' + batch['id']
    status = lambda: client.get(url).json()
    def upload(i):
        clip_url = url + '/clips/' + batch['clips'][i]['id'] + '/upload'
        r = client.post(clip_url, data={'user_id':'7'},files={'video':('v.mp4',b'example','video/mp4')})
        assert r.status_code == 202, r.text
        return r.json()['job_id']
    upload(1)
    assert not work
    first = upload(0)
    upload(2)
    assert upload(0) == first
    assert len(work) == 1
    step()
    assert not work and sampled == [first]
    r = client.post('/api/processing/confirm-teams/'+first,json={'team_1_name':'Blue','team_2_name':'Red'})
    assert r.status_code == 202, r.text
    for count in [1,2,3]:
        step()
        snapshot = status()
        ready = [c for c in snapshot['clips'] if c.get('result')]
        assert len(ready) == count
        assert not snapshot['reel']
        assert sum(len(c['result']['events']) for c in ready) == count
        if count == 1:
            assert [c['status'] for c in sorted(snapshot['clips'],key=lambda c:c['upload_index'])] == ['completed','queued','waiting']
            # Reopening the app only reads status and cannot enqueue duplicates.
            assert len(work) == 1 and status()['status'] == 'processing'
        if count == 3:
            assert [c['name'] for c in ready] == ['b','a','c']
    assert len(set(seen)) == 1 and seen[0][:4] == ('Blue','#0408FA','Red','#F0321E')
    assert sampled == [first]
    assert len(work) == 1 and work[0][0] is batches.combine
    assert client.post(url+'/finish').json()['status'] == 'combining'
    assert len(work) == 1
