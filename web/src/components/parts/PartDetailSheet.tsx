'use client';

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useI18n } from '@/lib/i18n';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import PartThumbnail from './PartThumbnail';
import type { DxfFile } from '@/stores/quoteStore';

interface PartDetailSheetProps {
  open: boolean;
  onClose: () => void;
  file: DxfFile | null;
}

/** Format number with locale-aware separators */
function fmt(val: number | undefined | null, decimals = 1): string {
  if (val == null) return '—';
  return val.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Format currency (VND) */
function fmtCurrency(val: number | undefined | null): string {
  if (val == null || val === 0) return '—';
  return val.toLocaleString('vi-VN') + ' VND';
}

/** Label-value row for the detail grid */
function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between items-baseline py-1.5 border-b border-border/50 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-right">{value}</dd>
    </div>
  );
}

export default function PartDetailSheet({ open, onClose, file }: PartDetailSheetProps) {
  const { t } = useI18n();
  if (!file) return null;

  const meta = file.metadata;
  const bb = meta?.boundingBox;

  return (
    <Sheet open={open} onOpenChange={(v: boolean) => !v && onClose()}>
      <SheetContent className="w-[420px] sm:w-[480px] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="truncate pr-6" title={file.name}>
            {file.name}
          </SheetTitle>
        </SheetHeader>

        {/* Large Thumbnail */}
        <div className="flex justify-center py-4">
          {file.partPolygon?.exterior ? (
            <PartThumbnail
              exterior={file.partPolygon.exterior}
              holes={file.partPolygon.holes}
              internalLines={file.partPolygon.internalLines}
              boundingBox={file.partPolygon.boundingBox}
              size={240}
              className="rounded-lg border border-border"
            />
          ) : (
            <div className="w-[240px] h-[240px] bg-muted rounded-lg flex items-center justify-center">
              <span className="text-sm text-muted-foreground">No preview available</span>
            </div>
          )}
        </div>

        {/* Tabs */}
        <Tabs defaultValue="part" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="part">Part</TabsTrigger>
            <TabsTrigger value="cost">Cost</TabsTrigger>
            <TabsTrigger value="tech">Tech</TabsTrigger>
          </TabsList>

          {/* ---- Tab: Part ---- */}
          <TabsContent value="part" className="mt-4">
            <dl className="space-y-0">
              <DetailRow label="File name" value={file.name} />
              {bb && (
                <DetailRow
                  label="Dimensions"
                  value={`${fmt(bb.width)} × ${fmt(bb.height)} mm`}
                />
              )}
              {meta?.area != null && (
                <DetailRow label="Area" value={`${fmt(meta.area)} mm²`} />
              )}
              {meta?.cutLength != null && (
                <DetailRow label="Cut length" value={`${fmt(meta.cutLength)} mm`} />
              )}
              {meta?.pierceCount != null && (
                <DetailRow label="Pierce count" value={meta.pierceCount} />
              )}
              <DetailRow label="Quantity" value={file.quantity} />
              {file.isFromMultiPart && (
                <>
                  <DetailRow
                    label="Split from"
                    value={file.parentFileId ?? '—'}
                  />
                  <DetailRow
                    label="Part #"
                    value={file.partIndex != null ? file.partIndex + 1 : '—'}
                  />
                </>
              )}
            </dl>
          </TabsContent>

          {/* ---- Tab: Cost ---- */}
          <TabsContent value="cost" className="mt-4">
            {file.unitFabricationCost || file.totalFabricationCost ? (
              <dl className="space-y-0">
                <DetailRow
                  label="Unit fabrication cost"
                  value={fmtCurrency(file.unitFabricationCost)}
                />
                <DetailRow
                  label="Total fabrication cost"
                  value={fmtCurrency(file.totalFabricationCost)}
                />
                {file.priceMarkup != null && (
                  <DetailRow
                    label="Price markup"
                    value={`${file.priceMarkup}%`}
                  />
                )}
                {file.material && (
                  <>
                    <DetailRow label="Material" value={file.material.name} />
                    {file.material.grade && (
                      <DetailRow label="Grade" value={file.material.grade} />
                    )}
                    <DetailRow
                      label="Thickness"
                      value={`${file.material.thickness} mm`}
                    />
                    {file.material.pricePerKg != null && (
                      <DetailRow
                        label="Price per kg"
                        value={fmtCurrency(file.material.pricePerKg)}
                      />
                    )}
                  </>
                )}
              </dl>
            ) : (
              <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">
                No cost calculated
              </div>
            )}
          </TabsContent>

          {/* ---- Tab: Tech ---- */}
          <TabsContent value="tech" className="mt-4">
            <dl className="space-y-0">
              <DetailRow
                label="Machine"
                value={file.machine || 'Not assigned'}
              />
              <DetailRow
                label="Material group"
                value={file.materialGroup || 'Not assigned'}
              />
              {file.materialGrade && (
                <DetailRow label="Material grade" value={file.materialGrade} />
              )}
              {file.materialThickness != null && (
                <DetailRow
                  label="Thickness"
                  value={`${file.materialThickness} mm`}
                />
              )}
              {file.material?.density != null && (
                <DetailRow
                  label="Density"
                  value={`${fmt(file.material.density, 0)} kg/m³`}
                />
              )}
              {file.material?.cuttingSpeed != null && (
                <DetailRow
                  label="Cutting speed"
                  value={`${fmt(file.material.cuttingSpeed, 0)} mm/min`}
                />
              )}
              <DetailRow
                label="Operations"
                value={
                  file.operations && file.operations.length > 0
                    ? file.operations.map((op: string) => t.parts.operationNames[op] || op).join(', ')
                    : 'None'
                }
              />
              <DetailRow label="Quantity" value={file.quantity} />
            </dl>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
