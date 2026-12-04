param([string]$ApiBaseUrl = 'http://127.0.0.1:8000')
$ErrorActionPreference = 'Stop'
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$env:EXPO_PUBLIC_API_BASE_URL = $ApiBaseUrl
$env:NODE_ENV = 'production'
$env:CI = '1'
Push-Location (Join-Path $PSScriptRoot 'mobile\android')
try {
    & .\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=2 --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed; inspect the Gradle error above.' }
} finally { Pop-Location }
$outputDirectory = Join-Path $PSScriptRoot 'artifacts'
New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'mobile\android\app\build\outputs\apk\release\app-release.apk') -Destination (Join-Path $outputDirectory 'Footy-AI.apk')
Write-Output "APK: $(Join-Path $outputDirectory 'Footy-AI.apk')"
