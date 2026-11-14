$ErrorActionPreference = 'Stop'

function Assert-Signed($path) {
  if ([string]::IsNullOrWhiteSpace($path) -or -not (Test-Path $path)) {
    throw "Missing artifact: $path"
  }
  $sig = Get-AuthenticodeSignature $path
  if ($sig.Status -ne 'Valid') {
    throw "Invalid signature for $path. Status=$($sig.Status)"
  }
  Write-Output "Signature valid: $path"
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$release = Join-Path $root 'src-tauri\target\release'
$exe = Join-Path $release 'smart-cut-quote.exe'
$msi = Get-ChildItem (Join-Path $release 'bundle\msi') -Filter '*.msi' -ErrorAction Stop | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$nsis = Get-ChildItem (Join-Path $release 'bundle\nsis') -Filter '*.exe' -ErrorAction Stop | Sort-Object LastWriteTime -Descending | Select-Object -First 1

if (-not $msi) { throw 'No MSI artifact found to verify.' }
if (-not $nsis) { throw 'No NSIS setup artifact found to verify.' }

Assert-Signed $exe
Assert-Signed $msi.FullName
Assert-Signed $nsis.FullName

$manifestDir = Join-Path $root 'release\manifests'
New-Item -ItemType Directory -Force -Path $manifestDir | Out-Null
$manifest = [ordered]@{
  generated_at = (Get-Date).ToString('o')
  release_channel = $env:SMARTCUT_RELEASE_CHANNEL
  license_server_url = $env:LICENSE_SERVER_URL
  check_interval_seconds = $env:LICENSE_CHECK_INTERVAL_SECONDS
  fail_closed = $env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR
  artifacts = @(
    @{ path = $exe; sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash },
    @{ path = $msi.FullName; sha256 = (Get-FileHash $msi.FullName -Algorithm SHA256).Hash },
    @{ path = $nsis.FullName; sha256 = (Get-FileHash $nsis.FullName -Algorithm SHA256).Hash }
  )
}

$manifestPath = Join-Path $manifestDir ("release-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
$manifest | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $manifestPath
Write-Output "Release manifest written: $manifestPath"
