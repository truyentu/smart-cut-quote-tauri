'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuoteStore } from '@/stores/quoteStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { Calculator, Loader2, Save } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { PartRow } from '@/components/parts/PartRow';
import { CostSummary } from '@/components/parts/CostSummary';
import { EditCostPanel } from '@/components/parts/EditCostPanel';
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

  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [isCalculating, setIsCalculating] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcSuccess, setCalcSuccess] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [showEditCost, setShowEditCost] = useState(false);
  const router = useRouter();
  const saveQuote = useQuoteStore((s) => s.saveQuote);
  const [saving, setSaving] = useState(false);

  // Load materials, machines, operations from Supabase via PostgREST
  useEffect(() => {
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
        const key = `${file.materialGroup}-${file.materialThickness}mm`;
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
          }));

          const config: NestingConfig = {
            stripWidth: 0,
            stripHeight,
            spacing: partSpacing,
            timeLimitSecs: timeLimit,
            mode: 'production',
            useEarlyTermination: true,
            seed: 42,
          };

          const result = await runNesting(dxfFiles, config);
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

        // Price per meter = hourly_rate / (cutting_speed * 60)
        const cutPricePerMeter = hourlyRate > 0 && cuttingSpeed > 0
          ? hourlyRate / (cuttingSpeed * 60)
          : 0;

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
                  Processing...
                </>
              ) : (
                <>
                  <Calculator className="mr-2 h-4 w-4" />
                  Calculate Quote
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
          <AlertDescription>✅ Quote calculated successfully</AlertDescription>
        </Alert>
      )}

      {/* Parts Table */}
      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">
          {files.length === 0 ? (
            <div className="flex items-center justify-center h-64 text-muted-foreground">
              No parts uploaded. Go to Upload to add DXF files.
            </div>
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-320px)]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[180px]">Part Name</TableHead>
                    <TableHead className="w-[100px]">Cut Length</TableHead>
                    <TableHead className="w-[80px]">Qty</TableHead>
                    <TableHead className="w-[160px]">Machine</TableHead>
                    <TableHead className="w-[280px]">Material</TableHead>
                    <TableHead className="w-[180px]">Operations</TableHead>
                    <TableHead className="w-[120px] text-right">Unit Cost</TableHead>
                    <TableHead className="w-[120px] text-right">Total Cost</TableHead>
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
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Summary Footer */}
      <CostSummary
        totalParts={totalParts}
        totalQuantity={totalQuantity}
        totalFabCost={totalFabCost}
        totalMaterialCost={totalMaterialCost}
        materialCostsByType={materialCostsByType}
      />

      {/* Edit Cost Panel */}
      <EditCostPanel open={showEditCost} onClose={() => setShowEditCost(false)} />
    </div>
  );
}
