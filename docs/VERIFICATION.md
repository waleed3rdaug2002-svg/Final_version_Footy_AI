# JavaScript frontend verification · 22 December 2026

The Expo entry is `mobile/index.js`. The 17 JSX modules and five converted
JavaScript modules matched the original executable syntax after normalizing
type removal, individual variable declarations, explicit undefined defaults
and placement of shared styles. The two declaration files are retired.
TypeScript remains a development tool for `npm run typecheck` on JavaScript
through `jsconfig.json`. No TypeScript syntax is needed in application files.

- All 31 mobile tests passed before and after conversion. JavaScript checking
  and focused ESLint checks passed. With mocked controls and network calls,
  40 render comparisons and 15 API request comparisons matched, along with
  API error handling.
- Expo exported web and iOS bundles. The standalone Android ARM64 APK in
  `artifacts/Footy-AI.apk` passed signature verification with the prior
  certificate. The server address remains `http://127.0.0.1:18000` for USB.
- The x86_64 emulator could not load the ARM64 native library, so an x86_64
  APK with identical JavaScript was built for a read-only emulator session.
  Verified Home, Upload, History, match #68, both Performance tabs and
  an accent-insensitive player lookup using the running API. No physical
  device was attached. No new video analysis or native iOS run was performed.

---

# Performance verification · 22 December 2026

Compared the React Native Performance screen, data processing, API and
12 flag defaults with reference commit 882c7a1. The Desktop build passed
TypeScript, 31 mobile tests and 10 focused backend tests with 64 subtests.
The view logic tests exercised all 4,096 combinations of the 12 switches.
Cross-team event totals and optional assist attribution used isolated test
records because the live history lacked a player with qualifying events
for multiple teams. No test records were added to the application database.

