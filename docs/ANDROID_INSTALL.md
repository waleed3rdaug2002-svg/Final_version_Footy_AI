# Standalone Android app

The ARM64 APK is built locally from `mobile/android` with its JavaScript and
fonts bundled. Expo Go and Metro are not needed to run this APK. The Python
backend and SQL Server still run on the PC.

APK output: `artifacts/Footy-AI.apk`. Android package: `com.footyai.finalapp`.
This local installation uses the native project's development signing key;
publishing to a store requires a separate release-signing setup.

## Run using the USB cable

1. Start the backend with the direct terminal commands in [SETUP.md](../SETUP.md).
2. Connect the Android phone, unlock it, and authorize USB debugging.
3. Run these direct commands in a second PowerShell terminal:

   ```powershell
   $adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
   & $adb devices
   & $adb -s R58N859K21V reverse tcp:18000 tcp:8000
   & $adb -s R58N859K21V shell am start -n com.footyai.finalapp/.MainActivity
   ```

   In app Settings, save `http://127.0.0.1:18000` and tap Test connection.
4. Log in to Footy AI. The original demo login is `demo@footyai.com` with password
   `password123`.

The APK build default is `http://127.0.0.1:8000`; the saved app setting above
overrides it. ADB reverse forwards phone port 18000 to PC port 8000.
Keep the cable connected; rerun the reverse command after
reconnecting or restarting the phone. No Metro port forwarding is needed.

For Wi-Fi operation, change Server Settings in the app to the PC's LAN address,
for example `http://192.168.1.10:8000`, with both devices on the same network.

## Rebuild

With the project dependencies, Android SDK and Java 17 installed, run:

```powershell
.\Build-Android.ps1
```

Install or update the APK with Android platform tools:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -d install -r .\artifacts\Footy-AI.apk
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s R58N859K21V reverse tcp:18000 tcp:8000
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s R58N859K21V shell am start -n com.footyai.finalapp/.MainActivity
```

This APK targets ARM64 phones, including the connected Samsung Galaxy A51.
Changing the default backend address requires rebuilding with
`Build-Android.ps1 -ApiBaseUrl 'http://your-server:8000'`, or simply using the
app's existing Server Settings without rebuilding.

The native build sets `CMAKE_OBJECT_PATH_MAX=250` to keep generated C++ object
paths within Windows' limit. The existing config plugin also preserves this
setting if the Android project is regenerated. CMake uses path hashing for this
purpose; see its [official documentation](https://cmake.org/cmake/help/latest/variable/CMAKE_OBJECT_PATH_MAX.html).

## Connected device verification

On 14 November 2026, the standalone ARM64 APK built successfully, installed on the Samsung Galaxy A51 (SM-A515F), and opened its native com.footyai.finalapp/.MainActivity. The PC FastAPI /health endpoint returned healthy; USB port forwarding is active. The app process was confirmed running in the foreground without Android or React Native startup errors. The USB cable and PC backend must remain available for API use.

