'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { useI18n } from '@/lib/i18n';
import { Loader2 } from 'lucide-react';

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const LS_KEY = 'dev_materials';

interface MaterialRow {
  id: string;
  name: string;
  grade: string;
  thickness: number;
  cutting_speed: number | null;
  pierce_time: number | null;
  pierce_cost: number | null;
  cut_price_per_meter: number | null;
}

export function CuttingPricesSettings() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();

  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [editingCell, setEditingCell] = useState<{ id: string; field: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-dismiss alerts
  useEffect(() => {
    if (successMsg) {
      const timer = setTimeout(() => setSuccessMsg(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [successMsg]);

  useEffect(() => {
    if (errorMsg) {
      const timer = setTimeout(() => setErrorMsg(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [errorMsg]);

  // Focus input when editing starts
  useEffect(() => {
    if (editingCell && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingCell]);

  // Derive unique material names for tabs
  const materialNames = useMemo(() => {
    const names = new Set(materials.map((m) => m.name));
    return Array.from(names).sort();
  }, [materials]);

  // Filter + sort materials
  const filteredMaterials = useMemo(() => {
    const filtered = activeTab === 'all' ? materials : materials.filter((m) => m.name === activeTab);
    return filtered.sort((a, b) => {
      if (a.name !== b.name) return a.name.localeCompare(b.name);
      if (a.grade !== b.grade) return a.grade.localeCompare(b.grade);
      return a.thickness - b.thickness;
    });
  }, [materials, activeTab]);

  // Load materials (only cutting-related fields)
  useEffect(() => {
    if (!currentWorkshop) return;

    const loadMaterials = async () => {
      try {
        if (isDevMode) {
          const saved = localStorage.getItem(LS_KEY);
          if (saved) {
            const all = JSON.parse(saved);
            setMaterials(
              all.map((m: any) => ({
                id: m.id,
                name: m.name,
                grade: m.grade,
                thickness: m.thickness,
                cutting_speed: m.cutting_speed,
                pierce_time: m.pierce_time,
                pierce_cost: m.pierce_cost,
                cut_price_per_meter: m.cut_price_per_meter,
              }))
            );
          }
          setLoading(false);
          return;
        }

        const { data, error } = await supabase
          .from('material_stock')
          .select('id, name, grade, thickness, cutting_speed, pierce_time, pierce_cost, cut_price_per_meter')
          .eq('workshop_id', currentWorkshop.workshop_id);

        if (error) throw error;
        setMaterials(data || []);
      } catch (err) {
        console.error('Failed to load materials:', err);
        setErrorMsg('Failed to load materials');
      } finally {
        setLoading(false);
      }
    };

    loadMaterials();
  }, [currentWorkshop]);

  // Save a single field for a material
  const handleSave = async (id: string, field: string, value: number | null) => {
    if (!currentWorkshop) return;

    try {
      if (isDevMode) {
        const saved = localStorage.getItem(LS_KEY);
        if (saved) {
          const all = JSON.parse(saved);
          const updated = all.map((m: any) =>
            m.id === id ? { ...m, [field]: value } : m
          );
          localStorage.setItem(LS_KEY, JSON.stringify(updated));
        }
      } else {
        const { error } = await supabase
          .from('material_stock')
          .update({ [field]: value })
          .eq('id', id)
          .eq('workshop_id', currentWorkshop.workshop_id);

        if (error) throw error;
      }

      // Update local state
      setMaterials((prev) =>
        prev.map((m) => (m.id === id ? { ...m, [field]: value } : m))
      );
      setSuccessMsg(t.cuttingPrices.saved);
    } catch (err) {
      console.error('Failed to update cutting price:', err);
      setErrorMsg('Failed to update cutting price');
    }
  };

  const handleCellClick = (id: string, field: string) => {
    setEditingCell({ id, field });
  };

  const handleBlur = (id: string, field: string, rawValue: string) => {
    setEditingCell(null);
    const value = rawValue === '' ? null : Number(rawValue);
    const mat = materials.find((m) => m.id === id);
    if (!mat) return;
    const current = mat[field as keyof MaterialRow];
    if (value !== current) {
      handleSave(id, field, value);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, id: string, field: string, rawValue: string) => {
    if (e.key === 'Enter') {
      handleBlur(id, field, rawValue);
    } else if (e.key === 'Escape') {
      setEditingCell(null);
    }
  };

  const renderEditableCell = (mat: MaterialRow, field: keyof MaterialRow) => {
    const value = mat[field];
    const isEditing = editingCell?.id === mat.id && editingCell?.field === field;

    if (isEditing) {
      return (
        <Input
          ref={inputRef}
          type="number"
          defaultValue={value ?? ''}
          className="h-8 w-28 text-sm"
          onBlur={(e) => handleBlur(mat.id, field, e.target.value)}
          onKeyDown={(e) => handleKeyDown(e, mat.id, field, (e.target as HTMLInputElement).value)}
        />
      );
    }

    return (
      <span
        className="cursor-pointer hover:bg-muted px-2 py-1 rounded inline-block min-w-[4rem] text-right"
        onClick={() => handleCellClick(mat.id, field)}
      >
        {value != null ? Number(value).toLocaleString() : '—'}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Alerts */}
      {successMsg && (
        <Alert>
          <AlertDescription>{successMsg}</AlertDescription>
        </Alert>
      )}
      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.cuttingPrices.title}</CardTitle>
          <CardDescription>{t.cuttingPrices.subtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="all">{t.materials.all}</TabsTrigger>
              {materialNames.map((name) => (
                <TabsTrigger key={name} value={name}>
                  {name}
                </TabsTrigger>
              ))}
            </TabsList>

            <div className="mt-4">
              {filteredMaterials.length === 0 ? (
                <p className="text-center text-muted-foreground py-8">
                  {t.cuttingPrices.noMaterials}
                </p>
              ) : (
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {activeTab === 'all' && (
                          <TableHead>{t.materials.name}</TableHead>
                        )}
                        <TableHead>{t.materials.grade}</TableHead>
                        <TableHead>{t.materials.thickness}</TableHead>
                        <TableHead className="text-right">{t.cuttingPrices.cutPricePerMeter}</TableHead>
                        <TableHead className="text-right">{t.cuttingPrices.pierceCost}</TableHead>
                        <TableHead className="text-right">{t.cuttingPrices.cuttingSpeed}</TableHead>
                        <TableHead className="text-right">{t.cuttingPrices.pierceTime}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredMaterials.map((mat) => (
                        <TableRow key={mat.id}>
                          {activeTab === 'all' && (
                            <TableCell className="font-medium">{mat.name}</TableCell>
                          )}
                          <TableCell>{mat.grade}</TableCell>
                          <TableCell>{mat.thickness} mm</TableCell>
                          <TableCell className="text-right">
                            {renderEditableCell(mat, 'cut_price_per_meter')}
                          </TableCell>
                          <TableCell className="text-right">
                            {renderEditableCell(mat, 'pierce_cost')}
                          </TableCell>
                          <TableCell className="text-right">
                            {renderEditableCell(mat, 'cutting_speed')}
                          </TableCell>
                          <TableCell className="text-right">
                            {renderEditableCell(mat, 'pierce_time')}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
