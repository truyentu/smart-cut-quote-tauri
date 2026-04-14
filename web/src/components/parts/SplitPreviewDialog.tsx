'use client';

/**
 * Split Preview Dialog
 *
 * Shown when a multi-part DXF is uploaded. Displays detected parts in a grid
 * with thumbnails, dimensions, per-part quantity inputs, and material selection.
 * User can confirm the split or keep the file as a single part.
 *
 * Features:
 * - "Apply All" material selector (3-level cascading: group → grade → thickness)
 * - Per-part material override via "Change" dropdown
 */

import { useState, useEffect, useMemo } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import PartThumbnail from '@/components/parts/PartThumbnail';
import type { PendingSplit } from '@/stores/quoteStore';
import type { Material } from '@/lib/pricing/types';
import { useI18n } from '@/lib/i18n';

// ===== Material Hierarchy Helper =====

// Sentinel for materials with no grade (e.g. "Mild Steel" with grade='')
// Shadcn SelectItem does not allow value="" so we use a placeholder
const NO_GRADE = '__no_grade__';
const toGradeKey = (grade: string) => grade || NO_GRADE;
const fromGradeKey = (key: string) => (key === NO_GRADE ? '' : key);

function buildMaterialHierarchy(materials: Material[]) {
  const groups = new Map<string, Map<string, number[]>>();
  for (const mat of materials) {
    if (!groups.has(mat.name)) groups.set(mat.name, new Map());
    const grades = groups.get(mat.name)!;
    const gradeKey = toGradeKey(mat.grade);
    if (!grades.has(gradeKey)) grades.set(gradeKey, []);
    const thicknesses = grades.get(gradeKey)!;
    if (!thicknesses.includes(mat.thickness)) {
      thicknesses.push(mat.thickness);
      thicknesses.sort((a, b) => a - b);
    }
  }
  return groups;
}

function findMaterial(
  materials: Material[],
  group: string,
  grade: string,
  thickness: number
): Material | null {
  return (
    materials.find(
      (m) => m.name === group && m.grade === fromGradeKey(grade) && m.thickness === thickness
    ) || null
  );
}

function formatMaterialLabel(mat: Material | null, noMaterialText: string): string {
  if (!mat) return noMaterialText;
  const parts = [mat.name];
  if (mat.grade) parts.push(mat.grade);
  parts.push(`${mat.thickness}mm`);
  return parts.join(' ');
}

function gradeDisplayLabel(gradeKey: string, defaultLabel: string = '(default)'): string {
  return gradeKey === NO_GRADE ? defaultLabel : gradeKey;
}

// ===== Props =====

interface SplitPreviewDialogProps {
  open: boolean;
  pendingSplit: PendingSplit | null;
  materials?: Material[];
  onConfirm: (quantities: number[], materials: (Material | null)[]) => void;
  onCancel: () => void;
}

