# React Native update · December 2026

The entry file `mobile/index.js` loads `mobile/App.jsx`. Screens and UI components use `.jsx`, while API calls and other logic use `.js`. Open `features.yaml` in the top project folder.
Change one `enabled` value to `yes` or `no`, save and reopen the screen. Switches that
affect analysis apply to future jobs. The existing detector settings remain in force.

| What you want to change | Where to look |
|---|---|
| Guest mode or sign-in | `authentication`, `mobile/src/AuthSettings.jsx` |
| Quick Actions, history and favorites | `mobile/src/Matches.jsx`, `backend/routers/favorites.py` |
| Team and player records, name search and charts | `mobile/src/Performance.jsx`, `mobile/src/services/performance.js` |
| Player photo picker and shirt numbers | `player_reference_images`, `mobile/src/RosterScreen.jsx` |
| Video selection and upload progress | `mobile/src/UploadScreen.jsx`, `Transfer.jsx`, `api.js` |
| Multi-clip queue and team photos | `batch_uploads`, `refresh_player_samples`, `BatchScreen.jsx`, `TeamPicker.jsx` |
| Master reel and individual videos | `mobile/src/Highlights.jsx`, `highlights/export.py` |
| Team filters, passes and goal build-up | `mobile/src/SummaryScreen.jsx`, `mobile/src/services/eventVisibility.js` |
| Save or regenerate a recap | `save_written_summary`, `mobile/src/WrittenMatchSummary.jsx`, `backend/written_summary.py` |

Open **Home → AI Analysis** to see shared history. Tap a star to save a favorite.
Removing a star keeps the saved match. **Delete match** removes the selected results
and saved summaries for everyone after confirmation. It keeps the source video, clips
and roster. Set `delete_match` to `no` to hide and disable this action.

## Performance

Open **Performance** from Home or Match History. Start typing or pick a name.
One remaining result opens automatically. **Clear** resets the selection.
The main player dropdown only lists players credited in saved events.
**Filter by team** can also show a team with no events for that player.
The table opens the saved summary when you tap a match. Back keeps the filter.

- `team_performance` and `player_performance` control the tabs and entry buttons.
- `performance_search` controls search and the main dropdown. With search off,
  select a table row. Use **Show all** if the table starts hidden.
- `performance_include_assisters` includes existing assist records when enabled.
  It leaves the settings for future video analysis unchanged.
- `show_teams_initially` and `show_players_initially` show the comparison tables.
  `show_team_chart_initially` and `show_player_chart_initially` control comparison
  charts above visible lists. The main `team_performance_chart` and
  `player_performance_chart` switches control all charts on their respective tabs.
- `player_team_filter` enables the second dropdown. With it on,
  `player_full_name_match` combines normalized names across rosters. With name
  matching off, a checkbox offers to combine eligible separate player IDs.

The older notes below describe the inherited source. Use `mobile/` for phone changes.

---

# Footy AI — How to Change Things (plain-language guide)

Foul highlights show the shirt number and name recorded for the player who
committed the foul. The mobile label is formatted in `mobile/src/domain.js`.

On the multi-clip screen, read each clip’s results on its card. Once the
batch is complete, tap **Open match summary** for the combined match.

The two verified Chelsea–Manchester City clips from 12 November 2023 use
the team sheets in `data/match_rosters/2023-11-12/` when you upload the
original files again. Renaming a file is fine. Trimming or recompressing
it changes its fingerprint and requires a new verified entry. If the two teams
entered for a recognized clip differ from its fixture, the app asks you to
correct the teams before analysis starts.

## Speech and missed-event fixes (27 November 2026)

`features.yaml` now has two backend switches. `commentary_vad_filter: no`
keeps crowd-mixed audio available to the existing Whisper model; its own
no-speech checks still apply. `commentary_event_recovery: yes` allows explicit
completed-goal or affirmed-contact commentary to corroborate visual action
evidence. A penalty award alone does not create a goal or identify a fouler.
The rules are in `spotting/fusion.py` and `spotting/match_events.py`.

