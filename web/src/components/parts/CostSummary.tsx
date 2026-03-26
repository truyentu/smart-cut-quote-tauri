import { Card, CardContent } from '@/components/ui/card';
import type { MaterialCostByType } from '@/stores/quoteStore';

interface CostSummaryProps {
  totalParts: number;
  totalQuantity: number;
  totalFabCost: number;
  totalMaterialCost: number;
  materialCostsByType: MaterialCostByType[];
}

export function CostSummary({
  totalParts,
  totalQuantity,
  totalFabCost,
  totalMaterialCost,
  materialCostsByType,
}: CostSummaryProps) {
  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');
  const grandTotal = totalFabCost + totalMaterialCost;

  return (
    <Card>
      <CardContent className="py-3">
        <div className="flex items-center justify-between">
          <div className="flex gap-6 text-sm">
            <div>
              <span className="text-muted-foreground">Parts:</span>{' '}
              <span className="font-medium">{totalParts}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Total Qty:</span>{' '}
              <span className="font-medium">{totalQuantity}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Fabrication:</span>{' '}
              <span className="font-medium font-mono">{formatCurrency(totalFabCost)} ₫</span>
            </div>
            {totalMaterialCost > 0 && (
              <div>
                <span className="text-muted-foreground">Material:</span>{' '}
                <span className="font-medium font-mono">{formatCurrency(totalMaterialCost)} ₫</span>
              </div>
            )}
          </div>
          <div className="text-lg font-bold font-mono">
            {formatCurrency(grandTotal)} ₫
          </div>
        </div>

        {/* Material breakdown */}
        {materialCostsByType.length > 0 && (
          <div className="mt-2 pt-2 border-t flex flex-wrap gap-3 text-xs text-muted-foreground">
            {materialCostsByType.map((mc, idx) => (
              <span key={idx}>
                {mc.materialGroup} {mc.thickness}mm: {formatCurrency(mc.totalCost)} ₫
                ({mc.area} m²)
              </span>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
