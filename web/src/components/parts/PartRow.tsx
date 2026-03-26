'use client';

import { memo } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import type { DxfFile } from '@/stores/quoteStore';
import type { Machine, Operation } from '@/lib/pricing/types';

interface MaterialSpec {
  id: string;
  name: string;
  grade: string;
  thickness: number;
  price_per_kg?: number;
  density?: number;
  cutting_speed?: number;
  pierce_cost?: number;
}

interface PartRowProps {
  file: DxfFile;
  machines: Machine[];
  materialGroups: string[];
  getMaterialGrades: (group: string) => string[];
  getMaterialThicknesses: (group: string, grade: string) => number[];
  getMaterialSpec: (group: string, grade: string, thickness: number) => MaterialSpec | null;
  operations: Operation[];
  onUpdate: (fileId: string, updates: Partial<DxfFile>) => void;
}

export const PartRow = memo(function PartRow({
  file,
  machines,
  materialGroups,
  getMaterialGrades,
  getMaterialThicknesses,
  getMaterialSpec,
  operations,
  onUpdate,
}: PartRowProps) {
  const cutLength = file.metadata?.cutLength;
  const boundingBox = file.metadata?.boundingBox;

  // Toggle operation in the list
  const toggleOperation = (opName: string) => {
    const current = file.operations || [];
    const updated = current.includes(opName)
      ? current.filter((o: string) => o !== opName)
      : [...current, opName];
    onUpdate(file.id, { operations: updated });
  };

  // Format currency (VND)
  const formatCurrency = (val?: number) => {
    if (val == null || val === 0) return '—';
    return val.toLocaleString('vi-VN');
  };

  return (
    <TableRow>
      {/* Part Name */}
      <TableCell>
        <div className="flex flex-col gap-1">
          <span className="font-medium text-sm truncate max-w-[160px]" title={file.name}>
            {file.name}
          </span>
          {boundingBox && (
            <span className="text-xs text-muted-foreground">
              {boundingBox.width.toFixed(1)} × {boundingBox.height.toFixed(1)} mm
            </span>
          )}
        </div>
      </TableCell>

      {/* Cut Length */}
      <TableCell>
        <span className="text-sm">
          {cutLength ? `${cutLength.toFixed(1)}` : '—'}
        </span>
      </TableCell>

      {/* Quantity */}
      <TableCell>
        <Input
          type="number"
          min={1}
          className="w-16 h-8 text-center"
          value={file.quantity || 1}
          onChange={(e) => onUpdate(file.id, { quantity: Math.max(1, parseInt(e.target.value) || 1) })}
        />
      </TableCell>

      {/* Machine */}
      <TableCell>
        <Select
          value={file.machine || ''}
          onValueChange={(val: string) => onUpdate(file.id, { machine: val })}
        >
          <SelectTrigger className="h-8">
            <SelectValue placeholder="Select machine" />
          </SelectTrigger>
          <SelectContent>
            {machines.map((m) => (
              <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>

      {/* Material (3-level) */}
      <TableCell>
        <div className="flex flex-col gap-1">
          {/* Group */}
          <Select
            value={file.materialGroup || ''}
            onValueChange={(val: string) => {
              onUpdate(file.id, {
                materialGroup: val,
                materialGrade: undefined,
                materialThickness: undefined,
                material: undefined as unknown as null,
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs">
              <SelectValue placeholder="Group" />
            </SelectTrigger>
            <SelectContent>
              {materialGroups.map((g) => (
                <SelectItem key={g} value={g}>{g}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Grade */}
          {file.materialGroup && (
            <Select
              value={file.materialGrade || ''}
              onValueChange={(val: string) => {
                onUpdate(file.id, {
                  materialGrade: val,
                  materialThickness: undefined,
                  material: undefined as unknown as null,
                });
              }}
            >
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder="Grade" />
              </SelectTrigger>
              <SelectContent>
                {getMaterialGrades(file.materialGroup).map((g) => (
                  <SelectItem key={g} value={g}>{g}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Thickness */}
          {file.materialGroup && file.materialGrade && (
            <Select
              value={file.materialThickness?.toString() || ''}
              onValueChange={(val: string) => {
                const thickness = Number(val);
                const spec = getMaterialSpec(file.materialGroup!, file.materialGrade!, thickness);
                onUpdate(file.id, {
                  materialThickness: thickness,
                  material: spec ? {
                    id: spec.id,
                    name: file.materialGroup!,
                    grade: file.materialGrade!,
                    thickness,
                    pricePerKg: spec.price_per_kg ?? 0,
                    density: spec.density ?? 0,
                    cuttingSpeed: spec.cutting_speed,
                    pierceCost: spec.pierce_cost,
                    cutPricePerMeter: 0,
                  } : null,
                });
              }}
            >
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder="Thickness" />
              </SelectTrigger>
              <SelectContent>
                {getMaterialThicknesses(file.materialGroup, file.materialGrade).map((t) => (
                  <SelectItem key={t} value={t.toString()}>{t} mm</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </TableCell>

      {/* Operations */}
      <TableCell>
        <div className="flex flex-wrap gap-1">
          {operations.map((op) => {
            const isSelected = (file.operations || []).includes(op.name);
            return (
              <Badge
                key={op.id}
                variant={isSelected ? 'default' : 'outline'}
                className="cursor-pointer text-xs"
                onClick={() => toggleOperation(op.name)}
              >
                {op.name}
              </Badge>
            );
          })}
        </div>
      </TableCell>

      {/* Unit Cost */}
      <TableCell className="text-right">
        <span className="text-sm font-mono">
          {formatCurrency(file.unitFabricationCost)}
        </span>
      </TableCell>

      {/* Total Cost */}
      <TableCell className="text-right">
        <span className="text-sm font-mono font-medium">
          {formatCurrency(file.totalFabricationCost)}
        </span>
      </TableCell>
    </TableRow>
  );
});