Name matching in `commentary/mentions.py` handles active phrases such as
"bringing down" and context-supported speech misspellings. Repeated phonetic
matches require a unique roster surname and scoring/penalty context; isolated
or ambiguous sound-alikes stay unknown. `commentary/assign.py` prevents a
nearby goalkeeper mention from becoming the scorer through commentary alone.
These changes require a backend restart, not an APK rebuild. Existing saved
analyses must be uploaded again to obtain new results.
Scorer-caption OCR in `scorer_identifier/goal_scorer.py` requires matching
reads on two frames before it can override speech; a transient OCR name
is not treated as an established scorer caption.

For a known spelling mistake, add the spelling to the club roster's aliases and
seed that club. For example, typing “Brendford” loads Brentford's squad even if
an earlier upload saved a team with no named players under that spelling.

When a challenge and a later penalty kick are linked, the scorer lookup
excludes the identified offender from that kick. If the broadcast introduces
the taker opposite the goalkeeper and later gives the taker's full name, the
two mentions can resolve a single misspelled surname.
This pairing also works when the transcript joins “or” to the goalkeeper's surname.

The completed-analysis "Goals & players" heading, empty message, and player
cards are commented out in `mobile/src/UploadScreen.jsx` at the user's request.
Restore the marked JSX block to show that section again.

The match-date field and its help text are commented out in
`mobile/src/UploadScreen.jsx` at the user's request (24 November 2026).
Restore that JSX block to show them again. New mobile analyses default to
the current roster without a date; historical lineup selection remains in the API.

## Commentary corrections (23 November 2026)

`commentary/mentions.py` identifies speech cues and `commentary/assign.py`
assigns event roles. Recovery phrases such as "picked himself up" and
"looking for his seventeenth goal" must not count as passes. A nearby mention
of a challenge alone does not identify its perpetrator; an active foul verb
or an explicit "foul by" phrase is required. An opposing player's name can
change the scoring team only with a scoring cue. Regression cases live in
`tests/test_commentary.py`.

Historical lineups are date-scoped under `data/match_rosters/`; enter the real
match date when testing old footage. New Chelsea/United (2024-04-04) and
Chelsea/Everton (2024-04-15) matchday lists include substitutes and source links.
These are rosters, not predetermined event results.

Scorer/team consistency is enforced in `main._improve_goal_scorers`; both the
event and its scorer must use the resolved team. Its regression is in
`tests/test_pipeline_optimization.py`.

Foul commentary allows 20 seconds after an accepted incident for a replay
explanation. An active phrase such as "made that contact" can identify the
offender; "made contact with the ball" must not. These are general language
rules in `commentary/mentions.py` and `commentary/assign.py`, not match-specific
player mappings.

Current independent copy: frontend source is in `mobile/`, the database is
`Final_version_Footy_Ai_DB`, and the active project is
`C:\Users\W10\Desktop\Final_version_Footy_AI`. Use the direct backend and USB
commands in [SETUP.md](../SETUP.md); the launch scripts have been removed.
The standalone APK includes the frontend and needs no Metro server.
The original Flutter paths and database names below are historical references.

For single and multi-clip uploads, tap **Choose team** under each kit photo.
Search by name, code or alias and select the team. **Refresh player** cycles
through the photos for that kit and keeps the selection.
Download/share controls in `VideoCard.jsx` and another-analysis
buttons in `UploadScreen.jsx` are also commented out. Home > Upload Match still
starts a new upload after a completed or failed analysis when you leave and
reopen that screen. Original video playback appears above event highlights in
both the completed analysis and saved match screens.
To restore the Goal and Foul buttons in Highlights, comment out the category
filter in `mobile/src/Matches.jsx`. All includes both kinds of clips.

The player Reference images button in `mobile/src/Matches.jsx` is also commented
out; its existing screen and backend remain available in the source.

This guide is for anyone, including people who don't write code. It tells you
**which file to open** for each kind of change, and whether the change is
something you can do yourself or something a developer must do.

For the full technical detail behind each change, see
[TECHNICAL_GUIDE.md](TECHNICAL_GUIDE.md).

