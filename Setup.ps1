param([string]$Python = 'python')
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    & $Python -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 is required to create the environment.' }
}
& '.\.venv\Scripts\python.exe' -m pip install -r requirements-lock.txt
if ($LASTEXITCODE -ne 0) { throw 'Backend dependency installation failed.' }
$env:FOOTY_SQL_DATABASE = 'Final_version_Footy_Ai_DB'
& '.\.venv\Scripts\python.exe' -m scripts.initialize_database
if ($LASTEXITCODE -ne 0) { throw 'Database initialization failed. Check SQL Server and Windows login access.' }
Push-Location -LiteralPath 'mobile'
try {
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Mobile dependency installation failed.' }
} finally { Pop-Location }
