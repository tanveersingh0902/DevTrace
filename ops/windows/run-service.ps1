param([Parameter(Mandatory=$true)][ValidateSet('api','worker')][string]$Process)
$ErrorActionPreference = 'Stop'
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$pythonPath = Join-Path $repo 'backend/.venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $pythonPath)) { throw 'Backend venv is missing. Run scripts/dev.ps1 setup first.' }
Set-Location -LiteralPath $repo
# Settings loads the protected root .env; do not put credentials in task XML or arguments.
$env:APP_ENV = 'production'
& $pythonPath -m app.diagnostics
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($Process -eq 'api') {
    & $pythonPath -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1
} else {
    & $pythonPath -m app.workers --worker-id "$env:COMPUTERNAME-worker"
}
exit $LASTEXITCODE
