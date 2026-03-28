'use client';

/**
 * Split Preview Dialog
 *
 * Shown when a multi-part DXF is uploaded. Displays detected parts in a grid
 * with thumbnails, dimensions, and per-part quantity inputs.
 * User can confirm the split or keep the file as a single part.
 */

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PartThumbnail from '@/components/parts/PartThumbnail';
import type { PendingSplit } from '@/stores/quoteStore';

interface SplitPreviewDialogProps {
  open: boolean;
  pendingSplit: PendingSplit | null;
  onConfirm: (quantities: number[]) => void;
  onCancel: () => void;
}

export default function SplitPreviewDialog({
  open,
  pendingSplit,
  onConfirm,
  onCancel,
}: SplitPreviewDialogProps) {
  const [quantities, setQuantities] = useState<number[]>([]);

  // Reset quantities when pendingSplit changes
  useEffect(() => {
    if (pendingSplit) {
      setQuantities(pendingSplit.analysis.parts.map(() => 1));
    }
  }, [pendingSplit]);

  if (!pendingSplit) return null;

  const { fileName, analysis } = pendingSplit;
  const { parts, partCount } = analysis;

  const handleQuantityChange = (index: number, value: string) => {
    const num = Math.max(1, parseInt(value, 10) || 1);
    setQuantities((prev) => {
      const next = [...prev];
      next[index] = num;
      return next;
    });
  };

  const handleConfirm = () => {
    onConfirm(quantities);
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen: boolean) => !isOpen && onCancel()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Multi-Part DXF Detected</DialogTitle>
          <DialogDescription>
            {fileName} — {partCount} parts detected
          </DialogDescription>
        </DialogHeader>

        {/* Part cards grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 py-2">
          {parts.map((part, index) => {
            const w = Math.round(part.boundingBox.width * 10) / 10;
            const h = Math.round(part.boundingBox.height * 10) / 10;

            return (
              <div
                key={part.partIndex}
                className="flex flex-col items-center gap-2 rounded-lg border p-3 bg-muted/30"
              >
                {/* Thumbnail */}
                <PartThumbnail
                  exterior={part.exteriorPolygon}
                  holes={part.holePolygons}
                  internalLines={part.internalLines}
                  boundingBox={part.boundingBox}
                  size={80}
                  className="rounded border bg-white"
                />

                {/* Part label */}
                <span className="text-sm font-medium">
                  Part {part.partIndex + 1}
                </span>

                {/* Dimensions */}
                <span className="text-xs text-muted-foreground">
                  {w} × {h} mm
                </span>

                {/* Quantity input */}
                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-muted-foreground">Qty:</label>
                  <Input
                    type="number"
                    min={1}
                    value={quantities[index] ?? 1}
                    onChange={(e) => handleQuantityChange(index, e.target.value)}
                    className="w-16 h-8 text-center text-sm"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onCancel}>
            Keep as Single
          </Button>
          <Button onClick={handleConfirm}>
            Confirm Split
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
