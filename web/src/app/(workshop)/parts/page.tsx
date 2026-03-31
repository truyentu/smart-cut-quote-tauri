'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuoteStore } from '@/stores/quoteStore';
import type { DxfFile } from '@/stores/quoteStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { ArrowRight, Calculator, Loader2, Save, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { PartRow } from '@/components/parts/PartRow';
import { CostSummary } from '@/components/parts/CostSummary';
import { EditCostPanel } from '@/components/parts/EditCostPanel';
import { useI18n } from '@/lib/i18n';
import SplitPreviewDialog from '@/components/parts/SplitPreviewDialog';
import PartDetailSheet from '@/components/parts/PartDetailSheet';
import { supabase } from '@/lib/supabase/client';
import type { Machine, Operation, Material } from '@/lib/pricing/types';
import { runNesting, initWasm } from '@/lib/wasm/nestingEngine';
import type { DxfFileData, NestingConfig } from '@/lib/wasm/nestingEngine';
import {
  calculateCuttingCost,
  calculatePiercingCost,
  calculateOperationsCost,
  calculateMaterialCost,
} from '@/lib/pricing/calculator';

// Raw material row from Supabase
interface MaterialRow {
  id: string;
  name: string;
  grade: string;
  thickness: number;
  price_per_kg?: number;
  density?: number;
  cutting_speed?: number;
  pierce_cost?: number;
  cut_price_per_meter?: number;
  is_active: boolean;
}

