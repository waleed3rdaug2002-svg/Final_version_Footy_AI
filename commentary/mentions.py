"""Player names in the commentary: which squad player was named, and when.

Each player gets name keys from the roster: the full name, the surname (with
its particle - "van Dijk", "De Bruyne"), and the first name when it is unique
across both squads and long enough to be a name rather than a word
("Vinícius", "Rodrygo"). Single-name players ("Rodri", "Pedri") are their
full name. Keys and transcript words are compared casefolded and without
accents; long keys tolerate a speech-to-text misspelling (difflib >= 0.84).

A surname that is also an ordinary English word ("White", "Rice", "Young")
counts only together with the first name - otherwise "a white shirt" names Ben
White. A key shared by several players (two Silvas) gives a mention with
several candidates; the caller decides by team or by who had the ball.

Each mention also records the cue words around it (scoring, passing, foul,
being fouled), which ``commentary.assign`` turns into roles.
"""

import difflib
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass, field, replace
from typing import Dict, List, Optional, Sequence, Tuple

from .transcribe import Word

FUZZY_MIN_RATIO = 0.84
JOINED_MIN_RATIO = 0.9
FUZZY_MIN_LENGTH = 5
FIRST_NAME_MIN_LENGTH = 5
PARTICLES = {
    "da", "de", "di", "do", "dos", "das", "del", "der", "den", "van", "von", "la", "le",
    "el", "al", "ter", "ten", "mac", "mc", "st", "bin", "ibn", "ben",
}
SUFFIXES = {"jr", "junior", "sr", "ii", "iii"}
COMMON_WORDS = {
    "white", "rice", "young", "gray", "grey", "king", "brown", "green", "hall", "mount",
    "stones", "walker", "may", "page", "long", "little", "best", "cash", "field", "wood",
    "ward", "james", "rose", "bell", "hill", "wall", "mane", "lens", "neto", "gil", "can", "woods", "words",
    "alba", "marc", "silva", "santos", "costa", "lima", "pereira", "alves", "dias", "sole",
    "said", "will", "max", "mark", "son", "kim", "lee", "park", "ali", "hoe", "back",
    "your", "what", "on", "off", "this", "that", "there", "here", "with", "from", "then",
    "the", "and", "but", "for", "into", "again", "just", "well", "when", "which",
}
# Cue words, compared on normalised text, looked for within CUE_WINDOW words.
CUE_WINDOW = 4
SCORING_CUES = {
    "scores", "scored", "score", "goal", "goals", "finishes", "finish", "finished", "header",
    "heads", "headed", "volley", "volleys", "fires", "fired", "slots", "slotted", "taps",
    "tapped", "tucks", "tucked", "nets", "netted", "converts", "converted", "strikes", "smashes",
    "curls", "curled", "buries", "lashes", "rifles", "nods", "chips", "lobs", "brace", "hattrick",
}
PASSING_CUES = {
    "cross", "crosses", "crossed", "pass", "passes", "passed", "assist", "assists", "assisted",
    "delivery", "cutback", "squares", "squared", "lays", "laid", "picks", "picked", "finds", "found",
    "feeds", "fed", "threads", "corner", "setup", "set", "ball", "through",
    "finding", "picking", "playing", "plays", "slides", "whips", "whipped", "floats",
}
FOUL_CUES = {
    "foul", "fouls", "fouled", "booked", "booking", "yellow", "red", "card", "caution",
    "brings", "brought", "trips", "tripped", "clips", "clipped", "challenge", "tackle", "late",
    "hacks", "upends", "catches", "bringing", "tripping", "clipping", "fouling",
}
VICTIM_MARKERS = {"on", "down"}   # "foul on X", "brings down X"
AGENT_MARKERS = {"by", "from"}    # "foul by X", "cross from X"
# "for" names who a card is for, but after a pass it names the receiver
# ("looking for Romero" - Romero scored), so it is its own label.
FOR_MARKERS = {"for"}


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).casefold()
    text = text.replace("'s", "").replace("’s", "")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


@dataclass(frozen=True)
class Candidate:
    team_id: int
    jersey_no: int
    name: str
    position: Optional[str]
    score: float  # 0-1: how well and how specifically the words matched
    raw_score: float = 0.0  # before sharing with other players of the same spoken name