---

## 1. The three parts of Footy AI

Think of Footy AI as three boxes:

| Part | What it is | Where it lives |
|---|---|---|
| **The phone app** | What you install on Android (the APK). Shows matches, goals, highlights. | Folder `D:\Projects\footyai\Footy_AI\footy_ai_app` |
| **The server** | The program on the PC that watches the video, finds goals and names players. The phone talks to it over Wi-Fi. | Folder `D:\Projects\football_summary` |
| **The database** | Where teams, players and analysed matches are stored. | SQL Server on the PC, database name `FootballDB` |

**Most important rule:**
- Changes to the **server** or the **database** take effect without touching the phone.
- Changes to the **phone app's code** need a **new APK** to be built and installed.

---

## 2. Turning features on and off (no developer needed)

All the feature switches are in **one file**:

> `D:\Projects\football_summary\features.yaml`

### How to change a switch

1. Open `features.yaml` in Notepad (right-click → Open with → Notepad).
2. Find the feature, for example:
   ```
   detect_passes:
     enabled: no
   ```
3. Change `no` to `yes` (or `yes` to `no`). Keep the spaces exactly as they are.
4. Save the file.
5. Analyse a **new** video in the app. That's it — no restart, no new APK.

### What happens when you switch something

- **yes** → the server does the analysis for it **and** the app shows it.
- **no** → the server skips it **and** the app hides it.
- The app checks the switches every time you open a match, so hiding or showing
  also applies to old matches. But a match analysed while a feature was `no`
  never collected that information, so switching it on later won't fill it in.

### The switches

"Rebuild needed" means a developer must build a new APK before you see the
change. Every switch below says **No**: the current app (built 7 Nov 2026 or
later) follows them by itself.

| Switch in `features.yaml` | What it does | On by default? | Rebuild needed? |
|---|---|---|---|
| `detect_goals` | Finds goals | Yes | No |
| `goal_scorer_name` | Names who scored | Yes | No |
| `assister_name` | Enables assist attribution and displays saved assisters | No | No |
| `score_jump_goals` | Counts a goal the score graphic shows only as a jump of one for each team. Its time and scorer are a guess | No | No |
| `detect_shots` | Lists shots on target, with a clip | No | No |
| `detect_saves` | Lists goalkeeper saves (no clip) | No | No |
| `detect_fouls` | Finds fouls, with a clip | Yes | No |
| `foul_double_check` | Reports a foul only when two kinds of evidence agree (contact, the action-spotting model, a free kick or card right after, the commentator). Fewer false fouls | Yes | No |
| `fouler_name` | Names who committed the foul and who was fouled | Yes | No |
| `detect_cards` | Finds yellow and red cards | No | No |
| `card_double_check` | Reports a card only when two kinds of evidence agree, or the model is very sure | Yes | No |
| `detect_penalties` | Finds penalty kicks | No | No |
| `detect_crosses` | Finds crosses into the box | No | No |
| `detect_passes` | Lists every pass (no clips) | No | No |
| `passer_name` | Names who passed and who received ("#8 Modric → #10 Mbappe"). Only works if `detect_passes` is also yes | No | No |
| `detect_corners` | Lists corners (from the action-spotting model, no player) | No | No |
| `detect_offsides` | Lists offsides (from the action-spotting model, no player) | No | No |
| `detect_free_kicks` | Lists free kicks (from the action-spotting model, no player) | No | No |
| `detect_substitutions` | Lists substitutions (from the action-spotting model, no player) | No | No |
| `highlight_clips` | Cuts video clips and a highlight reel | Yes | No |
| `commentary_names` | Listens to English commentary to name players. Off = faster | Yes | No |
| `read_scoreboard` | Reads the score graphic on TV footage | Yes | No |
| `action_spotting` | A trained model that helps find goals and shots | Yes | No |

Each block in `features.yaml` also has an `accuracy:` line saying how well that
feature has been tested. Many say "Unmeasured" — treat those results with care.
The full table with numbers and percentages is in [ACCURACY.md](ACCURACY.md).

