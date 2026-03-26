'use client';

import { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useQuoteStore } from '@/stores/quoteStore';

interface EditCostPanelProps {
  open: boolean;
  onClose: () => void;
}

export function EditCostPanel({ open, onClose }: EditCostPanelProps) {
  const files = useQuoteStore((s) => s.files);
  const updateFile = useQuoteStore((s) => s.updateFile);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);

  const [overallMarkup, setOverallMarkup] = useState(0);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);

  // Group files by material + thickness
  const costGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        materialGroup: string;
        grade: string;
        thickness: number;
        files: typeof files;
        materialCost: number;
        fabCost: number;
      }
    >();

    for (const file of files) {
      if (!file.totalFabricationCost) continue;

      const matGroup = file.materialGroup || 'Unknown';
      const grade = file.materialGrade || '';
      const thickness = file.materialThickness || 0;
      const key = `${matGroup}-${grade}-${thickness}mm`;

      if (!groups.has(key)) {
        const mc = materialCostsByType.find(
          (m) => m.materialGroup === matGroup && m.thickness === thickness
        );
        groups.set(key, {
          key,
          materialGroup: matGroup,
          grade,
          thickness,
          files: [],
          materialCost: mc?.totalCost || 0,
          fabCost: 0,
        });
      }
      const group = groups.get(key)!;
      group.files.push(file);
      group.fabCost += file.totalFabricationCost || 0;
    }

    return Array.from(groups.values());
  }, [files, materialCostsByType]);

  // Calculate totals
  const totalFabCost = costGroups.reduce((sum, g) => sum + g.fabCost, 0);
  const totalMaterialCost = costGroups.reduce(
    (sum, g) => sum + g.materialCost,
    0
  );
  const totalCost = totalFabCost + totalMaterialCost;
  const markupAmount = totalCost * (overallMarkup / 100);
  const quotedPrice = totalCost + markupAmount;
  const profitMargin =
    quotedPrice > 0 ? (markupAmount / quotedPrice) * 100 : 0;

  // Profit color
  const profitColor =
    profitMargin > 15
      ? 'text-green-600'
      : profitMargin > 5
        ? 'text-yellow-600'
        : 'text-red-600';

  // Apply overall markup to all files
  const handleApplyMarkup = () => {
    for (const file of files) {
      if (file.totalFabricationCost) {
        updateFile(file.id, { priceMarkup: overallMarkup });
      }
    }
    onClose();
  };

  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');

  return (
    <Dialog open={open} onOpenChange={(isOpen: boolean) => !isOpen && onClose()}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Cost & Markup</DialogTitle>
        </DialogHeader>

        {/* Overall Markup */}
        <div className="space-y-2 p-4 bg-muted rounded-lg">
          <Label>Overall Markup (%)</Label>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              value={overallMarkup}
              onChange={(e) => setOverallMarkup(Number(e.target.value))}
              className="flex-1"
            />
            <Input
              type="number"
              min={0}
              max={100}
              value={overallMarkup}
              onChange={(e) =>
                setOverallMarkup(
                  Math.min(100, Math.max(0, Number(e.target.value)))
                )
              }
              className="w-20 text-center"
            />
          </div>
        </div>

        {/* Profit Estimation */}
        <Card>
          <CardContent className="py-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="text-muted-foreground">Fabrication Cost:</div>
              <div className="text-right font-mono">
                {formatCurrency(totalFabCost)} ₫
              </div>

              <div className="text-muted-foreground">Material Cost:</div>
              <div className="text-right font-mono">
                {formatCurrency(totalMaterialCost)} ₫
              </div>

              <div className="text-muted-foreground font-medium">
                Total Cost:
              </div>
              <div className="text-right font-mono font-medium">
                {formatCurrency(totalCost)} ₫
              </div>

              <div className="text-muted-foreground">
                Markup ({overallMarkup}%):
              </div>
              <div className="text-right font-mono">
                {formatCurrency(markupAmount)} ₫
              </div>

              <div className="col-span-2 border-t my-1" />

              <div className="font-bold">Quoted Price:</div>
              <div className="text-right font-mono font-bold text-lg">
                {formatCurrency(quotedPrice)} ₫
              </div>

              <div className="text-muted-foreground">Profit Margin:</div>
              <div className={`text-right font-bold ${profitColor}`}>
                {profitMargin.toFixed(1)}%
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Cost Groups */}
        <div className="space-y-2">
          <Label>Cost by Material Group</Label>
          {costGroups.map((group) => (
            <Card key={group.key}>
              <CardHeader
                className="py-2 px-4 cursor-pointer hover:bg-muted/50"
                onClick={() =>
                  setExpandedGroup(
                    expandedGroup === group.key ? null : group.key
                  )
                }
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">
                      {group.materialGroup}
                    </span>
                    {group.grade && (
                      <Badge variant="outline" className="text-xs">
                        {group.grade}
                      </Badge>
                    )}
                    <Badge variant="secondary" className="text-xs">
                      {group.thickness}mm
                    </Badge>
                  </div>
                  <div className="text-sm font-mono">
                    {formatCurrency(group.fabCost + group.materialCost)} ₫
                  </div>
                </div>
              </CardHeader>

              {expandedGroup === group.key && (
                <CardContent className="pt-0 pb-2">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-muted-foreground py-1 border-b">
                      <span>Fabrication subtotal</span>
                      <span className="font-mono">
                        {formatCurrency(group.fabCost)} ₫
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground py-1 border-b">
                      <span>Material cost</span>
                      <span className="font-mono">
                        {formatCurrency(group.materialCost)} ₫
                      </span>
                    </div>
                    {group.files.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between py-1"
                      >
                        <span className="truncate max-w-[200px]">
                          {file.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">
                            ×{file.quantity}
                          </span>
                          <span className="font-mono w-24 text-right">
                            {formatCurrency(file.totalFabricationCost || 0)} ₫
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleApplyMarkup}>Apply Markup</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