@dataclass
class Mention:
    start: float
    end: float
    text: str
    candidates: List[Candidate]
    word_index: int
    cues_before: List[str] = field(default_factory=list)
    cues_after: List[str] = field(default_factory=list)

    def best_for_team(self, team_id: int) -> Optional[Candidate]:
        options = [c for c in self.candidates if team_id in (0, c.team_id)]
        if not options:
            return None
        if team_id and len(options) == 1 and len(self.candidates) > 1:
            # "Romero" was shared between Levante's and Sevilla's Romero; the
            # team settles it, so this player gets the full match back.
            return replace(options[0], score=options[0].raw_score or options[0].score)
        return max(options, key=lambda c: c.score)


@dataclass
class _Key:
    tokens: Tuple[str, ...]
    player: dict
    team_id: int
    weight: float


def _name_tokens(name: str) -> List[str]:
    return [t for t in normalise(name).split() if t not in SUFFIXES]


def build_keys(squads: Dict[int, Sequence[dict]]) -> List[_Key]:
    keys: List[_Key] = []
    first_names: Dict[str, int] = {}
    surnames: Dict[str, int] = {}
    for squad in squads.values():
        for player in squad:
            tokens = _name_tokens(player.get("name") or "")
            if len(tokens) >= 2:
                first_names[tokens[0]] = first_names.get(tokens[0], 0) + 1
            if tokens:
                surnames[tokens[-1]] = surnames.get(tokens[-1], 0) + 1
    for team_id, squad in squads.items():
        for player in squad:
            if not player.get("name") or player.get("jersey_no") is None:
                continue
            tokens = _name_tokens(player["name"])
            if not tokens:
                continue
            keys.append(_Key(tuple(tokens), player, team_id, 1.0))  # full name
            if len(tokens) == 1:
                continue
            surname = tokens[-1]
            if len(tokens) >= 3 and tokens[-2] in PARTICLES:
                keys.append(_Key(tuple(tokens[-2:]), player, team_id, 0.95))
            elif len(tokens) >= 3:
                keys.append(_Key(tuple(tokens[-2:]), player, team_id, 0.9))  # double surname
            if surname not in COMMON_WORDS and surname not in PARTICLES and len(surname) >= 3:
                keys.append(_Key((surname,), player, team_id, 0.85))
            first = tokens[0]
            if (
                first_names.get(first, 0) == 1
                and surnames.get(first, 0) == 0
                and len(first) >= FIRST_NAME_MIN_LENGTH
                and first not in COMMON_WORDS
            ):
                keys.append(_Key((first,), player, team_id, 0.7))
    return keys


_SOUNDS = (
    ("ph", "f"), ("th", "t"), ("qu", "k"), ("gue", "ge"), ("gui", "gi"), ("ck", "k"),
    ("ce", "se"), ("ci", "si"), ("z", "s"), ("v", "b"), ("y", "i"), ("w", "u"),
)


def phonetic(token: str) -> str:
    """A rough sound-alike form: speech-to-text spells names as it hears them
    ("Suasso" for Suazo, "Brugge" for Brugué, "Isac" for Isaac)."""
    text = token
    for written, sound in _SOUNDS:
        text = text.replace(written, sound)
    text = re.sub(r"(?<![cs])h", "", text)        # silent h, keep ch/sh
    text = re.sub(r"(.)\1+", r"\1", text)          # doubled letters
    return text


def _broadcast_sound(token: str) -> str:
    """Conservative secondary pronunciation key for non-rhotic commentary.

    It is used only for roster names, with contextual/full-name support below;
    never as a general word-to-player substitution dictionary.
    """
    text = phonetic(token)
    text = re.sub(r"(?:er|ar)$", "a", text)
    text = re.sub(r"r(?=[^aeiou]|$)", "", text)
    # Dark l before a consonant may be heard as a vowel in broadcast English.
    return re.sub(r"l(?=[^aeiou]|$)", "", text)


def _full_name_similarity(span: Sequence[str], key: _Key) -> float:
    """A strong given name can disambiguate an imperfect surname.

    The relaxed surname comparison is never available for a surname on its own.
    Full competing matches are kept ambiguous, rather than picked by roster order.
    """
    if len(span) < 2 or len(span) != len(key.tokens) or key.weight != 1.0:
        return 0.0
    if any(t in COMMON_WORDS for t in span):
        return 0.0
    first = difflib.SequenceMatcher(None, span[0], key.tokens[0]).ratio()
    if first < 0.85 or len(span[0]) < 3:
        return 0.0
    rest = [max(difflib.SequenceMatcher(None, a, b).ratio(),
                difflib.SequenceMatcher(None, _broadcast_sound(a), _broadcast_sound(b)).ratio())
            for a, b in zip(span[1:], key.tokens[1:])]
    if min(rest) < 0.7 or first + min(rest) < 1.7:
        return 0.0
    return min(first, min(rest))


