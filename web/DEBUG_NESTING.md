# 🐛 Debug Guide - Nesting SVG Preview Issue

## ❓ Vấn đề
Khi chạy nesting, không thấy ảnh preview của kết quả nest trong trang `/quote/result`.

## ✅ Các Fix Đã Thực Hiện

### 1. **Fix snake_case vs camelCase Mismatch**
**Vấn đề:** WASM Rust serializes JSON với snake_case (`strip_width`) nhưng TypeScript interface dùng camelCase (`stripWidth`).

**Fix:** Thêm conversion layer trong `nestingEngine.ts`:
```typescript
// Convert snake_case from WASM to camelCase for frontend
const result: NestingResult = {
  svg: wasmResult.svg,
  utilization: wasmResult.utilization,
  stripWidth: wasmResult.strip_width,        // ← Convert
  stripHeight: wasmResult.strip_height,      // ← Convert
  placements: wasmResult.placements,
  computationTimeSecs: wasmResult.computation_time_secs, // ← Convert
};
```

### 2. **Thêm Debug Logging**
Thêm console logs trong `processing/page.tsx` để track:
- SVG length
- Utilization percentage
- Strip dimensions

## 🧪 Các Cách Test

### **Option 1: Test WASM Directly (Recommended)**
Mở browser và truy cập:
```
http://localhost:3003/test-wasm.html
```

**Steps:**
1. Click "1. Test Greet (Simple)" → Kiểm tra WASM load được chưa
2. Click "2. Test Nesting (Full)" → Kiểm tra nesting engine
3. Xem SVG preview xuất hiện trong page

### **Option 2: Test Full Flow**
1. Vào http://localhost:3003/quote
2. Upload file DXF (hoặc skip)
3. Chọn material
4. Click "Tiếp tục" → processing page
5. Xem console logs:
   ```
   ✅ WASM module initialized successfully
   🚀 Starting nesting with WASM...
   📦 Calling WASM nesting engine...
   ✅ Nesting completed: {...}
   📊 SVG length: 12345
   📊 Utilization: 85.5 %
   ```
6. Trang result sẽ hiển thị SVG

### **Option 3: Check Browser Console**
Mở DevTools → Console tab và xem:

**✅ Success logs:**
```
✅ WASM module initialized successfully
Starting nesting optimization in WASM
Config: time_limit=60s
⏱️ Timeout set: 60s
Loaded instance web_quote_multi with 1 items
Optimization completed in 2.5s
✅ Nesting completed: { utilization: 85.5, computationTime: 2.5, svgLength: 12345 }
```

**❌ Error logs to watch for:**
```
❌ Failed to initialize WASM module
❌ Failed to load WASM: ...
❌ Nesting failed: ...
❌ Processing failed: ...
```

## 🔍 Troubleshooting

### Issue 1: "WASM module not initialized"
**Cause:** WASM files không load được từ `/wasm/` folder

**Fix:**
```bash
# Rebuild WASM
cd wasm
wasm-pack build --target web --release

# Copy to web/public
cp pkg/smart_cut_wasm_bg.wasm ../web/public/wasm/
cp pkg/smart_cut_wasm.js ../web/public/wasm/
```

### Issue 2: "SVG length: 0" hoặc empty SVG
**Cause:**
- DXF parser không trả về geometry hợp lệ
- Nesting failed nhưng không throw error

**Debug:**
```javascript
// In browser console
localStorage.debug = 'wasm:*'
// Reload page và xem detailed logs
```

### Issue 3: SVG có data nhưng không hiển thị
**Cause:** CSS hoặc HTML rendering issue

**Check:**
1. Inspect element `.nesting-svg-container`
2. Xem có `<svg>` tag bên trong không
3. Check CSS `max-height: 50vh` có đủ không

**Fix:**
```css
/* In styles.css - tăng min-height */
.nesting-preview-container {
  min-height: 300px;
}
```

## 📋 Checklist Debug

- [ ] WASM files tồn tại trong `web/public/wasm/`
  ```bash
  ls -lh web/public/wasm/
  # Should show: smart_cut_wasm_bg.wasm (572 KB)
  #              smart_cut_wasm.js (15 KB)
  ```

- [ ] Dev server đang chạy
  ```bash
  cd web && npm run dev
  # Should show: ✓ Ready in 3s
  ```

- [ ] Browser console không có errors (F12 → Console)

- [ ] Test page `/test-wasm.html` hoạt động

- [ ] Zustand store có `nestingResult` data
  ```javascript
  // In browser console
  JSON.parse(localStorage.getItem('quote-store'))?.state?.nestingResult
  // Should show: { svg: "...", utilization: 85.5, ... }
  ```

## 🚀 Expected Behavior

Khi nesting thành công:
1. **Processing page** hiển thị progress bar tới 100%
2. **Console logs** hiển thị:
   - `✅ Nesting completed`
   - `📊 SVG length: > 0`
   - `📊 Utilization: xx.x %`
3. **Result page** hiển thị:
   - SVG preview với shapes
   - Utilization percentage (e.g., "6.4%")
   - Strip dimensions
   - Pricing breakdown

## 📞 Need Help?

Check these files:
- `web/src/lib/wasm/nestingEngine.ts` - WASM wrapper
- `web/src/app/quote/processing/page.tsx` - Processing logic
- `web/src/app/quote/result/page.tsx` - Display SVG
- `wasm/src/nesting.rs` - WASM implementation

Run with verbose logging:
```bash
# Set environment variable
NEXT_PUBLIC_DEBUG=true npm run dev
```
