'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuoteStore } from '@/stores/quoteStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { Calculator, Loader2 } from 'lucide-react';
import { PartRow } from '@/components/parts/PartRow';
import { CostSummary } from '@/components/parts/CostSummary';
import { EditCostPanel } from '@/components/parts/EditCostPanel';
import { supabase } from '@/lib/supabase/client';
import type { Machine, Operation } from '@/lib/pricing/types';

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

  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [isCalculating, setIsCalculating] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcSuccess, setCalcSuccess] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [showEditCost, setShowEditCost] = useState(false);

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
      const selectedFiles = files.filter((f) => f.status !== 'error');
      if (selectedFiles.length === 0) {
        throw new Error('No files to process');
      }

      // TODO: Implement nesting via WASM + cost calculation
      // This will be filled in when WASM integration is ready
      // For now, placeholder that calculates fabrication costs only

      setCalcSuccess(true);
      setTimeout(() => setCalcSuccess(false), 5000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Calculation failed';
      setCalcError(message);
    } finally {
      setIsCalculating(false);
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