def _similar(a: str, b: str) -> float:
    """``a`` spoken, ``b`` a name key token."""
    if a == b:
        return 1.0
    if len(b) < FUZZY_MIN_LENGTH or len(a) < FUZZY_MIN_LENGTH - 1:
        return 0.0
    ratio = max(
        difflib.SequenceMatcher(None, a, b).ratio(),
        difflib.SequenceMatcher(None, phonetic(a), phonetic(b)).ratio(),
    )
    return ratio if ratio >= FUZZY_MIN_RATIO else 0.0


def _cues(tokens: Sequence[str], markers_from: int = 0) -> List[str]:
    """Cue labels in ``tokens``. "by/for/from/on/down" describe only the name
    right after them, so they count only from index ``markers_from`` on
    ("a cross from Bellingham and Vinícius": "from" is Bellingham's)."""
    found = []
    for index, token in enumerate(tokens):
        if token in SCORING_CUES:
            found.append("scoring")
        # "picked himself up" describes recovery, not a pass to a teammate.
        reflexive_pick = token in {"picked", "picks", "picking"} and (
            index + 1 < len(tokens) and tokens[index + 1] in {"himself", "herself", "themselves"}
        )
        if token in PASSING_CUES and not reflexive_pick:
            found.append("passing")
        if token in FOUL_CUES:
            found.append("foul")
        if index >= markers_from and token in VICTIM_MARKERS:
            found.append("victim")
        if index >= markers_from and token in AGENT_MARKERS:
            found.append("agent")
        if index >= markers_from and token in FOR_MARKERS:
            found.append("for")
    return found


