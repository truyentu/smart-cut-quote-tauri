#!/bin/bash

# Build script for WASM module
# Usage: ./build.sh

set -e

echo "🔨 Building WASM module..."

# Build with wasm-pack
wasm-pack build --target web --release

echo "✅ WASM build complete!"

# Check if wasm-opt is available
if command -v wasm-opt &> /dev/null; then
    echo "🔧 Optimizing with wasm-opt..."
    wasm-opt -Oz -o pkg/smart_cut_wasm_bg_optimized.wasm pkg/smart_cut_wasm_bg.wasm
    mv pkg/smart_cut_wasm_bg_optimized.wasm pkg/smart_cut_wasm_bg.wasm
    echo "✅ Optimization complete!"
else
    echo "⚠️  wasm-opt not found. Skipping optimization."
    echo "   Install with: cargo install wasm-opt"
fi

# Copy to web/public/wasm
if [ -d "../web/public/wasm" ]; then
    echo "📦 Copying to web/public/wasm..."
    cp pkg/smart_cut_wasm_bg.wasm ../web/public/wasm/
    cp pkg/smart_cut_wasm.js ../web/public/wasm/
    echo "✅ Files copied!"
else
    echo "⚠️  ../web/public/wasm directory not found"
    echo "   Creating directory..."
    mkdir -p ../web/public/wasm
    cp pkg/smart_cut_wasm_bg.wasm ../web/public/wasm/
    cp pkg/smart_cut_wasm.js ../web/public/wasm/
    echo "✅ Files copied!"
fi

# Show file sizes
echo ""
echo "📊 File sizes:"
ls -lh pkg/smart_cut_wasm_bg.wasm | awk '{print "   WASM: " $5}'
ls -lh pkg/smart_cut_wasm.js | awk '{print "   JS:   " $5}'

echo ""
echo "🎉 Build complete! WASM module ready to use."