export default function PartsPage() {
  const files = useQuoteStore((s) => s.files);
  const updateFile = useQuoteStore((s) => s.updateFile);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const setNestingResult = useQuoteStore((s) => s.setNestingResult);
  const setBatchedNestingResults = useQuoteStore((s) => s.setBatchedNestingResults);
  const setMaterialCostsByType = useQuoteStore((s) => s.setMaterialCostsByType);
  const addFiles = useQuoteStore((s) => s.addFiles);
  const removeFile = useQuoteStore((s) => s.removeFile);
  const pendingSplit = useQuoteStore((s) => s.pendingSplit);
  const confirmSplit = useQuoteStore((s) => s.confirmSplit);
  const cancelSplit = useQuoteStore((s) => s.cancelSplit);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [isCalculating, setIsCalculating] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcSuccess, setCalcSuccess] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [showEditCost, setShowEditCost] = useState(false);
  const router = useRouter();
  const { t } = useI18n();
  const saveQuote = useQuoteStore((s) => s.saveQuote);
  const [saving, setSaving] = useState(false);
  const [previewFile, setPreviewFile] = useState<DxfFile | null>(null);

  // Load materials, machines, operations from Supabase via PostgREST
  useEffect(() => {
    // DEV MODE: Use mock data
    if (process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true') {
      setMaterials([
        { id: 'mat-1', name: 'Stainless Steel', grade: '304', thickness: 1.5, price_per_kg: 85000, density: 7930, cutting_speed: 3500, pierce_cost: 500, is_active: true },
        { id: 'mat-2', name: 'Stainless Steel', grade: '304', thickness: 2.0, price_per_kg: 85000, density: 7930, cutting_speed: 3000, pierce_cost: 600, is_active: true },
        { id: 'mat-3', name: 'Stainless Steel', grade: '304', thickness: 3.0, price_per_kg: 85000, density: 7930, cutting_speed: 2000, pierce_cost: 800, is_active: true },
        { id: 'mat-4', name: 'Stainless Steel', grade: '201', thickness: 1.5, price_per_kg: 55000, density: 7930, cutting_speed: 3500, pierce_cost: 500, is_active: true },
        { id: 'mat-5', name: 'Mild Steel', grade: '', thickness: 1.6, price_per_kg: 18000, density: 7850, cutting_speed: 4000, pierce_cost: 400, is_active: true },
        { id: 'mat-6', name: 'Mild Steel', grade: '', thickness: 3.0, price_per_kg: 18000, density: 7850, cutting_speed: 2500, pierce_cost: 600, is_active: true },
        { id: 'mat-7', name: 'Mild Steel', grade: '', thickness: 5.0, price_per_kg: 18000, density: 7850, cutting_speed: 1500, pierce_cost: 1000, is_active: true },
        { id: 'mat-8', name: 'Aluminum', grade: '6061', thickness: 2.0, price_per_kg: 75000, density: 2710, cutting_speed: 5000, pierce_cost: 300, is_active: true },
        { id: 'mat-9', name: 'Aluminum', grade: '5052', thickness: 3.0, price_per_kg: 70000, density: 2680, cutting_speed: 4000, pierce_cost: 400, is_active: true },
      ]);
      setMachines([
        { id: 'mach-1', name: 'Fiber Laser 3kW', hourlyRate: 800000 },
        { id: 'mach-2', name: 'Fiber Laser 6kW', hourlyRate: 1200000 },
        { id: 'mach-3', name: 'CO2 Laser', hourlyRate: 500000 },
        { id: 'mach-4', name: 'Plasma CNC', hourlyRate: 350000 },
      ]);
      setOperations([
        { id: 'op-1', name: 'Bending', costType: 'per_unit', cost: 5000, timeMinutes: 2 },
      ]);
      setDataLoading(false);
      return;
    }

    if (!currentWorkshop) {
      setDataLoading(false);
      return;
    }

    const loadData = async () => {
      try {
        setDataLoading(true);
        const workshopId = currentWorkshop.workshop_id;

        const [matsRes, machsRes, opsRes] = await Promise.all([
          supabase
            .from('material_stock')
            .select('*')
            .eq('workshop_id', workshopId)
            .eq('is_active', true),
          supabase
            .from('machines')
            .select('*')
            .eq('workshop_id', workshopId)
            .eq('is_active', true),
          supabase
            .from('operations')
            .select('*')
            .eq('workshop_id', workshopId)
            .eq('is_active', true),
        ]);

        if (matsRes.error) throw matsRes.error;
        if (machsRes.error) throw machsRes.error;
        if (opsRes.error) throw opsRes.error;

        setMaterials((matsRes.data ?? []) as MaterialRow[]);
        setMachines(
          (machsRes.data ?? []).map((m: Record<string, unknown>) => ({
            id: String(m.id ?? ''),
            name: String(m.name ?? ''),
            hourlyRate: Number(m.hourly_rate ?? 0),
            maxThickness: m.max_thickness != null ? Number(m.max_thickness) : undefined,
          }))
        );
        setOperations(
          (opsRes.data ?? []).map((o: Record<string, unknown>) => ({
            id: String(o.id ?? ''),
            name: String(o.name ?? ''),
            costType: (o.cost_type as Operation['costType']) ?? 'per_unit',
            cost: Number(o.cost ?? 0),
            timeMinutes: o.time_minutes != null ? Number(o.time_minutes) : undefined,
          }))
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to load data';
        console.error('Failed to load data:', err);
        setCalcError(`Failed to load materials/machines: ${message}`);
      } finally {
        setDataLoading(false);
      }
    };
    loadData();
  }, [currentWorkshop]);

  // File upload handlers
  const handleFileUpload = useCallback(async (fileList: FileList | File[]) => {
    const dxfFiles = Array.from(fileList).filter(
      (f) => f.name.toLowerCase().endsWith('.dxf')
    );
    if (dxfFiles.length === 0) {
      setCalcError('Please select DXF files');
      return;
    }
    setCalcError(null);
    await addFiles(dxfFiles);
  }, [addFiles]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    handleFileUpload(e.dataTransfer.files);
  }, [handleFileUpload]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Convert MaterialRow[] to Material[] for SplitPreviewDialog
  const materialsAsPricingType = useMemo((): Material[] => {
    return materials.map((m) => ({
      id: m.id,
      name: m.name,
      grade: m.grade,
      thickness: m.thickness,
      pricePerKg: m.price_per_kg || 0,
      density: m.density || 7850,
      cuttingSpeed: m.cutting_speed,
      pierceCost: m.pierce_cost,
      cutPricePerMeter: m.cut_price_per_meter,
    }));
  }, [materials]);

  // Material selector helpers
  const getMaterialGroups = useMemo(() => {
    return Array.from(new Set(materials.map((m) => m.name))).sort();
  }, [materials]);

  const getMaterialGrades = useCallback((group: string) => {
    return Array.from(new Set(
      materials.filter((m) => m.name === group).map((m) => m.grade)
    )).sort();
  }, [materials]);

  const getMaterialThicknesses = useCallback((group: string, grade: string) => {
    return materials
      .filter((m) => m.name === group && m.grade === grade)
      .map((m) => m.thickness)
      .sort((a, b) => a - b);
  }, [materials]);

  const getMaterialSpec = useCallback((group: string, grade: string, thickness: number) => {
    return materials.find(
      (m) => m.name === group && m.grade === grade && m.thickness === thickness
    ) || null;
  }, [materials]);

  // Handle file updates
  const handleFileUpdate = useCallback((fileId: string, updates: Record<string, unknown>) => {
    updateFile(fileId, updates);
  }, [updateFile]);

  // Calculate Quote (nesting + costs)
  const handleCalculateQuote = async () => {
    setIsCalculating(true);
    setCalcError(null);
    setCalcSuccess(false);

    try {
      // 1. Filter valid files with material assigned
      const validFiles = files.filter(
        (f) => f.status !== 'error' && f.materialGroup && f.materialThickness
      );
      if (validFiles.length === 0) {
        throw new Error('No valid files with material assigned. Please assign materials first.');
      }

      // 2. Load nesting settings from workshop_settings
      let stripHeight = 6000;
      let partSpacing = 5;
      let timeLimit = 60;

      if (currentWorkshop) {
        const { data: settings } = await supabase
          .from('workshop_settings')
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .in('key', ['nesting_strip_height', 'nesting_part_spacing', 'nesting_time_limit']);

        if (settings) {
          for (const s of settings as { key: string; value: string }[]) {
            if (s.key === 'nesting_strip_height') stripHeight = parseFloat(s.value) || 6000;
            if (s.key === 'nesting_part_spacing') partSpacing = parseFloat(s.value) || 5;
            if (s.key === 'nesting_time_limit') timeLimit = parseFloat(s.value) || 60;
          }
        }
      }

      // 3. Group files by materialGroup + thickness
      const batches = new Map<
        string,
        { materialGroup: string; grade: string; thickness: number; files: typeof validFiles }
      >();

      for (const file of validFiles) {
        const key = `${file.materialGroup}-${file.materialGrade || ''}-${file.materialThickness}mm`;
        if (!batches.has(key)) {
          batches.set(key, {
            materialGroup: file.materialGroup!,
            grade: file.materialGrade || '',
            thickness: file.materialThickness!,
            files: [],
          });
        }
        batches.get(key)!.files.push(file);
      }

      console.log(`Batching: ${batches.size} batch(es) from ${validFiles.length} files`);
      for (const [key, batch] of batches) {
        console.log(`  Batch "${key}": ${batch.files.length} files → [${batch.files.map(f => `${f.name}(qty:${f.quantity})`).join(', ')}]`);
      }

      // 4. Initialize WASM
      await initWasm();

      // 5. Run nesting per batch
      const batchedResults: Record<string, any> = {};
      let bestBatchKey = '';
      let bestUtilization = -1;

      for (const [batchKey, batch] of batches) {
        try {
          console.log(`Nesting batch "${batchKey}": ${batch.files.length} files`);

          const dxfFiles: DxfFileData[] = batch.files.map((f) => ({
            id: f.id,
            name: f.name,
            content: f.content,
            quantity: f.quantity,
            partPolygon: f.partPolygon ? {
              exterior: f.partPolygon.exterior,
              holes: f.partPolygon.holes,
            } : undefined,
          }));

          console.log(`🔍 Batch "${batchKey}" sending ${dxfFiles.length} DXF files to WASM:`,
            dxfFiles.map(f => ({ id: f.id, name: f.name, qty: f.quantity, contentLen: f.content?.length || 0, contentStart: f.content?.substring(0, 80) }))
          );

          const config: NestingConfig = {
            stripWidth: 0,
            stripHeight,
            spacing: partSpacing,
            timeLimitSecs: Math.min(timeLimit, 15), // Cap per-batch to 15s for fast quoting
            mode: 'quick',
            useEarlyTermination: true,
            seed: 42,
          };

          const result = await runNesting(dxfFiles, config);
          console.log(`✅ Batch "${batchKey}" result: ${result.placements.length} placements, ${(result.utilization * 100).toFixed(1)}% util, SVG length: ${result.svg?.length || 0}`);
          batchedResults[batchKey] = result;

          if (result.utilization > bestUtilization) {
            bestUtilization = result.utilization;
            bestBatchKey = batchKey;
          }

          console.log(`Batch "${batchKey}": ${(result.utilization * 100).toFixed(1)}% utilization`);
        } catch (err) {
          console.error(`Batch "${batchKey}" failed:`, err);
        }
      }

      if (Object.keys(batchedResults).length === 0) {
        throw new Error('All nesting batches failed. Check DXF files and try again.');
      }

      // 6. Store nesting results
      setBatchedNestingResults(batchedResults);
      if (bestBatchKey && batchedResults[bestBatchKey]) {
        setNestingResult(batchedResults[bestBatchKey]);
      }

      // 7. Load markup settings
      let priceMarkup = 20;
      let materialMarkup = 0;

      if (currentWorkshop) {
        const { data: markupSettings } = await supabase
          .from('workshop_settings')
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .in('key', ['default_price_markup', 'default_material_markup']);

        if (markupSettings) {
          for (const s of markupSettings as { key: string; value: string }[]) {
            if (s.key === 'default_price_markup') priceMarkup = parseFloat(s.value) || 20;
            if (s.key === 'default_material_markup') materialMarkup = parseFloat(s.value) || 0;
          }
        }
      }

      // 8. Calculate fabrication costs per file
      for (const file of validFiles) {
        if (!file.metadata) continue;

        const machine = machines.find((m) => m.id === file.machine || m.name === file.machine);
        const hourlyRate = machine?.hourlyRate || 0;

        const matSpec = getMaterialSpec(
          file.materialGroup || '',
          file.materialGrade || '',
          file.materialThickness || 0
        );
        const cuttingSpeed = matSpec?.cutting_speed || 2000;

        // Price per meter: 1) Machine-based calculation, 2) Material's cut_price_per_meter from DB
        let cutPricePerMeter = 0;
        if (hourlyRate > 0 && cuttingSpeed > 0) {
          cutPricePerMeter = hourlyRate / (cuttingSpeed * 60);
        } else if (matSpec?.cut_price_per_meter && matSpec.cut_price_per_meter > 0) {
          cutPricePerMeter = matSpec.cut_price_per_meter;
        }

        const cuttingCost = calculateCuttingCost(
          file.metadata.cutLength,
          cutPricePerMeter,
          file.quantity
        );

        const pierceCost = matSpec?.pierce_cost || 0;
        const piercingCost = calculatePiercingCost(
          file.metadata.pierceCount,
          pierceCost,
          file.quantity
        );

        const operationsCost = file.operations
          ? calculateOperationsCost(file.operations, operations, {
              quantity: file.quantity,
              area: file.metadata.area,
              length: file.metadata.cutLength,
              count: file.metadata.pierceCount,
              hourlyRate,
            })
          : 0;

        const subtotal = cuttingCost + piercingCost + operationsCost;
        const fileMarkup = file.priceMarkup ?? priceMarkup;
        const totalFabCost = subtotal * (1 + fileMarkup / 100);
        const unitFabCost = file.quantity > 0 ? totalFabCost / file.quantity : 0;

        updateFile(file.id, {
          unitFabricationCost: Math.round(unitFabCost * 100) / 100,
          totalFabricationCost: Math.round(totalFabCost * 100) / 100,
        });
      }

      // 9. Calculate material costs per batch
      const materialMarkupMultiplier = 1 + materialMarkup / 100;
      const updatedMaterialCosts: typeof materialCostsByType = [];

      for (const [batchKey, batch] of batches) {
        const nestResult = batchedResults[batchKey];
        if (!nestResult) continue;

        const matSpec = getMaterialSpec(batch.materialGroup, batch.grade, batch.thickness);
        if (!matSpec) continue;

        const mat: Material = {
          id: matSpec.id,
          name: matSpec.name,
          grade: matSpec.grade,
          thickness: matSpec.thickness,
          pricePerKg: matSpec.price_per_kg || 0,
          density: matSpec.density || 7850,
        };

        const baseMaterialCost = calculateMaterialCost(
          nestResult.stripWidth,
          nestResult.stripHeight,
          mat,
          1
        );

        const totalMatCost = baseMaterialCost * materialMarkupMultiplier;
        const stripArea = (nestResult.stripWidth * nestResult.stripHeight) / 1_000_000;

        updatedMaterialCosts.push({
          materialGroup: batch.materialGroup,
          grade: batch.grade,
          thickness: batch.thickness,
          area: Math.round(stripArea * 100) / 100,
          totalCost: Math.round(totalMatCost * 100) / 100,
        });
      }

      setMaterialCostsByType(updatedMaterialCosts);

      // 10. Success
      setCalcSuccess(true);
      setTimeout(() => setCalcSuccess(false), 5000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Calculation failed';
      console.error('Calculate Quote error:', err);
      setCalcError(message);
    } finally {
      setIsCalculating(false);
    }
  };

  // Save as Quote
  const handleSaveQuote = async () => {
    if (!currentWorkshop) {
      setCalcError('No workshop selected');
      return;
    }

    setSaving(true);
    setCalcError(null);

    try {
      const result = await saveQuote(currentWorkshop.workshop_id);
      router.push(`/quotes/${result.id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save quote';
      setCalcError(message);
    } finally {
      setSaving(false);
    }
  };

  // Summary calculations
  const totalParts = files.length;
  const totalQuantity = files.reduce((sum, f) => sum + (f.quantity || 0), 0);
  const totalFabCost = files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);
  const totalMaterialCost = materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0);

  if (dataLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 h-full">
      {/* Header */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between py-3">
          <CardTitle className="text-lg">Part Library</CardTitle>
          <div className="flex gap-2">
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".dxf"
              multiple
              className="hidden"
              onChange={(e) => e.target.files && handleFileUpload(e.target.files)}
            />
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="mr-2 h-4 w-4" />
              Upload DXF
            </Button>
            <Button
              variant="outline"
              onClick={handleSaveQuote}
              disabled={saving || files.every((f) => !f.totalFabricationCost)}
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-4 w-4" />
                  Save as Quote
                </>
              )}
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowEditCost(true)}
              disabled={files.every((f) => !f.totalFabricationCost)}
            >
              Edit Cost
            </Button>
            <Button
              onClick={handleCalculateQuote}
              disabled={isCalculating || files.length === 0}
            >
              {isCalculating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t.parts.calculating}
                </>
              ) : (
                <>
                  <Calculator className="mr-2 h-4 w-4" />
                  {t.parts.calculateQuote}
                </>
              )}
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Messages */}
      {calcError && (
        <Alert variant="destructive">
          <AlertDescription>{calcError}</AlertDescription>
        </Alert>
      )}
      {calcSuccess && (
        <Alert>
          <AlertDescription>✅ {t.parts.quoteSuccess}</AlertDescription>
        </Alert>
      )}

      {/* Parts Table */}
      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">
          {files.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center h-64 text-muted-foreground border-2 border-dashed border-muted rounded-lg m-4 cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-10 w-10 mb-3 text-muted-foreground/50" />
              <p className="font-medium">{t.parts.uploadHint}</p>
              <p className="text-sm mt-1">{t.parts.uploadSub}</p>
            </div>
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-320px)]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[200px]">{t.parts.part}</TableHead>
                    <TableHead className="min-w-[180px]">{t.parts.materialMachine}</TableHead>
                    <TableHead className="w-[60px]">{t.parts.qty}</TableHead>
                    <TableHead className="min-w-[140px]">{t.parts.operations}</TableHead>
                    <TableHead className="w-[100px] text-right">{t.parts.cost}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {files.map((file) => (
                    <PartRow
                      key={file.id}
                      file={file}
                      machines={machines}
                      materialGroups={getMaterialGroups}
                      getMaterialGrades={getMaterialGrades}
                      getMaterialThicknesses={getMaterialThicknesses}
                      getMaterialSpec={getMaterialSpec}
                      operations={operations}
                      onUpdate={handleFileUpdate}
                      onPreview={(f) => setPreviewFile(f)}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Summary Footer */}
      <div className="flex items-center justify-between">
        <CostSummary
          totalParts={totalParts}
          totalQuantity={totalQuantity}
          totalFabCost={totalFabCost}
          totalMaterialCost={totalMaterialCost}
          materialCostsByType={materialCostsByType}
        />
        <Button
          onClick={() => router.push('/summary')}
          disabled={files.every((f) => !f.totalFabricationCost)}
        >
          {t.summary.proceedToSummary}
          <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </div>

      {/* Edit Cost Panel */}
      <EditCostPanel open={showEditCost} onClose={() => setShowEditCost(false)} />

      {/* Split Preview Dialog */}
      <SplitPreviewDialog
        open={!!pendingSplit}
        pendingSplit={pendingSplit}
        materials={materialsAsPricingType}
        onConfirm={confirmSplit}
        onCancel={cancelSplit}
      />

      {/* Part Detail Sheet */}
      <PartDetailSheet
        open={!!previewFile}
        onClose={() => setPreviewFile(null)}
        file={previewFile}
      />
    </div>
  );
}
