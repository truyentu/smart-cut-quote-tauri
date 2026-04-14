'use client';

import { useEffect, useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { useI18n } from '@/lib/i18n';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react';

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const LS_KEY = 'dev_materials';

const STANDARD_MATERIALS = [
  'Stainless Steel',
  'Mild Steel',
  'Aluminum',
  'Copper',
  'Brass',
  'Galvanized Steel',
  'Carbon Steel',
  'Titanium',
];

interface MaterialRow {
  id: string;
  name: string;
  grade: string;
  thickness: number;
  sheet_width: number;
  sheet_max_length: number;
  price_per_kg: number | null;
  density: number | null;
  quantity_in_stock: number;
  min_quantity: number;
  cutting_speed: number | null;
  pierce_time: number | null;
  pierce_cost: number | null;
  cut_price_per_meter: number | null;
  is_active: boolean;
}

const DEFAULTS: MaterialRow = {
  id: '',
  name: '',
  grade: '',
  thickness: 0,
  sheet_width: 1500,
  sheet_max_length: 6000,
  price_per_kg: null,
  density: 7850,
  quantity_in_stock: 0,
  min_quantity: 0,
  cutting_speed: null,
  pierce_time: null,
  pierce_cost: null,
  cut_price_per_meter: null,
  is_active: true,
};

export function MaterialsSettings() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();

  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<MaterialRow>(DEFAULTS);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState('all');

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

  // Derive unique material names for tabs
  const materialNames = useMemo(() => {
    const names = new Set(materials.map((m) => m.name));
    return Array.from(names).sort();
  }, [materials]);

  // Filter materials by active tab
  const filteredMaterials = useMemo(() => {
    if (activeTab === 'all') return materials;
    return materials.filter((m) => m.name === activeTab);
  }, [materials, activeTab]);

  // Load materials
  useEffect(() => {
    if (!currentWorkshop) return;

    const loadMaterials = async () => {
      try {
        if (isDevMode) {
          const saved = localStorage.getItem(LS_KEY);
          if (saved) {
            setMaterials(JSON.parse(saved));
          }
          setLoading(false);
          return;
        }

        const { data, error } = await supabase
          .from('material_stock')
          .select('*')
          .eq('workshop_id', currentWorkshop.workshop_id);

        if (error) throw error;

        const rows: MaterialRow[] = (data || []).map((row: any) => ({
          id: row.id,
          name: row.name,
          grade: row.grade,
          thickness: row.thickness,
          sheet_width: row.sheet_width,
          sheet_max_length: row.sheet_max_length,
          price_per_kg: row.price_per_kg,
          density: row.density,
          quantity_in_stock: row.quantity_in_stock,
          min_quantity: row.min_quantity,
          cutting_speed: row.cutting_speed,
          pierce_time: row.pierce_time,
          pierce_cost: row.pierce_cost,
          cut_price_per_meter: row.cut_price_per_meter,
          is_active: row.is_active,
        }));

        setMaterials(rows);
      } catch (err) {
        console.error('Failed to load materials:', err);
        setErrorMsg('Failed to load materials');
      } finally {
        setLoading(false);
      }
    };

    loadMaterials();
  }, [currentWorkshop]);

  const openAddDialog = () => {
    setEditingMaterial({ ...DEFAULTS, id: crypto.randomUUID() });
    setIsEditing(false);
    setDialogOpen(true);
  };

  const openEditDialog = (material: MaterialRow) => {
    setEditingMaterial({ ...material });
    setIsEditing(true);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!currentWorkshop) return;
    setSaving(true);

    try {
      if (isDevMode) {
        let updated: MaterialRow[];
        if (isEditing) {
          updated = materials.map((m) =>
            m.id === editingMaterial.id ? editingMaterial : m
          );
        } else {
          updated = [...materials, editingMaterial];
        }
        localStorage.setItem(LS_KEY, JSON.stringify(updated));
        setMaterials(updated);
        setSuccessMsg(t.materials.saved);
        setDialogOpen(false);
        setSaving(false);
        return;
      }

      const payload = {
        id: editingMaterial.id,
        workshop_id: currentWorkshop.workshop_id,
        name: editingMaterial.name,
        grade: editingMaterial.grade,
        thickness: editingMaterial.thickness,
        sheet_width: editingMaterial.sheet_width,
        sheet_max_length: editingMaterial.sheet_max_length,
        price_per_kg: editingMaterial.price_per_kg,
        density: editingMaterial.density,
        quantity_in_stock: editingMaterial.quantity_in_stock,
        min_quantity: editingMaterial.min_quantity,
        cutting_speed: editingMaterial.cutting_speed,
        pierce_time: editingMaterial.pierce_time,
        pierce_cost: editingMaterial.pierce_cost,
        cut_price_per_meter: editingMaterial.cut_price_per_meter,
        is_active: editingMaterial.is_active,
      };

      const { error } = await supabase
        .from('material_stock')
        .upsert(payload, { onConflict: 'id' });

      if (error) throw error;

      // Reload from DB
      const { data } = await supabase
        .from('material_stock')
        .select('*')
        .eq('workshop_id', currentWorkshop.workshop_id);

      const rows: MaterialRow[] = (data || []).map((row: any) => ({
        id: row.id,
        name: row.name,
        grade: row.grade,
        thickness: row.thickness,
        sheet_width: row.sheet_width,
        sheet_max_length: row.sheet_max_length,
        price_per_kg: row.price_per_kg,
        density: row.density,
        quantity_in_stock: row.quantity_in_stock,
        min_quantity: row.min_quantity,
        cutting_speed: row.cutting_speed,
        pierce_time: row.pierce_time,
        pierce_cost: row.pierce_cost,
        cut_price_per_meter: row.cut_price_per_meter,
        is_active: row.is_active,
      }));

      setMaterials(rows);
      setSuccessMsg(t.materials.saved);
      setDialogOpen(false);
    } catch (err) {
      console.error('Failed to save material:', err);
      setErrorMsg('Failed to save material');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!currentWorkshop) return;
    if (!window.confirm(t.materials.deleteConfirm)) return;

    try {
      if (isDevMode) {
        const updated = materials.filter((m) => m.id !== id);
        localStorage.setItem(LS_KEY, JSON.stringify(updated));
        setMaterials(updated);
        setSuccessMsg(t.materials.deleted);
        return;
      }

      const { error } = await supabase
        .from('material_stock')
        .delete()
        .eq('id', id)
        .eq('workshop_id', currentWorkshop.workshop_id);

      if (error) throw error;

      setMaterials((prev) => prev.filter((m) => m.id !== id));
      setSuccessMsg(t.materials.deleted);
    } catch (err) {
      console.error('Failed to delete material:', err);
      setErrorMsg('Failed to delete material');
    }
  };

  const updateField = (
    key: keyof MaterialRow,
    value: string | number | boolean | null
  ) => {
    setEditingMaterial((prev) => ({ ...prev, [key]: value }));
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

      {/* Tabs + Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{t.materials.title}</CardTitle>
            <Button onClick={openAddDialog}>
              <Plus className="mr-2 h-4 w-4" />
              {t.materials.addMaterial}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="all">{t.materials.all}</TabsTrigger>
              {materialNames.map((name) => (
                <TabsTrigger key={name} value={name}>
                  {t.materials.materialTypes?.[name] || name}
                </TabsTrigger>
              ))}
            </TabsList>

            {/* Single content area – table is filtered by activeTab */}
            <div className="mt-4">
              {filteredMaterials.length === 0 ? (
                <p className="text-center text-muted-foreground py-8">
                  {t.materials.noMaterials}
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
                        <TableHead>{t.materials.sheetSize}</TableHead>
                        <TableHead>{t.materials.pricePerKg}</TableHead>
                        <TableHead>{t.materials.density}</TableHead>
                        <TableHead>{t.materials.stock}</TableHead>
                        <TableHead>{t.materials.minQty}</TableHead>
                        <TableHead>{t.materials.status}</TableHead>
                        <TableHead className="text-right">{t.materials.actions}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredMaterials.map((mat) => (
                        <TableRow key={mat.id}>
                          {activeTab === 'all' && (
                            <TableCell className="font-medium">
                              {t.materials.materialTypes?.[mat.name] || mat.name}
                            </TableCell>
                          )}
                          <TableCell>{mat.grade}</TableCell>
                          <TableCell>{mat.thickness} mm</TableCell>
                          <TableCell>
                            {mat.sheet_width} × {mat.sheet_max_length}
                          </TableCell>
                          <TableCell>
                            {mat.price_per_kg != null
                              ? mat.price_per_kg.toLocaleString()
                              : '—'}
                          </TableCell>
                          <TableCell>
                            {mat.density != null ? mat.density : '—'}
                          </TableCell>
                          <TableCell>{mat.quantity_in_stock}</TableCell>
                          <TableCell>{mat.min_quantity}</TableCell>
                          <TableCell>
                            <Badge
                              variant={mat.is_active ? 'default' : 'secondary'}
                            >
                              {mat.is_active
                                ? t.materials.active
                                : t.materials.inactive}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => openEditDialog(mat)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDelete(mat.id)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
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

      {/* Add / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {isEditing ? t.materials.editMaterial : t.materials.addMaterial}
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-4 py-4">
            {/* Name */}
            <div className="space-y-2">
              <Label>{t.materials.name}</Label>
              <Select
                value={editingMaterial.name}
                onValueChange={(value: string) => updateField('name', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t.materials.name}>
                    {editingMaterial.name ? (t.materials.materialTypes?.[editingMaterial.name] || editingMaterial.name) : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {STANDARD_MATERIALS.map((name) => (
                    <SelectItem key={name} value={name}>
                      {t.materials.materialTypes?.[name] || name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Grade */}
            <div className="space-y-2">
              <Label>{t.materials.grade}</Label>
              <Input
                value={editingMaterial.grade}
                onChange={(e) => updateField('grade', e.target.value)}
                placeholder="e.g. 304, Q235"
              />
            </div>

            {/* Thickness */}
            <div className="space-y-2">
              <Label>{t.materials.thickness}</Label>
              <Input
                type="number"
                value={editingMaterial.thickness || ''}
                onChange={(e) =>
                  updateField('thickness', Number(e.target.value))
                }
              />
            </div>

            {/* Sheet Width */}
            <div className="space-y-2">
              <Label>{t.materials.sheetWidth}</Label>
              <Input
                type="number"
                value={editingMaterial.sheet_width || ''}
                onChange={(e) =>
                  updateField('sheet_width', Number(e.target.value))
                }
              />
            </div>

            {/* Sheet Max Length */}
            <div className="space-y-2">
              <Label>{t.materials.sheetMaxLength}</Label>
              <Input
                type="number"
                value={editingMaterial.sheet_max_length || ''}
                onChange={(e) =>
                  updateField('sheet_max_length', Number(e.target.value))
                }
              />
            </div>

            {/* Price per kg */}
            <div className="space-y-2">
              <Label>{t.materials.pricePerKg}</Label>
              <Input
                type="number"
                value={editingMaterial.price_per_kg ?? ''}
                onChange={(e) =>
                  updateField(
                    'price_per_kg',
                    e.target.value === '' ? null : Number(e.target.value)
                  )
                }
              />
            </div>

            {/* Density */}
            <div className="space-y-2">
              <Label>{t.materials.density}</Label>
              <Input
                type="number"
                value={editingMaterial.density ?? ''}
                onChange={(e) =>
                  updateField(
                    'density',
                    e.target.value === '' ? null : Number(e.target.value)
                  )
                }
              />
            </div>

            {/* Stock */}
            <div className="space-y-2">
              <Label>{t.materials.stock}</Label>
              <Input
                type="number"
                value={editingMaterial.quantity_in_stock || ''}
                onChange={(e) =>
                  updateField('quantity_in_stock', Number(e.target.value))
                }
              />
            </div>

            {/* Min Qty */}
            <div className="space-y-2">
              <Label>{t.materials.minQty}</Label>
              <Input
                type="number"
                value={editingMaterial.min_quantity || ''}
                onChange={(e) =>
                  updateField('min_quantity', Number(e.target.value))
                }
              />
            </div>

            {/* Active Toggle */}
            <div className="space-y-2 flex items-end gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingMaterial.is_active}
                  onChange={(e) => updateField('is_active', e.target.checked)}
                  className="h-4 w-4"
                />
                <span className="text-sm font-medium">
                  {editingMaterial.is_active
                    ? t.materials.active
                    : t.materials.inactive}
                </span>
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              {t.common.cancel}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t.common.loading}
                </>
              ) : (
                t.common.save
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