The live history returned 70 distinct matches, including 11 combined
uploads. On the Galaxy A51, both Home and Match History opened Performance.
A mixed-case search selected Chelsea (42 matches, 39 goals, 2 fouls).
Searching for ruben selected Rúben Dias (Manchester City, 13 matches,
0 goals, 13 fouls, shirt #3). Selecting Portugal showed “No record found”.
Switching back restored the results. Checked Clear, the dropdown, chart
expansion and links to single match #68 and combined match #57.
Back returned to the selected performance view.

---

# Desktop integration verification · 22 December 2026

The React Native port uses branch updated-footballmatch-summary-2.0 at
882c7a1da96aa8133d9d3cd48061cb4d6b0ce9c2. It retains the one-record batch
format, the existing 25 switch settings and local detectors. The source server
setup and roster seeder were not run.

- The schema check confirmed all 12 tables, their columns and foreign keys
  in Final_version_Footy_Ai_DB. Before and after counts and SQL checksums
  matched for 70 matches, 140 plays, 125 events, 145 occurrences, 118 teams,
  3,174 players and 3 users. Only the three new feature tables were created.
- The Desktop FastAPI app served the full history, teams, rosters, lineup,
  settings and match 68. The goal, foul and combined videos returned HTTP 206
  for byte-range requests. Gemma 3 4B generated a local recap for the saved
  events. Database tests for team and all-team updates were rolled back.
- TypeScript and 25 mobile tests passed. Gradle built the standalone ARM64 APK.
  Android SDK verified the v2 signature for com.footyai.finalapp. No phone
  installation or on-device playback test was performed.
- The native favorites and switch tests passed, including both values of each
  new switch. Queue, persistence, team confirmation and written summary tests
  passed. The legacy FFprobe test lacked its specific reference file and tool.
  Two generated-media tests verified H.264 and AAC output with separate reels
  both enabled and disabled using the installed FFmpeg and PyAV.
- The Desktop detector regression run passed 200 tests and failed one.
  tests/test_scoreboard.py line 217 expects video_supported. Desktop
  scoreboard/attribution.py omits that field while main.py line 1506 filters
  on it. This predates the integration. A fix could change which goals are
  accepted. The detector files were left unchanged. A complete new video
  analysis was not part of these checks.

---

# Local verification

## Written match summary (5 December 2026)

The release React Native web screen opened saved match 28 and called the live
FastAPI endpoint on port 8000. Gemma 3 4B generated a paragraph identifying
Manchester City's Rúben Dias on the foul at 4.0 seconds and Chelsea's Cole
Palmer on the goal at 36.2 seconds (stored time 36.24). The paragraph replaced
the button while the score and event counts remained visible.
[Saved-match test screenshot](screenshots/written-match-28.png)

Saved match 29 returned the empty-footage message. With Ollama offline, match
28 displayed the service error and retry button. The Android release APK built
successfully. The interactive tests ran in a browser at phone width.

## Speech/event recovery checks (27 November 2026)

182 targeted tests passed across commentary, scorer fusion, event recovery,
rosters, match-event fusion, feature flags, spotting, goal merging and pipeline
helpers. New cases cover completed-score speech versus negative/historical/
hypothetical calls, missing visual corroboration, duplicate events, active
foul grammar, ambiguous names, and keeper mentions. No trained weights or
existing model thresholds were changed.
The real Brentford API run exposed a one-frame caption misread competing with
"Palmer scores"; caption candidates now require two agreeing frames. Negative
checks also cover contracted negation, goal kicks, questioning a penalty award,
and reusing one penalty to support two replayed challenges.

The earlier 70-second City download had only about 48 seconds of decodable
audio and is unsuitable for confirming complete commentary coverage. Removing
VAD recovered the Brentford scoring speech with the same cached small model.
These diagnostic observations alone are not end-to-end success: fresh API
upload results are recorded below. The phone displayed both event cards for match 26.

| Saved match | File duration | Detected foul | Detected goal |
| --- | --- | --- | --- |
| 26, Brentford / Chelsea | 67 s | Caoimhín Kelleher, 8.00 s | Cole Palmer, 49.00 s |
| 27, Chelsea / Manchester United | 66 s | Diogo Dalot, 6.00 s | Cole Palmer, 41.28 s |
| 28, Chelsea / Manchester City | 40 s | Rúben Dias, 4.00 s | Cole Palmer, 36.24 s |
| 31, Brentford / Chelsea | 40 s | Caoimhín Kelleher, 2.00 s | Cole Palmer, 30.00 s |
| 32, Manchester United / Chelsea | 40 s | Diogo Dalot, 3.52 s | Cole Palmer, 23.52 s |

The three 40-second files are in `Desktop\Footy_AI_Verified_Clips`. Their
`VERIFIED_RESULTS.json` records file hashes, source URLs, kit order, match
IDs and media checks. The two event highlights and combined reel for each
were decoded successfully. These are selected English broadcast clips.
Matches 29 and 30 were unsuccessful intermediate tests.

Each listed match had exactly two saved events. The original, both clips and the reel
served byte ranges. Match 28 uses Manchester City's English broadcast, whose
commentary explicitly names Dias when describing the challenge. The rules
recognize “is penalised for a challenge” and “scores a penalty” in the context
of visual detections. These checks used the default mobile roster and no match date.

## Automatic fouler follow-up (24 November 2026)

The full 75-second Hull rerun now identifies Alfie Jones (Hull City, #5) as
the fouler at 24 seconds and retains Amad Diallo's goal at 66 seconds. The
name comes from actual replay commentary at 39.88 seconds ("Jones made that
contact"), using the general 20-second role window and active-contact rule.
80 targeted regression tests pass, including a negative case for contact
with the ball. No player name or event result is hardcoded in detection code.

The Everton 32-second clip remains unresolved for automatic fouler identity.
The contact trace contains several nearby defenders and loses/merges the
players at the earlier challenge. A 1280-pixel inference check with the
existing detector and a separate official YOLO11s person-detector experiment
did not reliably separate the collision. The alternate model remains a
diagnostic asset in `.cache/video-test`, not a production dependency.
The official extended footage was also transcribed; its commentary does not
name the offending defender. No manual review screen or manually assigned
fouler was added, following the user's automatic-only preference.

The delivery results have been refreshed for the Hull correction. The dated
23 November observations below describe the earlier runs.

## Three selected goal/foul clips (23 November 2026)

The full local pipeline with OCR, commentary, action spotting, ball/player
tracking, identity fusion and highlight export returned one goal and one foul
for each of these final cuts:

| File | Match date | Goal scorer | Goal / foul seconds |
| --- | --- | --- | --- |
| 01_Palmer_United_Foul_60s.mp4 | 2024-04-04 | Cole Palmer, Chelsea | 39 / 7 |
| 02_Palmer_Everton_Foul_32s.mp4 | 2024-04-15 | Cole Palmer, Chelsea | 19 / 9 |
| 03_Amad_Jones_Foul_75s.mp4 | 2023-04-07 | Amad Diallo, Sunderland | 66 / 24 |

Antony was identified as the United fouler. Fouler names remain unknown for
the Everton and Hull clips; do not describe those identities as verified.
All three retain original English commentary. Longer cuts retain the live
challenge and scoring context. This selected set is not an unbiased measure
of general accuracy. Earlier candidate cuts failed and were rejected.

The delivery folder is `C:\Users\W10\Desktop\Footy_AI_Three_Test_Videos`.
`VERIFIED_RESULTS.json` records sources, edit ranges, video SHA-256 hashes and
observed results; companion result JSON files retain full pipeline output.
The scorer actors used by persistence were checked for correct names, teams
and confirmation state. These runs exercised the Python pipeline directly;
they were not three new phone uploads or three database persistence runs.

78 targeted commentary, scorer and pipeline regression tests passed. Fixes
cover ambiguous passing/foul phrases, cross-team scorer cues, consistent team
assignment, and preserving confirmed names in scorer actors. One existing
tracking fixture was corrected to establish a confirmed track before testing
weak-detection continuation. Production tracker thresholds were unchanged.
The tested backend changes and historical lineups were copied to the Desktop
project, and its backend was restarted and health-checked.

## Screen changes verified on 19 November 2026

- TypeScript checking and all nine existing frontend domain tests passed.
- Eight targeted backend tests passed, including original-file preservation
  through upload cleanup, managed-path restrictions, HTTP 206 range playback,
  missing-original HTTP 404 responses, typed names for an unseeded team, and
  existing match persistence behavior.
- The standalone ARM64 Android release built and installed on the Galaxy A51.
- New uploads retain originals for playback above highlights. Previously deleted
  source videos remain unavailable. End-to-end inference with a fresh video was
  not repeated for this UI change.
- A running backend must be restarted to load the new original-video endpoint.
  Expired job sessions return to upload rather than trapping the user behind
  the disabled another-analysis control.

The following section records the earlier copy verification.

Verified on 14 November 2026 on Windows with Python 3.12, SQL Server Express and
ODBC Driver 17. The final backend and web preview run directly from
`C:\Users\W10\Desktop\Final_version_Footy_AI`.

- Source audit: all 252 tracked files retained; 246 byte-identical. The six
  modified source files and added React Native components are explained in
  `COPY_REPORT.md`; hashes are recorded in `SOURCE_MANIFEST.json`.
- Python suite after dependency fixes: 342 tests run, 341 passed and one existing
  test skipped. The commentary/database-isolation subset also passed (21 tests).
- React Native: nine domain tests and TypeScript also passed from the Desktop
  destination; Expo dependency
  validation passed; Android, iOS and web bundle export passed.
- Database: `Final_version_Footy_Ai_DB` created independently with the original
  nine tables, columns, keys and relationships. Initial rosters: 116 teams,
  151 aliases and 3,171 players. Only the new database was accessed.
- Browser testing of the React Native web target: server connection, demo login,
  file picker/upload, processing progress, kit evidence and team search, restored
  job state, completed analysis, persisted summary and video playback verified.
  The highlight loaded without a media error and playback advanced to 4.87s.
- Bundled Portugal/Egypt clip: final Desktop pipeline run completed at 100%,
  persisted match ID 2, and returned Portugal 1–0 Egypt,
  scorer #7 Cristiano Ronaldo and one highlight. Summary retrieval succeeded and
  the clip endpoint accepted HTTP range requests with status 206. See
  `SAMPLE_RESULT.json` for the machine-readable result.
- Dependency fixes: Supervision 0.27 retains the original ByteTrack API;
  PyAV 16.1 retains faster-whisper's required decoder argument. The first sample
  exposed the PyAV 19 error; after fixing it, audio decoding produced 421,303
  samples successfully. The subsequent Desktop pipeline run transcribed 40
  English words, confirming actual speech inference. The original public speech
  weights are locally cached and their SHA-256 has been verified.

## Limits of verification

Android/iOS bundles were generated, but no physical-device run, native APK/IPA
compilation, cloud build or store release was performed. Browser checks use the
same React Native components through Expo's web target.

Optional custom model weights and personal player-reference photos were absent
from the source repository. Their code is retained, but their accuracy/features
cannot be exercised without those assets; see `COPY_REPORT.md`. The original
roster lacks Egypt's squad; the sample test uses the existing typed-name API to
confirm Egypt rather than choosing an unrelated roster team. This sample verifies
integration, not the general accuracy of football-event recognition.

## Batch verification (25 November 2026)

- TypeScript and nine frontend domain tests passed. No lint script is configured.
- Four new batch ordering/persistence tests passed.
- Existing match persistence (8 tests) and team-confirmation/original-media
  tests (11 tests) passed in separate processes; their temporary database
  module replacements conflict when combined into one test invocation.
- Real FFmpeg smoke test joined differing-size silent/audio clips in clock
  order and verified one combined-match persistence call.
- Full football inference and physical-phone batch workflow have not yet been
  exercised for this change. Clock sampling covers the first eight seconds
  and upper picture band; unreadable clocks use the documented fallback.
