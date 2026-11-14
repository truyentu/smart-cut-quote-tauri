$ErrorActionPreference = 'Stop'

function Require-Env($name) {
  $value = [Environment]::GetEnvironmentVariable($name, 'Process')
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "Missing required environment variable: $name"
  }
  return $value
}

$channel = Require-Env 'SMARTCUT_RELEASE_CHANNEL'
if ($channel -ne 'production') {
  throw "SMARTCUT_RELEASE_CHANNEL must be production"
}

$server = Require-Env 'LICENSE_SERVER_URL'
if ($server -match 'localhost|127\.0\.0\.1') {
  throw "Production LICENSE_SERVER_URL must not be localhost: $server"
}

$publicKey = Require-Env 'SMARTCUT_LICENSE_PUBLIC_KEY'
$interval = Require-Env 'LICENSE_CHECK_INTERVAL_SECONDS'
$failClosed = Require-Env 'LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR'

if ($interval -ne '604800') {
  throw "Production LICENSE_CHECK_INTERVAL_SECONDS must be 604800"
}
if ($failClosed.ToLowerInvariant() -ne 'true') {
  throw "Production LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR must be true"
}

$env:PATH = 'C:\Users\brand\.cargo\bin;' + $env:PATH

Push-Location (Join-Path $PSScriptRoot '..')
try {
  npm run tauri build
  & "$PSScriptRoot\sign-windows-artifacts.ps1"
  & "$PSScriptRoot\verify-release.ps1"
}
finally {
  Pop-Location
}
