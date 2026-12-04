# Copy the reviewed workspace into the user's explicitly requested folder.
# No /MIR, deletion, move, or source database access is performed.
$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$destinationRoot = 'C:\Users\W10\Desktop\Final_version_Footy_AI'
if ($sourceRoot -ne 'C:\Users\W10\Documents\ChatGPT\Final_version_Footy_Ai') {
    throw 'Run this delivery helper only from the reviewed staging workspace.'
}
New-Item -ItemType Directory -Force -Path $destinationRoot | Out-Null
if ((Resolve-Path -LiteralPath $destinationRoot).Path -ne $destinationRoot) {
    throw 'Unexpected destination path.'
}
& robocopy $sourceRoot $destinationRoot /E /MT:8 /XD .git .source-reference .frontend-reference .venv .expo __pycache__ .logs .test-results /XF *.pyc *.incomplete *.download *.lock /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw 'Source/dependency copy failed.' }
$sourcePython = Join-Path $sourceRoot '.venv\Scripts\python.exe'
$destinationVenv = Join-Path $destinationRoot '.venv'
$pythonBase = & $sourcePython -c 'import sys; print(sys._base_executable)'
if (-not (Test-Path -LiteralPath (Join-Path $destinationVenv 'Scripts\python.exe'))) {
    & $pythonBase -m venv $destinationVenv
    if ($LASTEXITCODE -ne 0) { throw 'Destination Python environment creation failed.' }
}
& robocopy (Join-Path $sourceRoot '.venv\Lib\site-packages') (Join-Path $destinationVenv 'Lib\site-packages') /E /MT:8 /XD __pycache__ /XF *.pyc /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw 'Python package copy failed.' }
& (Join-Path $destinationVenv 'Scripts\python.exe') -m pip check
if ($LASTEXITCODE -ne 0) { throw 'Destination Python dependency verification failed.' }
Write-Output 'Project files and independent local dependencies copied to the Desktop folder.'
exit 0