### Where things appear in the app

| Event type | Match Events list (match summary) | Highlights page |
|---|---|---|
| Goals, fouls, cards, penalties, crosses, shots | Yes, when switched on | Yes, when switched on (they have clips) |
| Passes, saves, corners, offsides, free kicks, substitutions | Yes, when switched on | No — they have no video clips |

### If you make a typo

If a line in `features.yaml` is broken, the server ignores that feature's
setting, uses its default, and writes a warning in the server window. You can
also see the switches the server is using by opening this address in a browser
on the PC: `http://localhost:8000/api/features`.

---

## 3. "I want to…" — which file to change

**Who** column: **You** = anyone can do it by following the steps. **Dev** =
needs a developer. **APK** = the phone app must be rebuilt afterwards.

### Features and analysis

| I want to… | File or place | Who |
|---|---|---|
| Turn a feature on or off | `football_summary\features.yaml` | You |
| Make highlight clips longer or shorter | `football_summary\highlights\segments.py` (the numbers `LEAD_…` and `TAIL_…` seconds) | Dev |
| Choose which events get a video clip | `football_summary\highlights\segments.py` (`CLIP_EVENT_TYPES`) | Dev |
| Make goal or foul detection stricter or looser | `football_summary\track_events\detector.py` and `track_events\fouls.py` | Dev |
| Change how many player pictures you can flip through when naming teams | `football_summary\backend\routers\processing.py` (`TEAM_SAMPLE_IMAGES_PER_TEAM`, now 6) | Dev |
| Change how hard the server tries to read shirt numbers | `football_summary\pipeline_config.py` (`jersey_ocr_calls`) | Dev |

### Teams and players

| I want to… | File or place | Who |
|---|---|---|
| Add a missing team (e.g. Egypt) or fix a squad | Copy `football_summary\data\rosters\_template.json`, fill in the team and players, save it in the same folder, then run the "load squads" command in section 4 | You (careful) or Dev |
| Load a whole spreadsheet of squads | Run the "import spreadsheet" command in section 4 | You (careful) or Dev |
| Fix a misspelt team name | The database (table `teams`) — ask a developer | Dev |
| Let a nickname find a team (e.g. "Barca") | Add it to `"aliases"` in that team's file in `data\rosters\`, then run "load squads" | You (careful) |

A team only appears in the app's team list when it has at least one player with
a name in the database.

### The phone app

| I want to… | File | Who |
|---|---|---|
| Point the app at a different PC / new Wi-Fi address | In the app: login screen → **Server settings** → type the PC's address → **Save API address** | You (no rebuild) |
| Change the default server address built into the app | Build command in section 4 (`API_BASE_URL=…`) | Dev + APK |
| Change wording on the team-naming screen | `footy_ai_app\lib\screens\ai_processing_screen.dart` | Dev + APK |
| Change the match summary screen | `footy_ai_app\lib\screens\ai_match_summary.dart` | Dev + APK |
| Change the highlights page or its filter buttons | `footy_ai_app\lib\screens\match_highlights_list.dart` | Dev + APK |
| Change the "Another player" picture button | `footy_ai_app\lib\widgets\kit_sample_viewer.dart` | Dev + APK |
| Change the team search box | `footy_ai_app\lib\widgets\team_picker_sheet.dart` | Dev + APK |
| Change the app's main colours | `footy_ai_app\lib\theme.dart` | Dev + APK |
| Change the app's name on the phone | `footy_ai_app\android\app\src\main\AndroidManifest.xml` (`android:label`) | Dev + APK |

### Server and data

| I want to… | File or place | Who |
|---|---|---|
| Add a new piece of information the app can ask the server for | `football_summary\backend\routers\` (one file per area) | Dev (+ APK to show it) |
| Store a new kind of information in the database | `football_summary\backend\models.py` and `backend\schema.py` | Dev |
| Find analysed matches | Database `FootballDB`, tables `matches`, `events`, `occurrences` | Dev |
| Find video clips on the PC | `football_summary\backend\static\clips\` (one folder per analysis) | You |

---

## 4. Everyday commands

Open **PowerShell**, then copy and paste one line at a time.

**Start the server** (keep this window open while you use the app):
```powershell
cd D:\Projects\football_summary; .\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 0.0.0.0 --port 8000
```

**Check the server is running** (in a browser on the PC): open `http://localhost:8000/health` — it should say `healthy`.

