# Source preservation and React Native mapping

## Subsequent user-requested screen changes

The latest client uses typed team names through the existing confirmation API.
Dropdown selection, Another player, another-analysis, and download/share
controls are commented out. Original footage is now retained under
`backend/originals/` and served above highlights in completed and saved analyses.
This adds a video route and response fields while keeping the existing database
schema and analysis algorithms. The source-copy inventory below describes the
initial delivery, before these requested changes. Previously deleted originals
cannot be recovered. Egypt can now be confirmed by typing its name; this does
not add a fabricated squad.

## Sources inspected

- Backend: https://github.com/DevilSinister/football_summary at commit
  `532a58700b2074a4d81a48bf4240faa87ee5f5b4` (the requested branch snapshot).
- Mobile reference linked by the backend's handoff: https://github.com/DevilSinister/footyai
  at commit `46f0619ff7bf59ccac28d944d87fae1b1cbfb4c5`.

All **252 tracked backend-repository files** are present. Nothing from that
repository was omitted, including its browser frontend, both committed weights,
sample video, training notebook, documents, roster files, and tests.
`SOURCE_MANIFEST.json` records source/copy SHA-256 values and all Python class and
function names. Reference checkouts and their Git metadata are not delivery files.

## Intentional differences

1. `mobile/` is a React Native/Expo TypeScript port of the linked mobile client's
   live screens, using the same FastAPI endpoints. The original mobile client's
   white/green palette, Lexend typeface, navigation labels, and staged workflow
   are retained. Native UI controls replace Flutter widgets and browser elements.
2. `backend/database.py` defaults to the new database and rejects every other
   application database name before connecting. It still uses SQL Server,
   Windows authentication, SQLAlchemy, and the original schema/migrations.
   The existing `master` connection is used only to check/create the new database.
3. Driver selection falls back to installed ODBC Driver 17 when 18 is absent.
4. The API's descriptive text now identifies React Native.
5. `supervision` is pinned to 0.27.0. The upstream unpinned requirement installs a
   version without `sv.ByteTrack`; preserving the original code requires a
   compatible release. See [the vendor removal notice](https://supervision.roboflow.com/latest/how_to/track_objects/).
6. `av` is pinned to 16.1.0. PyAV 19 removes the `metadata_errors` argument used
   by faster-whisper 1.2.1, causing commentary decoding to fail. The compatible
   decoder preserves the original transcription code and reads the sample audio.
7. New setup/launch scripts, documentation, isolation tests, mobile tests, schema
   exports, VS Code tasks, and dependency locks support this independent copy.
   The historical README/agent notes have a current-copy notice prepended.

All other backend algorithms, APIs, feature switches, roster data, model weights,
ORM models, relationship definitions, and migrations are unchanged.

## Frontend feature mapping

| Original behavior | React Native implementation |
| --- | --- |
| Splash/session restoration | `mobile/App.tsx`, local session storage |
| Login, signup, password confirmation/visibility/strength | `src/AuthSettings.tsx` |
| Home and recent five analyses | `src/Matches.tsx` |
| AI Predictions (the source actually lists analyzed matches by date) | `src/Matches.tsx`, history refresh every 8 seconds |
| File upload (2 GB; MP4/MOV/AVI/MKV) | `src/UploadScreen.tsx`, native document picker |
| Direct video URL from the source web client | `src/UploadScreen.tsx` |
| Queue/progress/failure and two-second status polling | `src/UploadScreen.tsx` |
| Evidence images, Another player, searchable teams, aliases/codes/accents | `src/TeamPicker.tsx`, `src/domain.ts` |
| Confirm both distinct teams through unchanged payloads | `src/api.ts` |
| Full-time score, scorer image/number/name, assister, unknown identities | `src/UploadScreen.tsx`, `src/Matches.tsx` |
| Persisted summaries and participant roles | `src/Matches.tsx`, `src/domain.ts` |
| Server feature switches for all event types | `src/api.ts`, `src/domain.ts`, `src/Matches.tsx` |
| Highlight filters, individual clips, reel, play/pause/seek/fullscreen | `src/Matches.tsx`, `src/VideoCard.tsx` |
| Clip download/export | `src/VideoCard.tsx`, native save/share sheet |
| Server address setting/reset and session persistence | `src/AuthSettings.tsx`, `mobile/App.tsx` |
| Player reference-image API (previously no screen) | Original API retained; `src/ReferencesScreen.tsx` exposes it for match players |
| Rosters, spreadsheet import, CLI enrollment, evaluation/training tools | Original Python scripts retained |

The unrelated frozen C# backend and obsolete Node helper in the *reference mobile
repository* are not copied into the active project: the requested backend
repository explicitly uses the unified FastAPI service. No running feature in
the inspected mobile client uses either legacy service.

## Database isolation

The new database was created on `.\SQLEXPRESS` using the original nine tables:
`users`, `user_logs`, `teams`, `team_aliases`, `players`, `matches`, `plays`, `events`,
and `occurrences`. Initial seeding created 116 teams, 151 aliases, and 3,171 players.
The original demo account is seeded by the original startup hook.
No source database connection, read, migration, or copy was performed.

`database/verified-schema.json` captures live column types/nullability, primary
keys, foreign keys, and indexes. `database/schema.sql` is generated from the
unchanged ORM metadata. A completed sample analysis may add its own match and
team records to this new database; it never alters the source database.

## Assets absent from GitHub

The committed weights are `models/best.pt` and `models/final_model_80.pth`. The
following are referenced by original code/docs but were excluded from the source:

| Missing asset | Existing behavior without it |
| --- | --- |
| `models/ball_detector_best.pt` | General YOLO model's ball class remains in use |
| `models/Football_field.pt` | Optional pitch calibration unavailable; already off in API profile |
| `models/checkpoint_088.pt` and `models/config.json` | Optional action-spotting model unavailable |
| `models/reid/osnet_x1_0_msmt17.pt` | Optional appearance-based player identification unavailable |
| Personal `data/player_gallery/` reference photos | New project starts with an empty gallery |
| Other fixture/evaluation videos | Only the committed `input_videos/test.mp4` can be tested |

The code for every listed feature is retained. These custom assets cannot be
reconstructed from source code, and equivalent accuracy cannot be claimed without
them. Put the original files at the paths above and restart the backend to enable
their existing loaders. Public PaddleOCR and Whisper files are downloaded by the
unchanged loaders on first use; no model is retrained or substituted. The public
OCR weights and original faster-whisper-small model are included in this local
delivery. The 483,546,902-byte speech model was checked against its publisher's
SHA-256 (`3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671`).

The bundled clip is Portugal–Egypt, but the supplied roster has no Egypt squad.
The source's roster-only picker consequently cannot select Egypt. The integration
test uses the original API's typed-name compatibility support for the correct
teams. No fabricated Egypt players or unrelated team substitutions are added.
