param([Parameter(Mandatory=$true)][string]$Action)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$pythonPath = Join-Path $repo 'backend/.venv/Scripts/python.exe'
if (Test-Path -LiteralPath $pythonPath) {
    & $pythonPath (Join-Path $PSScriptRoot 'dev.py') $Action
} elseif (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 (Join-Path $PSScriptRoot 'dev.py') $Action
} else {
    throw 'Install Python 3.11+ with the Windows py launcher, then reopen PowerShell.'
}
exit $LASTEXITCODE
