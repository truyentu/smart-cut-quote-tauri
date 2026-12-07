$ErrorActionPreference = 'Stop'

$wasmCrateDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $wasmCrateDir
$workspaceRoot = Split-Path -Parent $repoRoot
$toolsEnv = Join-Path $workspaceRoot '.tools\Enter-SmartCutEnvironment.ps1'

. $toolsEnv

# Ensure MSVC host linker is available for Rust build-script compilation (build.rs runs on x86_64-pc-windows-msvc)
$vsDevCmd = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat'
if (-not (Test-Path $vsDevCmd)) {
  $vsDevCmd = 'C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat'
}

$publicWasmDir = Join-Path $repoRoot 'smart-cut-quote\public\wasm'
$pkgOutDir = Join-Path $wasmCrateDir 'pkg'
New-Item -ItemType Directory -Force -Path $publicWasmDir | Out-Null
New-Item -ItemType Directory -Force -Path $pkgOutDir | Out-Null

$cargoCmd = "call `"$vsDevCmd`" -arch=x64 -host_arch=x64 && cd /d `"$wasmCrateDir`" && cargo build --target wasm32-unknown-unknown --release"
cmd.exe /c $cargoCmd
if ($LASTEXITCODE -ne 0) {
  throw "cargo build --target wasm32-unknown-unknown failed with exit code $LASTEXITCODE"
}

$rawWasm = Join-Path $wasmCrateDir 'target\wasm32-unknown-unknown\release\smart_cut_step_wasm.wasm'
if (-not (Test-Path $rawWasm)) {
  throw "Expected WASM artifact not found at $rawWasm"
}

& wasm-bindgen --target web --out-dir $pkgOutDir --out-name smart_cut_step_wasm $rawWasm
if ($LASTEXITCODE -ne 0) {
  throw "wasm-bindgen failed with exit code $LASTEXITCODE"
}

# Copy to smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm & smart_cut_step_wasm.js
Copy-Item -Force (Join-Path $pkgOutDir 'smart_cut_step_wasm_bg.wasm') (Join-Path $publicWasmDir 'smart_cut_step_wasm.wasm')
Copy-Item -Force (Join-Path $pkgOutDir 'smart_cut_step_wasm.js') (Join-Path $publicWasmDir 'smart_cut_step_wasm.js')
Copy-Item -Force (Join-Path $pkgOutDir 'smart_cut_step_wasm.d.ts') (Join-Path $publicWasmDir 'smart_cut_step_wasm.d.ts')

$wasmFile = Get-Item (Join-Path $publicWasmDir 'smart_cut_step_wasm.wasm')
$wasmMb = [Math]::Round($wasmFile.Length / 1MB, 2)
Write-Host "Built smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm ($wasmMb MB)"
if ($wasmFile.Length -ge 25MB) {
  throw "smart_cut_step_wasm.wasm ($wasmMb MB) exceeds Cloudflare Pages 25 MiB asset limit!"
}
