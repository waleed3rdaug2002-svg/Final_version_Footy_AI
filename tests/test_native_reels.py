"""Exercise the installed media stack without loading any detector."""
from pathlib import Path
import subprocess
import av
import pytest
from highlights.encoder import ffmpeg_binary
from highlights.export import export_highlights


@pytest.mark.parametrize("separate", [False, True])
def test_audio_and_reels(tmp_path, separate):
    source = tmp_path / "video.mp4"
    subprocess.run([ffmpeg_binary(), "-loglevel", "error", "-f", "lavfi", "-i",
                    "testsrc2=size=160x90:rate=25:duration=32", "-f", "lavfi", "-i",
                    "sine=frequency=440:duration=32", "-c:v", "libx264", "-c:a", "aac",
                    str(source)], check=True)
    events = [{"event": "goal", "frame": 150}, {"event": "foul", "frame": 675}]
    result = export_highlights(str(source), events, 25, str(tmp_path), "/clips", total_frames=800,
                               separate_goal_foul_reels=separate)
    assert len(result["clips"]) == 2
    for name in ["reel.mp4", "goals.mp4", "fouls.mp4"]:
        path = tmp_path / name
        expected = separate or name == "reel.mp4"
        assert path.exists() == expected
        if expected:
            with av.open(str(path)) as media:
                assert media.streams.video[0].codec_context.name == "h264"
                assert media.streams.audio[0].codec_context.name == "aac"
                assert next(media.decode(video=0)).width == 160