export default function SplitPreviewDialog({
  open,
  pendingSplit,
  materials = [],
  onConfirm,
  onCancel,
}: SplitPreviewDialogProps) {
  const { t } = useI18n();
  const [quantities, setQuantities] = useState<number[]>([]);

  // "Apply All" state
  const [globalGroup, setGlobalGroup] = useState<string>('');
  const [globalGrade, setGlobalGrade] = useState<string>('');
  const [globalThickness, setGlobalThickness] = useState<string>('');

  // Per-part material assignments
  const [partMaterials, setPartMaterials] = useState<(Material | null)[]>([]);

  // Per-part "Change" dropdown open state
  const [editingPart, setEditingPart] = useState<number | null>(null);
  const [partGroup, setPartGroup] = useState<string>('');
  const [partGrade, setPartGrade] = useState<string>('');
  const [partThickness, setPartThickness] = useState<string>('');

  // Build material hierarchy
  const hierarchy = useMemo(() => buildMaterialHierarchy(materials), [materials]);
  const groupNames = useMemo(() => Array.from(hierarchy.keys()).sort(), [hierarchy]);

  // Cascading options for global selector
  const globalGrades = useMemo(() => {
    if (!globalGroup || !hierarchy.has(globalGroup)) return [];
    return Array.from(hierarchy.get(globalGroup)!.keys()).sort();
  }, [hierarchy, globalGroup]);

  const globalThicknesses = useMemo(() => {
    if (!globalGroup || !globalGrade) return [];
    const grades = hierarchy.get(globalGroup);
    if (!grades || !grades.has(globalGrade)) return [];
    return grades.get(globalGrade)!;
  }, [hierarchy, globalGroup, globalGrade]);

  // Cascading options for per-part selector
  const partGrades = useMemo(() => {
    if (!partGroup || !hierarchy.has(partGroup)) return [];
    return Array.from(hierarchy.get(partGroup)!.keys()).sort();
  }, [hierarchy, partGroup]);

  const partThicknesses_ = useMemo(() => {
    if (!partGroup || !partGrade) return [];
    const grades = hierarchy.get(partGroup);
    if (!grades || !grades.has(partGrade)) return [];
    return grades.get(partGrade)!;
  }, [hierarchy, partGroup, partGrade]);

  // Reset state when pendingSplit changes
  useEffect(() => {
    if (pendingSplit) {
      setQuantities(pendingSplit.analysis.parts.map(() => 1));
      setPartMaterials(pendingSplit.analysis.parts.map(() => null));
      setGlobalGroup('');
      setGlobalGrade('');
      setGlobalThickness('');
      setEditingPart(null);
    }
  }, [pendingSplit]);

  // Reset grade/thickness when group changes (global); auto-select if only 1 grade
  useEffect(() => {
    setGlobalGrade('');
    setGlobalThickness('');
  }, [globalGroup]);

  useEffect(() => {
    if (globalGrades.length === 1) {
      setGlobalGrade(globalGrades[0]);
    }
  }, [globalGrades]);

  // Reset thickness when grade changes (global); auto-select if only 1 thickness
  useEffect(() => {
    setGlobalThickness('');
  }, [globalGrade]);

  useEffect(() => {
    if (globalThicknesses.length === 1) {
      setGlobalThickness(String(globalThicknesses[0]));
    }
  }, [globalThicknesses]);

  // Reset part grade/thickness when part group changes; auto-select if only 1
  useEffect(() => {
    setPartGrade('');
    setPartThickness('');
  }, [partGroup]);

  useEffect(() => {
    if (partGrades.length === 1) {
      setPartGrade(partGrades[0]);
    }
  }, [partGrades]);

  useEffect(() => {
    setPartThickness('');
  }, [partGrade]);

  useEffect(() => {
    if (partThicknesses_.length === 1) {
      setPartThickness(String(partThicknesses_[0]));
    }
  }, [partThicknesses_]);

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

  const handleApplyAll = () => {
    const thickness = parseFloat(globalThickness);
    if (!globalGroup || !globalGrade || isNaN(thickness)) return;

    const mat = findMaterial(materials, globalGroup, globalGrade, thickness);
    if (mat) {
      setPartMaterials((prev) => prev.map(() => mat));
    }
  };

  const handlePartMaterialConfirm = (index: number) => {
    const thickness = parseFloat(partThickness);
    if (!partGroup || !partGrade || isNaN(thickness)) {
      setEditingPart(null);
      return;
    }

    const mat = findMaterial(materials, partGroup, partGrade, thickness);
    setPartMaterials((prev) => {
      const next = [...prev];
      next[index] = mat;
      return next;
    });
    setEditingPart(null);
  };

  const handleStartEdit = (index: number) => {
    const current = partMaterials[index];
    if (current) {
      setPartGroup(current.name);
      setPartGrade(toGradeKey(current.grade));
      setPartThickness(String(current.thickness));
    } else {
      setPartGroup('');
      setPartGrade('');
      setPartThickness('');
    }
    setEditingPart(index);
  };

  const handleConfirm = () => {
    onConfirm(quantities, partMaterials);
  };

  const hasMaterials = materials.length > 0;
  const canApplyAll =
    !!globalGroup && !!globalGrade && !!globalThickness;

  return (
    <Dialog open={open} onOpenChange={(isOpen: boolean) => !isOpen && onCancel()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t.splitDialog.title}</DialogTitle>
          <DialogDescription>
            {t.splitDialog.description.replace('{fileName}', fileName).replace('{count}', String(partCount))}
          </DialogDescription>
        </DialogHeader>

        {/* Apply All Material Section */}
        {hasMaterials && (
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
            <span className="text-sm font-medium text-muted-foreground">
              📦 {t.splitDialog.materialApplyAll}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {/* Group */}
              <Select value={globalGroup} onValueChange={setGlobalGroup}>
                <SelectTrigger className="w-[140px] h-8 text-xs">
                  <SelectValue placeholder={t.parts.material} />
                </SelectTrigger>
                <SelectContent>
                  {groupNames.map((g) => (
                    <SelectItem key={g} value={g} className="text-xs">
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Grade */}
              <Select
                value={globalGrade}
                onValueChange={setGlobalGrade}
                disabled={!globalGroup}
              >
                <SelectTrigger className="w-[100px] h-8 text-xs">
                  <SelectValue placeholder={t.parts.grade} />
                </SelectTrigger>
                <SelectContent>
                  {globalGrades.map((g) => (
                    <SelectItem key={g} value={g} className="text-xs">
                      {gradeDisplayLabel(g, t.splitDialog.defaultGrade)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Thickness */}
              <Select
                value={globalThickness}
                onValueChange={setGlobalThickness}
                disabled={!globalGrade}
              >
                <SelectTrigger className="w-[90px] h-8 text-xs">
                  <SelectValue placeholder="mm" />
                </SelectTrigger>
                <SelectContent>
                  {globalThicknesses.map((th) => (
                    <SelectItem key={th} value={String(th)} className="text-xs">
                      {th}mm
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={!canApplyAll}
                onClick={handleApplyAll}
              >
                {t.splitDialog.applyAll}
              </Button>
            </div>
          </div>
        )}

        {/* Part cards grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 py-2">
          {parts.map((part, index) => {
            const w = Math.round(part.boundingBox.width * 10) / 10;
            const h = Math.round(part.boundingBox.height * 10) / 10;
            const mat = partMaterials[index] || null;
            const isEditing = editingPart === index;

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
                  {t.parts.part} {part.partIndex + 1}
                </span>

                {/* Dimensions */}
                <span className="text-xs text-muted-foreground">
                  {w} × {h} mm
                </span>

                {/* Quantity input */}
                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-muted-foreground">{t.splitDialog.qty}:</label>
                  <Input
                    type="number"
                    min={1}
                    value={quantities[index] ?? 1}
                    onChange={(e) => handleQuantityChange(index, e.target.value)}
                    className="w-16 h-8 text-center text-sm"
                  />
                </div>

                {/* Material display & change */}
                {hasMaterials && (
                  <div className="flex flex-col items-center gap-1 w-full">
                    <span
                      className={`text-xs text-center ${
                        mat
                          ? 'text-foreground font-medium'
                          : 'text-muted-foreground italic'
                      }`}
                    >
                      {formatMaterialLabel(mat, t.splitDialog.noMaterial)}
                    </span>

                    {isEditing ? (
                      <div className="flex flex-col gap-1.5 w-full">
                        {/* Per-part Group */}
                        <Select value={partGroup} onValueChange={setPartGroup}>
                          <SelectTrigger className="h-7 text-xs w-full">
                            <SelectValue placeholder={t.parts.material} />
                          </SelectTrigger>
                          <SelectContent>
                            {groupNames.map((g) => (
                              <SelectItem key={g} value={g} className="text-xs">
                                {g}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {/* Per-part Grade */}
                        <Select
                          value={partGrade}
                          onValueChange={setPartGrade}
                          disabled={!partGroup}
                        >
                          <SelectTrigger className="h-7 text-xs w-full">
                            <SelectValue placeholder={t.parts.grade} />
                          </SelectTrigger>
                          <SelectContent>
                            {partGrades.map((g) => (
                              <SelectItem key={g} value={g} className="text-xs">
                                {gradeDisplayLabel(g, t.splitDialog.defaultGrade)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {/* Per-part Thickness */}
                        <Select
                          value={partThickness}
                          onValueChange={setPartThickness}
                          disabled={!partGrade}
                        >
                          <SelectTrigger className="h-7 text-xs w-full">
                            <SelectValue placeholder="mm" />
                          </SelectTrigger>
                          <SelectContent>
                            {partThicknesses_.map((th) => (
                              <SelectItem
                                key={th}
                                value={String(th)}
                                className="text-xs"
                              >
                                {th}mm
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-6 text-xs flex-1"
                            onClick={() => handlePartMaterialConfirm(index)}
                          >
                            OK
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 text-xs flex-1"
                            onClick={() => setEditingPart(null)}
                          >
                            {t.common.cancel}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-xs text-muted-foreground"
                        onClick={() => handleStartEdit(index)}
                      >
                        {t.splitDialog.change} ▾
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onCancel}>
            {t.splitDialog.keepAsSingle}
          </Button>
          <Button onClick={handleConfirm}>
            {t.splitDialog.confirmSplit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