**Find the PC's Wi-Fi address** (to type into the app's Server settings):
```powershell
ipconfig
```
Look for "IPv4 Address" under "Wireless LAN adapter Wi-Fi", for example `192.168.1.20`.

**Load squads from the `data\rosters` files into the database:**
```powershell
cd D:\Projects\football_summary; .\.venv\Scripts\python.exe -m scripts.seed_roster
```
Add `--dry-run` at the end first to see what would change without changing anything.

**Import a squads spreadsheet:**
```powershell
cd D:\Projects\football_summary; .\.venv\Scripts\python.exe -m scripts.import_squads "C:\path\to\squads.xlsx" --dry-run
```
Remove `--dry-run` to really import.

**Build a new APK** (developer; takes about 5 minutes):
```powershell
cd D:\Projects\footyai\Footy_AI\footy_ai_app; flutter build apk --release --dart-define=API_BASE_URL=http://192.168.1.20:8000
```
Replace the address with the PC's address. The APK appears at
`footy_ai_app\build\app\outputs\flutter-apk\app-release.apk`. Copy it to the
phone and open it to install.

---

## 5. When do I need a new APK?

| Change | New APK? |
|---|---|
| Any switch in `features.yaml` | **No** |
| Adding teams or players | **No** |
| Changing analysis rules on the server | **No** |
| Changing the PC's address (use Server settings in the app) | **No** |
| Changing anything in the `footy_ai_app` folder | **Yes** |
| A switch whose `app_rebuild_needed` says `yes` | **Yes** |

---

## 6. Quick fixes

| Problem | Try this |
|---|---|
| App says it can't reach the server | Is the server window open? Are phone and PC on the same Wi-Fi? Is the address in Server settings right (see `ipconfig`)? |
| The team list in the app is empty | The server can't reach the database, or no teams are loaded — run "Load squads". |
| My team isn't in the list | Add it with a roster file (section 3, Teams and players). |
| I changed `features.yaml` but nothing changed | Did you save the file? Did you analyse a **new** video? Check `http://localhost:8000/api/features` on the PC. |
| Analysis is very slow | Normal on this PC: about 7 minutes for a 30-second clip, 30+ minutes for 3 minutes. Turning `commentary_names` off saves time. |
| Both team pictures show the same team | Tap **Another player** on the wrong picture until it shows the other kit. |

## Multiple-clip match uploads

Choose **Upload multiple match clips**, select the videos together or use **Add more clips** to pick them individually, then tap **Upload 2 clips** (the count changes with your selection).

`mobile/src/BatchScreen.jsx` provides the multiple-clip workflow alongside the
unchanged single-upload screen. Only the active batch is shown; there is no
previous-batches list. `backend/routers/batches.py` stores atomic JSON snapshots
under `backend/batch_state`, reads clock text separately for ordering, and combines
normalized event clips after all included clips complete. Each clip uses the
existing processing pipeline. Batch clips defer SQL persistence until one combined
match is saved. Failed clips can be reselected for retry or excluded. Refresh
player in `TeamPicker.jsx` cycles samples without modifying the name field.
## Written match summaries

Edit the **Clip Summary** card and button in `mobile/src/WrittenMatchSummary.jsx`.
Edit the local Gemma prompt and event selection in `backend/written_summary.py`.
Open a saved match or a completed batch clip to test the button against its event list.

### Sequential match batches

The mobile upload flow sends each selected file to its batch clip URL. The first clip supplies the kit samples. Later clips use the confirmed team names and kit colours. Change queue scheduling in `backend/routers/batches.py` and the live Highlights view in `mobile/src/BatchScreen.jsx`. The view refreshes every 2.5 seconds.
