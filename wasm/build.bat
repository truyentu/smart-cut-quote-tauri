@echo off
REM Build script for WASM module (Windows)
REM Usage: build.bat

echo Building WASM module...

REM Build with wasm-pack
call wasm-pack build --target web --release

if %ERRORLEVEL% NEQ 0 (
    echo Build failed!
    exit /b %ERRORLEVEL%
)

echo WASM build complete!

REM Check if wasm-opt exists
where wasm-opt >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo Optimizing with wasm-opt...
    wasm-opt -Oz -o pkg\smart_cut_wasm_bg_optimized.wasm pkg\smart_cut_wasm_bg.wasm
    move /Y pkg\smart_cut_wasm_bg_optimized.wasm pkg\smart_cut_wasm_bg.wasm
    echo Optimization complete!
) else (
    echo wasm-opt not found. Skipping optimization.
    echo Install with: cargo install wasm-opt
)

REM Copy to web/public/wasm
if not exist "..\web\public\wasm" (
    echo Creating ..\web\public\wasm directory...
    mkdir "..\web\public\wasm"
)

echo Copying to web/public/wasm...
copy /Y pkg\smart_cut_wasm_bg.wasm ..\web\public\wasm\
copy /Y pkg\smart_cut_wasm.js ..\web\public\wasm\

echo.
echo File sizes:
dir pkg\smart_cut_wasm_bg.wasm | find "smart_cut_wasm_bg.wasm"
dir pkg\smart_cut_wasm.js | find "smart_cut_wasm.js"

echo.
echo Build complete! WASM module ready to use.
