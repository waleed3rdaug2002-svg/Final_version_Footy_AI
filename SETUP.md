# Running your independent Footy AI project

## Native update

The local phone build produces `artifacts/Footy-AI.apk`. See [Android installation](docs/ANDROID_INSTALL.md) for build instructions.
It uses the existing app ID. Install as an update with `adb install -r` to retain
local settings. Restart the backend after a source update. The release APK has
its JavaScript bundled and uses port 18000 over USB.

Guest mode is on by default. Enable `authentication` in `features.yaml` to sign
in with an existing account. Match history is shared in both modes. Under
**Home → Performance**, search by name or use the dropdown. Under **Upload**,
select one video or several from the same match. Confirm the kits once for a batch.
Choose **Automatic** unless the video belongs to the archived lineup listed there.

## Written match summaries

Keep the existing Ollama service running on port 11434. If needed, run
`& "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" serve` in PowerShell.
The installed `gemma3:4b` runs locally. Under **History → View full summary**,
select All Teams or a team and tap **Generate written summary**. A saved
paragraph loads automatically the next time. Regenerate updates only that view.

Project folder: `C:\Users\W10\Desktop\Final_version_Footy_AI`.

The mobile frontend is **React Native with Expo**, written in JavaScript and JSX. The
backend is the original Python/FastAPI application. SQL Server Express stores
data only in **Final_version_Footy_Ai_DB**. The existing browser frontend remains
available at the backend root as a compatibility/reference client.

## Start on this PC

Open the project folder in VS Code. In one PowerShell terminal:

```powershell
cd C:\Users\W10\Desktop\Final_version_Footy_AI
$env:FOOTY_SQL_DATABASE = 'Final_version_Footy_Ai_DB'
$env:PYTHONUTF8 = '1'
$env:HF_HUB_DISABLE_XET = '1'
$env:HF_HUB_DOWNLOAD_TIMEOUT = '60'
$env:YOLO_CONFIG_DIR = Join-Path $PWD '.cache\ultralytics'
$env:FFMPEG_BINARY = (& .\.venv\Scripts\python.exe -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())")
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 0.0.0.0 --port 8000
```

Keep the backend terminal running. In a second terminal, connect the unlocked
Galaxy A51 with USB debugging authorized. Run the install line once for this update and repeat the reverse and start lines after reconnecting:

```powershell
cd C:\Users\W10\Desktop\Final_version_Footy_AI
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices
& $adb -d install -r .\artifacts\Footy-AI.apk
& $adb -d reverse tcp:18000 tcp:8000
& $adb -d shell am start -n com.footyai.finalapp/.MainActivity
```

In the app's Settings, save `http://127.0.0.1:18000` as the API address, then tap
Test connection. Repeat the reverse command after reconnecting the cable.
The standalone APK includes the frontend. Expo Go and Metro are optional for development.
See [Android installation](docs/ANDROID_INSTALL.md) to install or rebuild it.

For an optional browser preview of the React Native frontend:

```powershell
cd C:\Users\W10\Desktop\Final_version_Footy_AI\mobile
npm.cmd run web
```

The backend uses port 8000. The React Native development server normally uses
8081. The original browser client is at `http://localhost:8000`, and API docs at
`http://localhost:8000/docs`.

If authentication is enabled, sign in with your existing account.
You can also create your own account from Sign Up.

## Connecting a phone

Open **Settings** on Home, or **Server settings** on the login screen.
Use `http://<your-PC-Wi-Fi-IP>:8000` on a physical phone on the same network.
Android emulator defaults to `http://10.0.2.2:8000`; browser and iOS simulator
default to `http://localhost:8000`. The address is saved per installation.
Use **Test connection** to verify it. If the network blocks incoming connections,
allow the backend through the appropriate private-network firewall rule yourself.

## Fresh installation

Install Python 3.12, Node.js 22.13+ (Node 24 was used here), SQL Server Express,
and ODBC Driver 17 or 18 for SQL Server. Run:

```powershell
.\Setup.ps1 -Python 'C:\path\to\python.exe'
```

Setup installs the tested Python lockfile, creates the new database from the
unchanged ORM models, seeds the original rosters, and installs the locked mobile
dependencies. Windows authentication must allow your login to create a database.
No password or original database is needed. The SQL Server instance defaults to
`.\SQLEXPRESS`. Set `FOOTY_SQL_SERVER` for a different instance; the database name
remains fixed. Driver 18 is preferred, falling back to installed Driver 17.

Direct terminal commands use process environment variables. If you use custom
`FOOTY_SQL_SERVER` or `FOOTY_ODBC_DRIVER` values from `.env`, set them with
`$env:NAME = 'value'` before starting the backend; these commands do not load `.env`.
The command above sets FFmpeg to the binary installed by `imageio-ffmpeg`; the original
encoder's optional `FFPROBE_BINARY` setting is still supported if you have ffprobe.

The original model loaders download public OCR/Whisper resources on first use.
See `docs/COPY_REPORT.md` for custom weights the repositories did not provide.
The original feature flags in `features.yaml` have not been changed.

## Verification and useful commands

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -t .
.\.venv\Scripts\python.exe -m scripts.export_database_schema
.\.venv\Scripts\python.exe -m scripts.seed_roster --report
cd mobile
npm run typecheck
npm test
npm run export
```

`database/schema.sql` is an export for inspection; use `Setup.ps1` or
`python -m scripts.initialize_database` for safe initialization. Do not execute the
CREATE TABLE export over an already initialized database.

For an Android native development build, install Android Studio/SDK and run
`npx expo run:android` from `mobile`. `mobile/eas.json` also describes an APK preview
build if you choose to use Expo's build service. No cloud build or store upload is
performed by setup. iOS native compilation requires macOS/Xcode.

## Existing limitations preserved

Jobs are kept in memory and disappear when the backend restarts. Saved match
summaries and media remain available in history. Run only one backend worker,
because the original queue and model cache are process-local.

Login still returns a user ID. When database favorites are enabled, login also
returns a token for that account's bookmarks. Match history is shared. Keep this
server on a trusted local connection. Deletion requires a local or USB connection.
