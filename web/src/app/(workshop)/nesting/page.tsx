'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useQuoteStore } from '@/stores/quoteStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { Play, Save, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { runNesting, initWasm } from '@/lib/wasm/nestingEngine';
import type { DxfFileData, NestingConfig } from '@/lib/wasm/nestingEngine';
import type { MaterialCostByType, NestingResult } from '@/stores/quoteStore';
import { BatchCard } from '@/components/nesting/BatchCard';
import { MultiBinViewer } from '@/components/nesting/MultiBinViewer';
import type { Bin } from '@/components/nesting/MultiBinViewer';

export default function NestingPage() {
  const files = useQuoteStore((s) => s.files);
  const nestingResult = useQuoteStore((s) => s.nestingResult);
  const setNestingResult = useQuoteStore((s) => s.setNestingResult);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const setMaterialCostsByType = useQuoteStore((s) => s.setMaterialCostsByType);
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const batchedNestingResults = useQuoteStore((s) => s.batchedNestingResults);
  const setBatchedNestingResults = useQuoteStore((s) => s.setBatchedNestingResults);

  // Batch selection
  const batchKeys = useMemo(
    () => (batchedNestingResults ? Object.keys(batchedNestingResults) : []),
    [batchedNestingResults]
  );
  const [selectedBatchKey, setSelectedBatchKey] = useState<string | null>(null);

  // Determine which nesting result to display: selected batch or global
  const activeResult: NestingResult | null = useMemo(() => {
    if (selectedBatchKey && batchedNestingResults?.[selectedBatchKey]) {
      return batchedNestingResults[selectedBatchKey];
    }
    return nestingResult;
  }, [selectedBatchKey, batchedNestingResults, nestingResult]);

  // Auto-select first batch when batchedNestingResults changes
  useEffect(() => {
    if (batchKeys.length > 0 && !selectedBatchKey) {
      setSelectedBatchKey(batchKeys[0]);
    }
  }, [batchKeys, selectedBatchKey]);

  // Nesting parameters
  const [stripHeight, setStripHeight] = useState(6000);
  const [partSpacing, setPartSpacing] = useState(5);
  const [timeLimit, setTimeLimit] = useState(60);
  const [nestingMode, setNestingMode] = useState<'quick' | 'production'>('quick');

  // UI state
  const [isNesting, setIsNesting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLibraryResult, setHasLibraryResult] = useState(false);

  // Before/after cost comparison
  const [previousCosts, setPreviousCosts] = useState<MaterialCostByType[]>([]);

  // Check if nesting result already loaded from Part Library
  useEffect(() => {
    if (nestingResult && nestingResult.svg) {
      setHasLibraryResult(true);
      console.log(
        `Nesting result loaded from Part Library: ${(nestingResult.utilization * 100).toFixed(1)}% utilization`
      );
    }
  }, [nestingResult]);

  // Load nesting settings from workshop_settings (Supabase or localStorage in dev mode)
  useEffect(() => {
    const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';

    const loadSettings = async () => {
      try {
        // Dev mode: read from localStorage (same key as GeneralSettings)
        if (isDevMode) {
          const saved = localStorage.getItem('dev_workshop_settings');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.nesting_strip_height) setStripHeight(Number(parsed.nesting_strip_height));
            if (parsed.nesting_part_spacing) setPartSpacing(Number(parsed.nesting_part_spacing));
            if (parsed.nesting_time_limit) setTimeLimit(Number(parsed.nesting_time_limit));
          }
          return;
        }

        if (!currentWorkshop) return;

        const { data } = await (supabase
          .from('workshop_settings' as never)
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .in('key', [
            'nesting_strip_height',
            'nesting_part_spacing',
            'nesting_time_limit',
          ]) as unknown as Promise<{
          data: { key: string; value: string }[] | null;
        }>);

        if (data) {
          for (const row of data) {
            if (row.key === 'nesting_strip_height')
              setStripHeight(parseFloat(row.value) || 6000);
            if (row.key === 'nesting_part_spacing')
              setPartSpacing(parseFloat(row.value) || 5);
            if (row.key === 'nesting_time_limit')
              setTimeLimit(parseFloat(row.value) || 60);
          }
        }
      } catch (err) {
        console.error('Failed to load nesting settings:', err);
      }
    };

    loadSettings();
  }, [currentWorkshop]);

  // Run nesting - batched by material+thickness (same as Parts page)
  const handleRunNesting = async () => {
    setIsNesting(true);
    setError(null);

    try {
      const validFiles = files.filter((f) => f.status !== 'error' && f.content);
      if (validFiles.length === 0) {
        throw new Error('No valid files to nest');
      }

      // Initialize WASM
      await initWasm();

      // Group files by materialGroup + thickness
      const batches = new Map<
        string,
        { materialGroup: string; grade: string; thickness: number; files: typeof validFiles }
      >();

      for (const file of validFiles) {
        const matGroup = file.materialGroup || 'Unknown';
        const matThickness = file.materialThickness || 0;
        const matGrade = file.materialGrade || '';
        const key = `${matGroup}-${matGrade}-${matThickness}mm`;
        if (!batches.has(key)) {
          batches.set(key, {
            materialGroup: matGroup,
            grade: matGrade,
            thickness: matThickness,
            files: [],
          });
        }
        batches.get(key)!.files.push(file);
      }

      console.log(`Nesting: ${batches.size} batch(es) from ${validFiles.length} files`);

      // Run nesting per batch
      const newBatchedResults: Record<string, NestingResult> = {};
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

          const config: NestingConfig = {
            stripWidth: 0,
            stripHeight,
            spacing: partSpacing,
            timeLimitSecs: timeLimit,
            mode: nestingMode,
            useEarlyTermination: true,
            seed: 42,
          };

          const result = await runNesting(dxfFiles, config);
          newBatchedResults[batchKey] = result;

          if (result.utilization > bestUtilization) {
            bestUtilization = result.utilization;
            bestBatchKey = batchKey;
          }

          console.log(`Batch "${batchKey}": ${(result.utilization * 100).toFixed(1)}% utilization`);
        } catch (err) {
          console.error(`Batch "${batchKey}" failed:`, err);
        }
      }

      if (Object.keys(newBatchedResults).length === 0) {
        throw new Error('All nesting batches failed');
      }

      // Store results
      setBatchedNestingResults(newBatchedResults);
      if (bestBatchKey && newBatchedResults[bestBatchKey]) {
        setNestingResult(newBatchedResults[bestBatchKey]);
      }
      setSelectedBatchKey(Object.keys(newBatchedResults)[0]);
      setHasLibraryResult(false);

      console.log(`Nesting complete: ${Object.keys(newBatchedResults).length} batches`);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Nesting failed';
      console.error('Nesting error:', err);
      setError(message);
    } finally {
      setIsNesting(false);
    }
  };

  // Apply to Quote - sync material costs back to store
  const handleApplyToQuote = async () => {
    if (!nestingResult) return;
    setApplying(true);

    // Capture current costs for before/after comparison
    setPreviousCosts([...materialCostsByType]);

    try {
      // Load markup setting
      let materialMarkup = 0;
      if (currentWorkshop) {
        const { data } = await (supabase
          .from('workshop_settings' as never)
          .select('value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .eq('key', 'default_material_markup')
          .single() as unknown as Promise<{
          data: { value: string } | null;
        }>);
        if (data) materialMarkup = parseFloat(data.value) || 0;
      }
      const markupMultiplier = 1 + materialMarkup / 100;

      // Group files by material + thickness
      const materialGroups = new Map<
        string,
        { materialGroup: string; grade: string; thickness: number; files: typeof files }
      >();
      for (const file of files) {
        const matGroup = file.materialGroup || 'Unknown';
        const matThickness = file.materialThickness || 0;
        const matGrade = file.materialGrade || '';
        const key = `${matGroup}-${matGrade}-${matThickness}mm`;
        if (!materialGroups.has(key)) {
          materialGroups.set(key, {
            materialGroup: matGroup,
            grade: matGrade,
            thickness: matThickness,
            files: [],
          });
        }
        materialGroups.get(key)!.files.push(file);
      }

      // Load material stock for cost calculation
      const updatedCosts: typeof materialCostsByType = [];

      if (currentWorkshop) {
        interface MaterialStockRow {
          name: string;
          grade: string;
          thickness: number;
          price_per_kg: number;
          density: number;
        }

        const { data: materials } = await (supabase
          .from('workshop_material_stock' as never)
          .select('*')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .eq('is_active', true) as unknown as Promise<{
          data: MaterialStockRow[] | null;
        }>);

        for (const [, group] of materialGroups) {
          const mat = materials?.find(
            (m) =>
              m.name === group.materialGroup &&
              m.grade === group.grade &&
              m.thickness === group.thickness
          );
          if (!mat) continue;

          const stripArea =
            (nestingResult.stripWidth * nestingResult.stripHeight) / 1_000_000; // m²
          const volume = stripArea * (group.thickness / 1000); // m³
          const density = mat.density ?? 7850;
          const pricePerKg = mat.price_per_kg ?? 0;
          const weight = volume * density; // kg
          const baseCost = weight * pricePerKg;
          const totalCost = baseCost * markupMultiplier;

          updatedCosts.push({
            materialGroup: group.materialGroup,
            grade: mat.grade ?? '',
            thickness: group.thickness,
            area: Math.round(stripArea * 100) / 100,
            totalCost: Math.round(totalCost * 100) / 100,
          });
        }
      }

      setMaterialCostsByType(updatedCosts);
      toast.success('Nesting result applied to quote successfully');
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to apply nesting result';
      console.error('Failed to apply to quote:', err);
      setError(message);
    } finally {
      setApplying(false);
    }
  };

  // Derive itemsPlaced from placements array
  const itemsPlaced = activeResult?.placements?.length ?? 0;

  // Build SVG data URI from inline SVG string
  const svgDataUrl = activeResult?.svg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeResult.svg)}`
    : null;

  // Build multi-bin data if available
  const multiBins: Bin[] | null = useMemo(() => {
    if (!activeResult?.multiBinResult?.bins) return null;
    return activeResult.multiBinResult.bins.map((bin) => ({
      binIndex: bin.binIndex,
      utilization: bin.utilization,
      itemsPlaced: bin.placedItems?.length ?? 0,
      width: bin.maxWidth,
      height: bin.height,
      svgString: undefined, // Per-bin SVG not yet generated
    }));
  }, [activeResult]);

  // Helper to parse batchKey "MaterialGroup-Grade-Xmm" for cards
  const parseBatchKey = (key: string) => {
    const match = key.match(/^(.+?)-(.+?)-(\d+(?:\.\d+)?)mm$/);
    if (match) return { materialGroup: match[1], grade: match[2], thickness: parseFloat(match[3]) };
    return { materialGroup: key, grade: '', thickness: 0 };
  };

  return (
    <div className="flex gap-4 p-4 h-[calc(100vh-56px)]">
      {/* Left Panel - Parameters */}
      <div className="w-[300px] flex flex-col gap-3 shrink-0">
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm">Nesting Parameters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Strip Height (mm)</Label>
              <Input
                type="number"
                value={stripHeight}
                onChange={(e) => setStripHeight(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Part Spacing (mm)</Label>
              <Input
                type="number"
                value={partSpacing}
                onChange={(e) => setPartSpacing(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Time Limit (s)</Label>
              <Input
                type="number"
                value={timeLimit}
                onChange={(e) => setTimeLimit(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Mode</Label>
              <Select
                value={nestingMode}
                onValueChange={(val: string) =>
                  setNestingMode(val as 'quick' | 'production')
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="quick">Quick</SelectItem>
                  <SelectItem value="production">Production</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              className="w-full"
              onClick={handleRunNesting}
              disabled={isNesting || files.length === 0}
            >
              {isNesting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Nesting...
                </>
              ) : hasLibraryResult ? (
                <>
                  <RefreshCw className="mr-2 h-4 w-4" /> Recalculate
                </>
              ) : (
                <>
                  <Play className="mr-2 h-4 w-4" /> Run Nesting
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {/* Files List */}
        <Card className="flex-1 overflow-auto">
          <CardHeader className="py-3">
            <CardTitle className="text-sm">Files ({files.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {files.map((file) => (
              <div
                key={file.id}
                className="text-xs py-1 border-b last:border-0 flex justify-between"
              >
                <span className="truncate">{file.name}</span>
                <Badge variant="outline" className="text-[10px] ml-1">
                  &times;{file.quantity}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Apply to Quote section */}
        {nestingResult && (
          <Card>
            <CardHeader className="py-3">
              <CardTitle className="text-sm">Cost Impact</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {/* Current material costs with before/after comparison */}
              {materialCostsByType.length > 0 && (
                <div className="space-y-1 p-2 bg-muted rounded text-xs">
                  {materialCostsByType.map((mc, idx) => {
                    const prev = previousCosts.find(
                      (p) =>
                        p.materialGroup === mc.materialGroup &&
                        p.thickness === mc.thickness
                    );
                    const delta = prev ? mc.totalCost - prev.totalCost : 0;
                    return (
                      <div key={idx} className="flex justify-between">
                        <span>
                          {mc.materialGroup} {mc.thickness}mm
                        </span>
                        <span
                          className={`font-mono ${
                            delta < 0
                              ? 'text-green-600'
                              : delta > 0
                                ? 'text-red-600'
                                : ''
                          }`}
                        >
                          {mc.totalCost.toLocaleString('vi-VN')} ₫
                          {delta !== 0 &&
                            ` (${delta > 0 ? '+' : ''}${delta.toLocaleString('vi-VN')})`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <Button
                variant="default"
                className="w-full bg-green-600 hover:bg-green-700"
                onClick={handleApplyToQuote}
                disabled={applying || !nestingResult}
              >
                {applying ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />{' '}
                    Applying...
                  </>
                ) : (
                  <>
                    <Save className="mr-2 h-4 w-4" /> Apply to Quote
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Right Panel - SVG Viewer */}
      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-4 h-full flex flex-col">
          {error && (
            <Alert variant="destructive" className="mb-2">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {hasLibraryResult && activeResult && (
            <Alert className="mb-2">
              <AlertDescription className="text-sm">
                Loaded from Part Library (
                {(activeResult.utilization * 100).toFixed(1)}% utilization).
                You can recalculate with different parameters.
              </AlertDescription>
            </Alert>
          )}

          {/* Batch Cards Grid - only when multiple batches exist */}
          {batchKeys.length > 1 && batchedNestingResults && (
            <div className="mb-3">
              <div className="text-xs text-muted-foreground mb-1.5">
                Material Groups ({batchKeys.length})
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {batchKeys.map((key) => {
                  const result = batchedNestingResults[key];
                  const { materialGroup, grade, thickness } = parseBatchKey(key);
                  const matCost = materialCostsByType.find(
                    (mc) =>
                      mc.materialGroup === materialGroup &&
                      mc.grade === grade &&
                      mc.thickness === thickness
                  );
                  return (
                    <BatchCard
                      key={key}
                      batchKey={key}
                      materialGroup={materialGroup}
                      grade={grade}
                      thickness={thickness}
                      utilization={result.utilization}
                      itemsPlaced={result.placements?.length ?? 0}
                      isActive={selectedBatchKey === key}
                      onClick={() => setSelectedBatchKey(key)}
                      svgString={result.svg}
                      materialCost={matCost?.totalCost}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Utilization + Stats chips */}
          {activeResult && (
            <div className="flex gap-2 mb-3 flex-wrap">
              <Badge
                variant={
                  activeResult.utilization > 0.8 ? 'default' : 'secondary'
                }
              >
                Utilization: {(activeResult.utilization * 100).toFixed(1)}%
              </Badge>
              <Badge variant="outline">Items: {itemsPlaced}</Badge>
              <Badge variant="outline">
                {activeResult.stripWidth?.toFixed(0)} &times;{' '}
                {activeResult.stripHeight?.toFixed(0)} mm
              </Badge>
              {activeResult.multiBinResult && (
                <Badge variant="outline">
                  {activeResult.multiBinResult.totalSheets} sheet
                  {activeResult.multiBinResult.totalSheets !== 1 ? 's' : ''}
                </Badge>
              )}
            </div>
          )}

          {/* SVG Display — MultiBinViewer or single SVG */}
          <div className="flex-1 min-h-0">
            {multiBins && multiBins.length > 1 && activeResult?.multiBinResult ? (
              <MultiBinViewer
                bins={multiBins}
                totalSheets={activeResult.multiBinResult.totalSheets}
                overallUtilization={activeResult.multiBinResult.overallUtilization}
              />
            ) : (
              <div className="h-full border rounded bg-white flex items-center justify-center overflow-auto">
                {svgDataUrl ? (
                  <img
                    src={svgDataUrl}
                    alt="Nesting visualization"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <div className="text-muted-foreground text-sm text-center px-4">
                    {files.length === 0
                      ? 'No parts uploaded. Go to Part Library first.'
                      : 'Click "Run Nesting" or use "Calculate Quote" in Part Library to generate nesting visualization.'}
                  </div>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
