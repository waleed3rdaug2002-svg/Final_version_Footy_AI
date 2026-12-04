import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from backend.routers import batches

class BatchOrderingTests(unittest.TestCase):
    def test_mixed_clock_and_stable_ties(self):
        clips=[{'upload_index':0,'clock':None},{'upload_index':1,'clock':600},
               {'upload_index':2,'clock':120},{'upload_index':3,'clock':None},{'upload_index':4,'clock':120}]
        self.assertEqual([c['upload_index'] for c in batches.ordered(clips)],[2,4,1,0,3])
    def test_no_clocks(self):
        clips=[{'upload_index':i,'clock':None} for i in range(4)]
        self.assertEqual(batches.ordered(clips),clips)
    def test_persistent_state_roundtrip(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(batches,'ROOT',Path(folder)):
            b=batches.create(batches.Create(user_id=2,names=['first.mp4','second.mp4']))
            self.assertEqual(batches.load(b['id']),b)
            b['clips'][0]['excluded']=True
            batches.save(b)
            self.assertTrue(batches.load(b['id'])['clips'][0]['excluded'])
    def test_invalid_ids(self):
        from fastapi import HTTPException
        with self.assertRaises(HTTPException):batches.load('../outside')
if __name__=='__main__':unittest.main()
