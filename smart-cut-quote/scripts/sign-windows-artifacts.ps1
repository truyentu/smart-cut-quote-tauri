$ErrorActionPreference = 'Stop'

function Find-Signtool {
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  $kits = "${env:ProgramFiles(x86)}\Windows Kits\10\bin"
  if (Test-Path $kits) {
    $candidate = Get-ChildItem $kits -Recurse -Filter signtool.exe |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($candidate) { return $candidate.FullName }
  }
  throw 'signtool.exe not found. Install Windows SDK.'
}

function Sign-File($path) {
  if ([string]::IsNullOrWhiteSpace($path) -or -not (Test-Path $path)) {
    throw "Missing artifact to sign: $path"
  }

  $signtool = Find-Signtool
  $timestamp = $env:SMARTCUT_TIMESTAMP_URL
  if ([string]::IsNullOrWhiteSpace($timestamp)) {
    $timestamp = 'http://timestamp.digicert.com'
  }

  if (-not [string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_CERT_THUMBPRINT)) {
    & $signtool sign /fd SHA256 /td SHA256 /tr $timestamp /sha1 $env:SMARTCUT_SIGN_CERT_THUMBPRINT $path
  }
  elseif (-not [string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_PFX_PATH)) {
    if ([string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_PFX_PASSWORD)) {
      throw 'SMARTCUT_SIGN_PFX_PASSWORD is required when SMARTCUT_SIGN_PFX_PATH is set.'
    }
    & $signtool sign /fd SHA256 /td SHA256 /tr $timestamp /f $env:SMARTCUT_SIGN_PFX_PATH /p $env:SMARTCUT_SIGN_PFX_PASSWORD $path
  }
  else {
    throw 'Set SMARTCUT_SIGN_CERT_THUMBPRINT or SMARTCUT_SIGN_PFX_PATH.'
  }
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$release = Join-Path $root 'src-tauri\target\release'
$exe = Join-Path $release 'smart-cut-quote.exe'
$msi = Get-ChildItem (Join-Path $release 'bundle\msi') -Filter '*.msi' -ErrorAction Stop | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$nsis = Get-ChildItem (Join-Path $release 'bundle\nsis') -Filter '*.exe' -ErrorAction Stop | Sort-Object LastWriteTime -Descending | Select-Object -First 1

if (-not $msi) { throw 'No MSI artifact found to sign.' }
if (-not $nsis) { throw 'No NSIS setup artifact found to sign.' }

Sign-File $exe
Sign-File $msi.FullName
Sign-File $nsis.FullName
