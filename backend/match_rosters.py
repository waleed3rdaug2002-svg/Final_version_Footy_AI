"""Date-scoped lineups; never replace today's database roster for an old video."""
import json
from datetime import date
from pathlib import Path
import re
import unicodedata

LINEUP_DIR = Path(__file__).resolve().parents[1] / "data" / "match_rosters"


def team_key(name: str) -> str:
    value = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", value).strip("_")


def match_squad(team_name: str, match_date: str, root: Path = LINEUP_DIR) -> list[dict]:
    """An exact date/team lookup; missing lineups stay empty instead of guessing."""
    day = date.fromisoformat(match_date).isoformat()
    key = team_key(team_name)
    if not key:
        return []
    path = root / day / f"{key}.json"
    if not path.is_file():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("match_date") != day or team_key(data.get("team_name", "")) != key:
        raise ValueError(f"Lineup metadata does not match {team_name} on {day}")
    players = data["players"]
    numbers = [int(p["jersey_no"]) for p in players]
    if len(set(numbers)) != len(numbers) or any(not str(p.get("name", "")).strip() for p in players):
        raise ValueError(f"Invalid lineup for {team_name} on {day}")
    return players
