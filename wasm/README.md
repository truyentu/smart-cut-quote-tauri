# Smart Cut WASM - Nesting Engine

WebAssembly module cho nesting algorithm, compiled từ Rust.

## 🎯 Mục Đích

Module này cung cấp các chức năng:
1. Parse DXF files
2. Run nesting algorithm (Sparrow + Jagua-rs)
3. Generate SVG visualization

## 🚀 Quick Start

### Prerequisites

```bash
# Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Install wasm-pack
cargo install wasm-pack

# (Optional) Install wasm-opt for optimization
cargo install wasm-opt
```

### Build

**Linux/Mac:**
```bash
chmod +x build.sh
./build.sh
```

**Windows:**
```bash
build.bat
```

**Manual:**
```bash
wasm-pack build --target web --release
```

## 📦 Output

Build tạo ra các file trong `pkg/`:
- `smart_cut_wasm_bg.wasm` - WASM binary (~XKB after optimization)
- `smart_cut_wasm.js` - JavaScript glue code
- `smart_cut_wasm.d.ts` - TypeScript definitions

Build script tự động copy vào `../web/public/wasm/`

## 🧪 Testing

```bash
# Run tests
cargo test

# Run WASM-specific tests
wasm-pack test --headless --firefox
```

## 📖 Usage trong Web App

```typescript
// Load WASM module
import init, { greet, parse_dxf, run_nesting } from '/wasm/smart_cut_wasm.js';

// Initialize
await init();

// Test
console.log(greet('World')); // "Hello, World! WASM is working! 🚀"

// Parse DXF (placeholder)
const dxfData = parse_dxf(fileContent);

// Run nesting (placeholder)
const result = run_nesting(items, config);
console.log(`Utilization: ${result.utilization}%`);
```

## 🔧 Development

### Current Status (Week 1)

- [x] Project structure
- [x] Basic WASM setup
- [x] Build scripts
- [ ] DXF parser implementation (Week 3)
- [ ] Nesting algorithm from refactor_sparrow_rust (Week 2)
- [ ] SVG generator (Week 2)

### TODO (Week 2)

1. Copy nesting logic từ `../refactor_sparrow_rust`
2. Implement actual `run_nesting()` function
3. Benchmark performance
4. Optimize bundle size (<3MB target)

### TODO (Week 3)

1. Implement DXF parsing logic
2. Extract metadata (cut length, pierce count, area)
3. Handle errors gracefully

## 📊 Performance Targets

- **Bundle Size:** <3MB (compressed)
- **Load Time:** <5s on 3G
- **Processing Time:** <30s for 20 files
- **Browser Support:** Chrome 90+, Firefox 89+, Safari 15+

## 🛠️ Optimization

```bash
# Size optimization
wasm-opt -Oz input.wasm -o output.wasm

# Strip debug info
wasm-strip output.wasm
```

In `Cargo.toml`:
```toml
[profile.release]
opt-level = "z"     # Optimize for size
lto = true          # Link-time optimization
codegen-units = 1   # Better optimization
panic = "abort"     # Smaller binary
```

## 🔍 Debugging

```bash
# Check WASM file size
ls -lh pkg/smart_cut_wasm_bg.wasm

# Inspect WASM
wasm-objdump -x pkg/smart_cut_wasm_bg.wasm

# Profile (Chrome DevTools)
# 1. Open Chrome DevTools
# 2. Performance tab
# 3. Record while running nesting
```

## 📚 References

- [wasm-bindgen Book](https://rustwasm.github.io/wasm-bindgen/)
- [Rust and WebAssembly](https://rustwasm.github.io/book/)
- [wasm-pack Docs](https://rustwasm.github.io/wasm-pack/)

## ⚠️ Known Issues

- [ ] None yet (placeholder implementations)

## 📝 Notes

- Current implementations are **placeholders**
- Real logic sẽ được implement trong Week 2-3
- Focus Week 1: Setup & infrastructure

---

**Status:** 🚧 Week 1 - Infrastructure Setup Complete
