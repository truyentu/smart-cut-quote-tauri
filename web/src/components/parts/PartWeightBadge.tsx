'use client';
import { Badge } from '@/components/ui/badge';
import { Scale } from 'lucide-react';

interface PartWeightBadgeProps {
  areaMm2: number;       // metadata.area (mm²)
  thicknessMm: number;   // material.thickness (mm)
  densityKgM3: number;   // material.density (kg/m³)
  quantity: number;
}

export function PartWeightBadge({ areaMm2, thicknessMm, densityKgM3, quantity }: PartWeightBadgeProps) {
  // Weight = Area(m²) × Thickness(m) × Density(kg/m³)
  const unitWeight = (areaMm2 / 1_000_000) * (thicknessMm / 1000) * densityKgM3; // kg
  const totalWeight = unitWeight * quantity;

  if (unitWeight <= 0) return null;

  const formatted = totalWeight >= 1
    ? `${totalWeight.toFixed(1)} kg`
    : `${(totalWeight * 1000).toFixed(0)} g`;

  return (
    <Badge variant="outline" className="text-[10px] gap-0.5 h-5 px-1.5" title={`${unitWeight.toFixed(3)} kg/pc × ${quantity}`}>
      <Scale className="h-3 w-3" />
      {formatted}
    </Badge>
  );
}
