'use client';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatCurrencyCompact } from '@/lib/utils/formatCurrency';
import { useMemo } from 'react';

interface BatchCardProps {
  batchKey: string;
  materialGroup: string;
  grade?: string;
  thickness: number;
  utilization: number;
  itemsPlaced: number;
  isActive: boolean;
  onClick: () => void;
  svgString?: string;
  materialCost?: number;
}

export function BatchCard({
  materialGroup,
  grade,
  thickness,
  utilization,
  itemsPlaced,
  isActive,
  onClick,
  svgString,
  materialCost,
}: BatchCardProps) {
  const utilizationPct = Math.round(utilization * 100);

  // Convert SVG string to data URL for correct scaling (same approach as main viewer)
  const svgDataUrl = useMemo(() => {
    if (!svgString) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
  }, [svgString]);

  return (
    <Card
      className={cn(
        'w-[160px] h-[140px] shrink-0 cursor-pointer transition-all hover:shadow-md',
        isActive
          ? 'border-primary ring-2 ring-primary/30'
          : 'border-border hover:border-muted-foreground/50'
      )}
      onClick={onClick}
    >
      <CardContent className="p-2 h-full flex flex-col">
        {/* Material tag */}
        <div className="text-[10px] font-medium truncate text-muted-foreground">
          {materialGroup}{grade ? ` ${grade}` : ''} {thickness}mm
        </div>

        {/* Mini SVG preview */}
        <div className="flex-1 min-h-0 flex items-center justify-center my-1 bg-white rounded overflow-hidden">
          {svgDataUrl ? (
            <img
              src={svgDataUrl}
              alt={`${materialGroup}${grade ? ` ${grade}` : ''} ${thickness}mm nesting`}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <div className="text-[9px] text-muted-foreground">No preview</div>
          )}
        </div>

        {/* Bottom row: utilization + items */}
        <div className="flex items-center justify-between gap-1">
          <Badge
            variant={utilization > 0.8 ? 'default' : 'secondary'}
            className="text-[9px] px-1 py-0"
          >
            {utilizationPct}%
          </Badge>
          <span className="text-[9px] text-muted-foreground">
            {itemsPlaced} items
          </span>
        </div>

        {/* Material cost */}
        {materialCost != null && materialCost > 0 && (
          <div className="text-[9px] font-medium text-right text-orange-600 dark:text-orange-400">
            {formatCurrencyCompact(materialCost)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
