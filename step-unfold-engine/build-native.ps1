$ErrorActionPreference = 'Stop'

$engineDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $engineDir
$workspaceRoot = Split-Path -Parent $repoRoot
$occtRoot = Join-Path $workspaceRoot '.tools\occt-msvc\occt-8_0_1_rev4-x86_64_pc_windows_msvc_MD'
$buildDir = Join-Path $engineDir 'build-msvc'
$binariesDir = Join-Path $repoRoot 'binaries'
$tauriResDir = Join-Path $repoRoot 'smart-cut-quote\src-tauri\resources\step-unfold'

$vsDevCmd = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat'
if (-not (Test-Path $vsDevCmd)) {
  $vsDevCmd = 'C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat'
}

if (-not (Test-Path $vsDevCmd)) {
  throw "Visual Studio BuildTools VsDevCmd.bat not found."
}

$cmdLine = "call `"$vsDevCmd`" -arch=x64 -host_arch=x64 && cmake -G Ninja -S `"$engineDir`" -B `"$buildDir`" -DCMAKE_BUILD_TYPE=Release -DOCCT_ROOT=`"$occtRoot`" && cmake --build `"$buildDir`" --config Release -j 2"

cmd.exe /c $cmdLine
if ($LASTEXITCODE -ne 0) {
  throw "Native C++20 SHSP build failed with exit code $LASTEXITCODE"
}

New-Item -ItemType Directory -Force -Path $binariesDir | Out-Null
New-Item -ItemType Directory -Force -Path $tauriResDir | Out-Null

$exeSrc = Join-Path $buildDir 'smartcut-step-unfold.exe'
Copy-Item -Force $exeSrc (Join-Path $binariesDir 'smartcut-step-unfold.exe')
Copy-Item -Force $exeSrc (Join-Path $tauriResDir 'smartcut-step-unfold.exe')
Copy-Item -Force (Join-Path $engineDir 'LICENSE_LGPL_21.txt') (Join-Path $tauriResDir 'LICENSE_LGPL_21.txt')
Copy-Item -Force (Join-Path $engineDir 'OCCT_LGPL_EXCEPTION.txt') (Join-Path $tauriResDir 'OCCT_LGPL_EXCEPTION.txt')

$sizeMb = [Math]::Round((Get-Item (Join-Path $binariesDir 'smartcut-step-unfold.exe')).Length / 1MB, 2)
Write-Host "Built binaries/smartcut-step-unfold.exe ($sizeMb MB)"

$testExe = Join-Path $buildDir 'shsp_engine_tests.exe'
$fixturesDir = Join-Path $engineDir 'tests\fixtures'
& $testExe --export-fixtures $fixturesDir
if ($LASTEXITCODE -ne 0) {
  throw "Native C++20 SHSP benchmark tests failed with exit code $LASTEXITCODE"
}
