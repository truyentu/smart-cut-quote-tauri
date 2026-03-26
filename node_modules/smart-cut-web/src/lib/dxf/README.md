# DXF Converter Library

TypeScript library for converting DXF (CAD) files to nesting-ready JSON format.

## 📖 Overview

This library is ported from `refactor_dxf_converter_js` and provides:
- DXF file parsing
- Entity extraction (LINE, ARC, CIRCLE, POLYLINE, SPLINE)
- Contour building
- Polygon generation
- Nesting JSON output (Sparrow format)

## 🚀 Usage

### Basic Example

```typescript
import { convertDxfToJson } from '@/lib/dxf/converter';

// Convert single file
const files = [
  {
    name: 'part1.dxf',
    content: dxfFileContent, // string
    quantity: 10
  }
];

const result = await convertDxfToJson(files);

if (result.success) {
  console.log('Converted!', result.json);
  console.log('Items:', result.json.items.length);
} else {
  console.error('Errors:', result.errors);
}
```

### With Custom Settings

```typescript
const result = await convertDxfToJson(files, {
  bin: {
    width: 3000,
    height: 1500
  },
  spacing: 10,
  arcSegments: 64,      // Higher = smoother curves
  splineSegments: 200,  // Higher = smoother splines
  tolerance: 0.5,       // Connection tolerance (mm)
  autoClose: true       // Auto-close open contours
});
```

## 📝 File Structure

```
lib/dxf/
├── types.ts        ✅ TypeScript type definitions
├── converter.ts    ✅ Main conversion logic (BASIC VERSION)
└── README.md       📖 This file

TODO (Week 3):
├── geometryUtils.ts    ⏳ Arc, spline, circle to points
├── contourBuilder.ts   ⏳ Build contours from entities
└── validator.ts        ⏳ Advanced validation
```

## 🔧 Current Status

### ✅ Implemented
- Basic DXF parsing (dxf-parser)
- Entity extraction
- LINE, CIRCLE, POLYLINE support
- Polygon closing & subdivision
- Bounding box calculation
- Basic validation

### ⏳ TODO (Week 3)
- Full ARC to points conversion
- SPLINE to points (Bezier curves)
- Advanced contour building algorithm
- Hole detection (interior polygons)
- Better error handling
- Unit tests

## 📊 Output Format

```json
{
  "items": [
    {
      "id": 0,
      "quantity": 10,
      "shape": {
        "exterior": [[x, y], [x, y], ...],
        "interiors": [[[x, y], ...]]
      },
      "allowed_rotations": [0, 90, 180, 270],
      "metadata": {
        "filename": "part1.dxf",
        "originalEntityCount": 24,
        "contourCount": 1,
        "boundingBox": {...}
      }
    }
  ],
  "config": {
    "bin": { "width": 1500, "height": 6000 },
    "spacing": 5,
    ...
  }
}
```

## ⚠️ Important Notes

### Polygon Requirements (for WASM Nesting)
1. **Must be CLOSED**: First point == Last point
2. **No long edges**: Max edge length 20mm (auto-subdivided)
3. **Minimum 3 points**: After closing
4. **CCW winding**: Counter-clockwise for exterior

### Supported DXF Entities
- ✅ LINE
- ✅ CIRCLE
- ✅ POLYLINE / LWPOLYLINE
- ⏳ ARC (basic support)
- ⏳ SPLINE (placeholder)
- ❌ ELLIPSE (not yet)
- ❌ 3D entities (2D only)

## 🧪 Testing

```bash
# Unit tests (TODO)
npm test

# Manual testing
# Use the test files in /test-files/
```

## 📚 References

- Original JS implementation: `refactor_dxf_converter_js/`
- DXF Parser library: [dxf-parser](https://www.npmjs.com/package/dxf-parser)
- Sparrow nesting format: `refactor_sparrow_rust/`

## 🐛 Known Issues

1. **ARC/SPLINE**: Simplified implementation, may not handle all cases
2. **Holes**: Basic detection, complex cases may fail
3. **Bulge**: LWPOLYLINE bulge (arc segments) not implemented
4. **Performance**: Large files (>1000 entities) may be slow

## 🔜 Roadmap

### Week 3 (Current)
- [ ] Port geometryUtils.ts (arc, spline conversions)
- [ ] Port contourBuilder.ts (advanced algorithm)
- [ ] Add comprehensive tests
- [ ] Optimize performance

### Week 4
- [ ] Integration with WASM nesting
- [ ] Real-time preview
- [ ] Error recovery

---

**Status:** 🟡 Basic Implementation Complete (Week 1)
**Next:** Week 3 - Advanced Geometry & Contours
