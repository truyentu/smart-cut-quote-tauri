'use client';

import { memo } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import type { DxfFile } from '@/stores/quoteStore';
import type { Machine, Operation } from '@/lib/pricing/types';
import PartThumbnail from './PartThumbnail';
import { PartWeightBadge } from './PartWeightBadge';
import { CuttingTimeBadge } from './CuttingTimeBadge';
import { useI18n } from '@/lib/i18n';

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
  onPreview?: (file: DxfFile) => void;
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
  onPreview,
}: PartRowProps) {
  const cutLength = file.metadata?.cutLength;
  const boundingBox = file.metadata?.boundingBox;
  const { t } = useI18n();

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

  // Material summary text for compact display
  const materialSummary = file.materialGroup
    ? `${file.materialGroup}${file.materialGrade ? ` ${file.materialGrade}` : ''}${file.materialThickness ? ` ${file.materialThickness}mm` : ''}`
    : null;

  return (
    <TableRow>
      {/* Preview + Part Info (merged) */}
      <TableCell className="p-1.5">
        <div className="flex items-start gap-2">
          {/* Thumbnail */}
          <div
            className="cursor-pointer hover:opacity-80 transition-opacity flex-shrink-0"
            onClick={() => onPreview?.(file)}
          >
            {file.partPolygon?.exterior ? (
              <PartThumbnail
                exterior={file.partPolygon.exterior}
                holes={file.partPolygon.holes}
                internalLines={file.partPolygon.internalLines}
                boundingBox={file.partPolygon.boundingBox}
                size={48}
              />
            ) : (
              <div className="w-12 h-12 bg-muted rounded flex items-center justify-center">
                <span className="text-[9px] text-muted-foreground">{t.parts.noPreview}</span>
              </div>
            )}
          </div>
          {/* Name + dimensions + badges */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <span
              className="font-medium text-sm truncate cursor-pointer hover:text-primary hover:underline transition-colors"
              title={file.name}
              onClick={() => onPreview?.(file)}
            >
              {file.name}
            </span>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {boundingBox && (
                <span>{boundingBox.width.toFixed(0)}×{boundingBox.height.toFixed(0)}</span>
              )}
              {cutLength && (
                <span>L:{cutLength.toFixed(0)}</span>
              )}
            </div>
            <div className="flex gap-1">
              {file.material?.density && file.metadata?.area && (
                <PartWeightBadge
                  areaMm2={file.metadata.area}
                  thicknessMm={file.material.thickness}
                  densityKgM3={file.material.density}
                  quantity={file.quantity}
                />
              )}
              {file.metadata?.cutLength && file.material?.cuttingSpeed && (
                <CuttingTimeBadge
                  cutLengthMm={file.metadata.cutLength}
                  cuttingSpeedMPerMin={file.material.cuttingSpeed}
                  pierceCount={file.metadata.pierceCount || 0}
                  quantity={file.quantity}
                />
              )}
            </div>
          </div>
        </div>
      </TableCell>

      {/* Material (3-level) + Machine (stacked) */}
      <TableCell className="p-1.5">
        <div className="flex flex-col gap-1">
          {/* Material Group */}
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
              <SelectValue placeholder={t.parts.material} />
            </SelectTrigger>
            <SelectContent>
              {materialGroups.map((g) => (
                <SelectItem key={g} value={g}>{g}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Grade + Thickness inline */}
          {file.materialGroup && (() => {
            const grades = getMaterialGrades(file.materialGroup).filter((g) => g !== '');
            const hasGrades = grades.length > 0;
            // If no grades (e.g. Mild Steel with grade=''), auto-set grade to '' and show thickness directly
            const effectiveGrade = hasGrades ? file.materialGrade : '';
            const showThickness = hasGrades ? !!file.materialGrade : true;

            return (
              <div className="flex gap-1">
                {hasGrades && (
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
                    <SelectTrigger className="h-7 text-xs flex-1">
                      <SelectValue placeholder={t.parts.grade} />
                    </SelectTrigger>
                    <SelectContent>
                      {grades.map((g) => (
                        <SelectItem key={g} value={g}>{g}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {showThickness && (
                  <Select
                    value={file.materialThickness?.toString() || ''}
                    onValueChange={(val: string) => {
                      const thickness = Number(val);
                      const gradeForLookup = effectiveGrade ?? '';
                      const spec = getMaterialSpec(file.materialGroup!, gradeForLookup, thickness);
                      onUpdate(file.id, {
                        materialGrade: gradeForLookup,
                        materialThickness: thickness,
                        material: spec ? {
                          id: spec.id,
                          name: file.materialGroup!,
                          grade: gradeForLookup,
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
                    <SelectTrigger className={`h-7 text-xs ${hasGrades ? 'w-[70px]' : 'flex-1'}`}>
                      <SelectValue placeholder="mm" />
                    </SelectTrigger>
                    <SelectContent>
                      {getMaterialThicknesses(file.materialGroup, effectiveGrade ?? '').map((t) => (
                        <SelectItem key={t} value={t.toString()}>{t}mm</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })()}

          {/* Machine */}
          <Select
            value={file.machine || ''}
            onValueChange={(val: string) => onUpdate(file.id, { machine: val })}
          >
            <SelectTrigger className="h-7 text-xs">
              <SelectValue placeholder={t.parts.machine} />
            </SelectTrigger>
            <SelectContent>
              {machines.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </TableCell>

      {/* Qty */}
      <TableCell className="p-1.5">
        <Input
          type="number"
          min={1}
          className="w-14 h-7 text-center text-sm"
          value={file.quantity || 1}
          onChange={(e) => onUpdate(file.id, { quantity: Math.max(1, parseInt(e.target.value) || 1) })}
        />
      </TableCell>

      {/* Operations */}
      <TableCell className="p-1.5">
        <div className="flex flex-wrap gap-0.5">
          {operations.map((op) => {
            const isSelected = (file.operations || []).includes(op.name);
            return (
              <Badge
                key={op.id}
                variant={isSelected ? 'default' : 'outline'}
                className="cursor-pointer text-[10px] px-1.5 py-0"
                onClick={() => toggleOperation(op.name)}
              >
                {t.parts.operationNames[op.name] || op.name}
              </Badge>
            );
          })}
        </div>
      </TableCell>

      {/* Cost (unit + total stacked) */}
      <TableCell className="p-1.5 text-right">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground font-mono">
            {formatCurrency(file.unitFabricationCost)}
          </span>
          <span className="text-sm font-mono font-semibold">
            {formatCurrency(file.totalFabricationCost)}
          </span>
        </div>
      </TableCell>
    </TableRow>
  );
});
