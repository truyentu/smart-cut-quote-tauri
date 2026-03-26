# Pricing Calculator

TypeScript library for calculating quotes based on DXF parts and workshop settings.

## 📖 Overview

Ported from Desktop App `pricingServiceV2.ts` with simplifications for web:
- Uses workshop settings from Supabase (not local DB)
- Stateless functions (no caching needed)
- Vietnamese currency formatting

## 🚀 Usage

### Basic Example

```typescript
import { calculateQuoteSummary } from '@/lib/pricing/calculator';
import type { PartPricingInput, PricingSettings } from '@/lib/pricing/types';

// Define parts (from DXF conversion + nesting)
const parts: PartPricingInput[] = [
  {
    id: 'part-1',
    quantity: 10,
    material: {
      id: 'mat-001',
      name: 'Thép CT3',
      grade: 'CT3',
      thickness: 3, // mm
      pricePerKg: 25000, // VND/kg
      density: 7850, // kg/m³
      cutPricePerMeter: 1000, // VND/m
      pierceCost: 500, // VND per pierce
    },
    cutLength: 1500, // mm
    pierceCount: 12,
    area: 250000, // mm²
    boundingBox: {
      width: 500, // mm
      height: 500, // mm
    },
    operations: ['Uốn cạnh', 'Hàn'], // Optional
  },
];

// Pricing settings from workshop
const pricingSettings: PricingSettings = {
  webMarkupPercentage: 20,
  taxRate: 10,
  materialMarkupPercentage: 15,
  defaultShipping: 0,
};

// Calculate
const summary = calculateQuoteSummary({
  parts,
  pricingSettings,
  allOperations: [], // Optional
  referralDiscountPercentage: 5, // Optional (from referral code)
  shipping: 50000, // Optional (VND)
});

console.log('Total:', formatCurrency(summary.total));
// Output: "Total: 2.100.000₫"
```

### Individual Calculations

```typescript
import {
  calculateMaterialCost,
  calculateCuttingCost,
  calculatePiercingCost,
} from '@/lib/pricing/calculator';

// Material cost
const materialCost = calculateMaterialCost(
  500, // width mm
  500, // height mm
  material,
  10 // quantity
);

// Cutting cost
const cuttingCost = calculateCuttingCost(
  1500, // cut length mm
  1000, // price per meter (VND)
  10 // quantity
);

// Piercing cost
const piercingCost = calculatePiercingCost(
  12, // pierce count
  500, // cost per pierce (VND)
  10 // quantity
);
```

## 📊 Cost Calculation Flow

```
Part Input
  ↓
1. Material Cost = BoundingBox Area × Thickness × Density × Price/kg
2. Cutting Cost = Cut Length × Price/meter
3. Piercing Cost = Pierce Count × Price/pierce
4. Operations Cost = Sum of operation costs
  ↓
5. Subtotal = Material + Cutting + Piercing + Operations
  ↓
6. Material Markup = Material Cost × Material Markup %
7. Price Markup = Subtotal × Price Markup %
  ↓
8. Subtotal After Markup = Subtotal + Material Markup + Price Markup
  ↓
9. Referral Discount = Subtotal After Markup × Discount %
  ↓
10. Shipping Cost (fixed)
  ↓
11. Tax = (Subtotal After Markup - Discount + Shipping) × Tax Rate %
  ↓
12. TOTAL = Subtotal After Markup - Discount + Shipping + Tax
```

## 🔧 Types

See [types.ts](./types.ts) for full type definitions.

### Key Types

- `Material`: Material properties (thickness, price, density)
- `PricingSettings`: Workshop pricing config (markups, tax)
- `PartPricingInput`: Input data for a single part
- `CostBreakdown`: Detailed cost breakdown
- `QuoteSummary`: Complete quote with all parts

## 📐 Formulas

### Material Cost
```
Area (m²) = (Width × Height) / 1,000,000
Volume (m³) = Area × (Thickness / 1000)
Weight (kg) = Volume × Density
Cost = Weight × Price per kg × Quantity
```

### Cutting Cost
```
Length (m) = Cut Length / 1000
Cost = Length × Price per meter × Quantity
```

### Piercing Cost
```
Cost = Pierce Count × Price per pierce × Quantity
```

### Operations
Different types:
- **per_unit**: Cost × Quantity
- **per_area**: Cost × Area (m²) × Quantity
- **per_length**: Cost × Length (m) × Quantity
- **per_count**: Cost × Count × Quantity
- **time_based**: (Time minutes / 60) × Hourly Rate × Quantity

## 🧪 Testing

```typescript
// Example test data
const testMaterial: Material = {
  id: 'test',
  name: 'Thép CT3',
  grade: 'CT3',
  thickness: 3,
  pricePerKg: 25000,
  density: 7850,
  cutPricePerMeter: 1000,
  pierceCost: 500,
};

// Test calculations
console.assert(
  calculateMaterialCost(1000, 1000, testMaterial, 1) > 0,
  'Material cost should be positive'
);
```

## 🔗 Integration with DXF Converter

```typescript
import { convertDxfToJson } from '@/lib/dxf/converter';
import { calculateQuoteSummary } from '@/lib/pricing/calculator';

// 1. Convert DXF to nesting JSON
const conversionResult = await convertDxfToJson(files);

// 2. Extract pricing data from nesting result
const parts = conversionResult.json.items.map((item) => ({
  id: item.id.toString(),
  quantity: item.quantity,
  material: selectedMaterial, // From user selection
  cutLength: extractCutLength(item), // From item geometry
  pierceCount: extractPierceCount(item),
  area: calculateArea(item.shape.exterior),
  boundingBox: item.metadata.boundingBox,
  operations: [], // From user selection
}));

// 3. Calculate quote
const quote = calculateQuoteSummary({
  parts,
  pricingSettings: workshopSettings.pricing,
});
```

## 💡 Notes

- All lengths in **mm** internally, converted to **m** for calculations
- Prices in **VND** (Vietnamese Dong)
- Rounding: All costs rounded to 2 decimal places
- Workshop settings loaded from Supabase `workshops` table

---

**Status:** ✅ Complete (Week 1)
**Next:** Integration with DXF converter & nesting results
