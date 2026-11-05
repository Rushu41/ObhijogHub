$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$runtimeDir = Join-Path $projectRoot 'storage\runtime'
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

function Test-LocalUrl([string]$Url) {
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
    }
    catch {
        return $false
    }
}

if (-not (Test-LocalUrl 'http://127.0.0.1:8000/api/v1/health')) {
    $python = (Get-Command python -ErrorAction Stop).Source
    Start-Process -FilePath $python `
        -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--app-dir', 'apps/api', '--host', '127.0.0.1', '--port', '8000') `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $runtimeDir 'api.out.log') `
        -RedirectStandardError (Join-Path $runtimeDir 'api.err.log') | Out-Null
}

if (-not (Test-LocalUrl 'http://127.0.0.1:5173/')) {
    $vite = (Resolve-Path (Join-Path $projectRoot 'apps\web\node_modules\.bin\vite.cmd')).Path
    Start-Process -FilePath $vite `
        -ArgumentList @('--host', '127.0.0.1', '--port', '5173') `
        -WorkingDirectory (Join-Path $projectRoot 'apps\web') `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $runtimeDir 'web.out.log') `
        -RedirectStandardError (Join-Path $runtimeDir 'web.err.log') | Out-Null
}

$deadline = (Get-Date).AddSeconds(20)
do {
    $apiReady = Test-LocalUrl 'http://127.0.0.1:8000/api/v1/health'
    $webReady = Test-LocalUrl 'http://127.0.0.1:5173/'
    if ($apiReady -and $webReady) { break }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

if (-not $apiReady -or -not $webReady) {
    throw "Local startup failed. Check logs in $runtimeDir"
}

Write-Output 'Obhijughub is running:'
Write-Output '  Website: http://localhost:5173'
Write-Output '  API docs: http://localhost:8000/docs'