def find_mentions(words: Sequence[Word], squads: Dict[int, Sequence[dict]]) -> List[Mention]:
    """Every place a squad player is named, longest match first, no overlaps."""
    keys = build_keys(squads)
    if not keys or not words:
        return []
    flat = [(normalise(w.text).split() or [""])[0] for w in words]
    max_len = max(len(k.tokens) for k in keys)
    # Speech-to-text misspells inside a name, rarely its first letter: only
    # keys sharing the first letter are compared (a full match has ~15k words).
    by_letter: Dict[str, List[_Key]] = {}
    for key in keys:
        by_letter.setdefault(key.tokens[0][:1], []).append(key)
    full_support = {}
    exact_names = {}
    for at in range(len(flat)):
        for key in by_letter.get(flat[at][:1], ()):
            span = flat[at:at + len(key.tokens)]
            if key.weight == 1.0 and len(span) > 1 and tuple(span) == key.tokens:
                ident = (key.team_id, key.player['jersey_no'])
                exact_names.setdefault(ident, []).append(words[at].start)
            similarity = _full_name_similarity(span, key)
            if similarity and span[-1] != key.tokens[-1]:
                full_support.setdefault(span[-1], []).append((words[at].start, key, similarity))
    repeated_sound_support = {}
    token_counts = Counter(flat)
    keeper_teams = {}
    roster_tokens = {k.tokens[0] for k in keys if len(k.tokens) == 1}
    for key in keys:
        if len(key.tokens) == 1 and key.player.get("position") == "GK":
            keeper_teams.setdefault(key.tokens[0], set()).add(key.team_id)
    for at, spoken in enumerate(flat):
        if len(spoken) < 5 or spoken in COMMON_WORDS:
            continue
        keepers = set()
        if at + 1 < len(flat):
            following = flat[at + 1]
            for connector in ("or", "vs", "versus"):
                if following == connector and at + 2 < len(flat):
                    keepers.update(keeper_teams.get(flat[at + 2], ()))
                elif following.startswith(connector) and following not in roster_tokens:
                    # Whisper can join the connector and keeper's surname in one word.
                    # Accept only an exact roster keeper after removing the connector.
                    keepers.update(keeper_teams.get(following[len(connector):], ()))
        context = flat[max(0, at - CUE_WINDOW):at + CUE_WINDOW + 1]
        repeated = token_counts[spoken] >= 2 and any(
            t in SCORING_CUES | {"penalty", "penalties", "versus"} for t in context)
        if not repeated and not keepers:
            continue
        matches = [k for k in by_letter.get(spoken[:1], ()) if len(k.tokens) == 1
                   and k.weight == 0.85 and len(k.tokens[0]) >= 5
                   and _broadcast_sound(spoken) == _broadcast_sound(k.tokens[0])
                   and spoken[:2] == k.tokens[0][:2]
                   and abs(len(spoken) - len(k.tokens[0])) <= 2
                   and difflib.SequenceMatcher(None, spoken, k.tokens[0]).ratio() >= 0.5]
        if len({(k.team_id, k.player['jersey_no']) for k in matches}) == 1:
            key = matches[0]
            # A single imperfect surname in a taker/keeper pairing needs
            # independent confirmation from a nearby exact full name.
            anchors = exact_names.get((key.team_id, key.player['jersey_no']), [])
            if repeated or (len(keepers) == 1 and key.team_id not in keepers
                            and any(abs(words[at].start - time) <= 45 for time in anchors)):
                repeated_sound_support.setdefault(spoken, []).append((words[at].start, key))
    mentions: List[Mention] = []
    i = 0
    while i < len(flat):
        best: Dict[Tuple[int, int], Candidate] = {}
        best_len = 0
        for length in range(min(max_len, len(flat) - i), 0, -1):
            span = flat[i:i + length]
            if not all(span):
                continue
            if length == 1 and span[0] in COMMON_WORDS:
                continue
            for key in by_letter.get(span[0][:1], ()):
                if len(key.tokens) != length or abs(len(key.tokens[0]) - len(span[0])) > 2:
                    continue
                similarity = max(min(_similar(a, b) for a, b in zip(span, key.tokens)),
                                 _full_name_similarity(span, key))
                if similarity <= 0:
                    continue
                score = similarity * key.weight
                ident = (key.team_id, int(key.player["jersey_no"]))
                if ident not in best or best[ident].score < score:
                    best[ident] = Candidate(
                        key.team_id, int(key.player["jersey_no"]), key.player["name"],
                        key.player.get("position"), round(score, 3),
                    )
            if best:
                best_len = length
                break
        if not best and flat[i] not in COMMON_WORDS:
            # Recover the same surname spelling only after a nearby full-name
            # utterance supplied its missing context; isolated sound-alikes stay unknown.
            supported = [(key, score) for at, key, score in full_support.get(flat[i], [])
                         if abs(at - words[i].start) <= 45]
            identities = {(k.team_id, int(k.player['jersey_no'])) for k, _ in supported}
            if len(identities) == 1:
                key, score = max(supported, key=lambda item: item[1])
                ident = (key.team_id, int(key.player['jersey_no']))
                best[ident] = Candidate(*ident, key.player['name'], key.player.get('position'), min(score, 0.8))
                best_len = 1
            elif not supported:
                phonetic_keys = [k for at, k in repeated_sound_support.get(flat[i], [])
                                 if abs(at - words[i].start) <= 45]
                if phonetic_keys:
                    key = phonetic_keys[0]
                    ident = (key.team_id, int(key.player['jersey_no']))
                    best[ident] = Candidate(*ident, key.player['name'], key.player.get('position'), 0.7)
                    best_len = 1
        if (not best and i + 1 < len(flat) and flat[i] and flat[i + 1]
                and not all(t in COMMON_WORDS for t in flat[i:i + 2])):
            # A name split in two by the transcript ("for Fana" for Fofana):
            # two adjacent words joined, against one-word keys, held to a
            # stricter similarity because two ordinary words can join into
            # something name-like.
            joined = flat[i] + flat[i + 1]
            for key in by_letter.get(joined[:1], ()):
                if len(key.tokens) != 1 or len(key.tokens[0]) < FUZZY_MIN_LENGTH + 1:
                    continue
                similarity = _similar(joined, key.tokens[0])
                if similarity < JOINED_MIN_RATIO:
                    continue
                ident = (key.team_id, int(key.player["jersey_no"]))
                score = round(similarity * key.weight, 3)
                if ident not in best or best[ident].score < score:
                    best[ident] = Candidate(
                        key.team_id, int(key.player["jersey_no"]), key.player["name"],
                        key.player.get("position"), score,
                    )
            if best:
                best_len = 2
        if not best:
            i += 1
            continue
        candidates = sorted(best.values(), key=lambda c: -c.score)
        if len(candidates) > 1:
            # One spoken name, several players: share the confidence.
            candidates = [
                Candidate(c.team_id, c.jersey_no, c.name, c.position, round(c.score / len(candidates), 3), c.score)
                for c in candidates
            ]
        end = i + best_len
        after = flat[end:end + CUE_WINDOW]
        after_cues = _cues(after, markers_from=CUE_WINDOW)
        # A nearby noun ("there's a challenge") does not say this player
        # committed it. Require an active predicate for a name-first fouler.
        predicate = after[1:] if after and after[0] in {"has", "had", "then"} else after
        active = {"fouls", "fouled", "brings", "brought", "bringing", "trips", "tripped", "tripping",
                  "clips", "clipped", "clipping", "fouling", "hacks", "upends", "catches"}
        active_predicate = bool(predicate and predicate[0] in active)
        if predicate and predicate[0] in {"brings", "brought", "bringing"}:
            active_predicate = "down" in predicate[1:]
        if predicate and predicate[0] == "fouled" and "by" in predicate[1:]:
            active_predicate = False
        # A referee penalising the named player for a challenge identifies
        # the offender. Other offences (for example, time wasting) do not.
        discipline = flat[end:end + 7]
        if (len(discipline) >= 4 and discipline[0] in {"is", "was"}
                and discipline[1] in {"penalised", "penalized"}
                and discipline[2] == "for"):
            offence = discipline[3:]
            if offence[:1] in (["a"], ["the"], ["his"], ["her"]):
                offence = offence[1:]
            if offence[:1] in (["challenge"], ["foul"], ["tackle"], ["trip"]):
                after_cues.append("foul_agent")
        if predicate and (active_predicate or (
            predicate[0] in {"makes", "made"} and any(t in {"challenge", "tackle", "contact"} for t in predicate[1:])
            and not any(t in {"ball", "clean", "fair"} for t in flat[end:end + 8])
        )):
            after_cues.append("foul_agent")
        # "Away from X. Oh, has he brought him down?" names the defender;
        # require that preceding relation rather than resolving arbitrary pronouns.
        if flat[max(0, i - 2):i] == ["away", "from"]:
            following = flat[end:end + 16]
            if following[:1] == ["oh"]:
                following = following[1:]
            if (following[:5] == ["has", "he", "brought", "him", "down"]
                    and "he has" in " ".join(following[5:])
                    and not set(following) & {"not", "no", "never", "hasnt"}):
                after_cues.append("foul_agent")
        mentions.append(Mention(
            start=words[i].start,
            end=words[end - 1].end,
            text=" ".join(w.text for w in words[i:end]),
            candidates=candidates,
            word_index=i,
            cues_before=_cues(flat[max(0, i - CUE_WINDOW):i], markers_from=min(i, CUE_WINDOW) - 1),
            cues_after=after_cues,
        ))
        i = end
    # Once a full name establishes a transcript spelling, nearby repetitions
    # of that same spelling inherit that evidence (e.g. an imperfect surname).
    # Do not override exact roster names or conflicting full-name anchors.
    anchors = {}
    for mention in mentions:
        if len(mention.candidates) == 1 and len(normalise(mention.text).split()) >= 2:
            candidate = mention.candidates[0]
            spoken = normalise(mention.text).split()[-1]
            if len(_name_tokens(candidate.name)) >= 2 and candidate.score >= 0.7:
                anchors.setdefault(spoken, []).append((mention.start, candidate))
    for mention in mentions:
        spoken = normalise(mention.text)
        if " " in spoken:
            continue
        nearby = [(time, c) for time, c in anchors.get(spoken, []) if abs(time - mention.start) <= 45]
        identities = {(c.team_id, c.jersey_no) for _, c in nearby}
        if len(identities) != 1:
            continue
        if any(spoken in _name_tokens(c.name) for c in mention.candidates):
            continue
        candidate = nearby[0][1]
        mention.candidates = [replace(candidate, score=min(candidate.score, 0.8))]
    return mentions


RULED_OUT_PHRASES = (
    "ruled out", "disallowed", "flag up", "flag is up", "offside", "no goal", "chalked off",
    "overturned", "wont stand", "won t stand", "will not stand", "not given",
)


# Said after a flag or a check: the goal counts after all. Levante-Sevilla
# (2026-10-16): "the offside flag is up ... And the goal he's given".
STANDS_PHRASES = (  # compared after normalise(), which drops "'s" ("he's" -> "he")
    "goal is given", "goal he given", "goal given", "has been given", "it given", "it stands",
    "goal stands", "allowed to stand", "will stand", "it counts", "onside",
)


def ruled_out(words: Sequence[Word], start: float, end: float) -> Optional[str]:
    """The phrase, when the commentary says a goal does not count (and does
    not say afterwards that it stands)."""
    text = " " + " ".join(normalise(w.text) for w in words if start <= w.start <= end) + " "
    hits = [(text.find(f" {p} "), p) for p in RULED_OUT_PHRASES if f" {p} " in text]
    if not hits:
        return None
    position, phrase = min(hits)
    later = text[position:]
    if any(f" {s} " in later for s in STANDS_PHRASES):
        return None
    return phrase
