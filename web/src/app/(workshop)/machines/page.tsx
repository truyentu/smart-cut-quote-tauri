'use client';

import { useEffect, useState, useCallback } from 'react';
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
import { supabase } from '@/lib/supabase/client';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useI18n } from '@/lib/i18n';
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react';

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const DEV_STORAGE_KEY = 'dev_machines';

interface MachineRow {
  id: string;
  name: string;
  hourly_rate: number;
  max_sheet_width: number | null;
  max_sheet_length: number | null;
  power_kw: number | null;
  is_active: boolean;
}

const DEFAULTS: MachineRow = {
  id: '',
  name: '',
  hourly_rate: 0,
  max_sheet_width: null,
  max_sheet_length: null,
  power_kw: null,
  is_active: true,
};

export default function MachinesPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();

  const [machines, setMachines] = useState<MachineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMachine, setEditingMachine] = useState<MachineRow>(DEFAULTS);
  const [isEditing, setIsEditing] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // ── Load machines ──────────────────────────────────────────────────
  const loadMachines = useCallback(async () => {
    try {
      setLoading(true);

      if (isDevMode) {
        const saved = localStorage.getItem(DEV_STORAGE_KEY);
        setMachines(saved ? JSON.parse(saved) : []);
        setLoading(false);
        return;
      }

      if (!currentWorkshop) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('machines')
        .select('*')
        .eq('workshop_id', currentWorkshop.workshop_id)
        .order('name');

      if (error) throw error;
      setMachines((data ?? []) as MachineRow[]);
    } catch (err) {
      console.error('Failed to load machines:', err);
      setErrorMsg('Failed to load machines');
    } finally {
      setLoading(false);
    }
  }, [currentWorkshop]);

  useEffect(() => {
    loadMachines();
  }, [loadMachines]);

  // ── Flash message helper ───────────────────────────────────────────
  const flash = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  // ── Open dialog ────────────────────────────────────────────────────
  const openAdd = () => {
    setEditingMachine({ ...DEFAULTS });
    setIsEditing(false);
    setDialogOpen(true);
  };

  const openEdit = (machine: MachineRow) => {
    setEditingMachine({ ...machine });
    setIsEditing(true);
    setDialogOpen(true);
  };

  // ── Save (create / update) ─────────────────────────────────────────
  const handleSave = async () => {
    if (!editingMachine.name.trim()) return;
    setSaving(true);
    setErrorMsg(null);

    try {
      if (isDevMode) {
        let updated: MachineRow[];
        if (isEditing) {
          updated = machines.map((m) =>
            m.id === editingMachine.id ? editingMachine : m,
          );
        } else {
          const newMachine: MachineRow = {
            ...editingMachine,
            id: `mach-${Date.now()}`,
          };
          updated = [...machines, newMachine];
        }
        localStorage.setItem(DEV_STORAGE_KEY, JSON.stringify(updated));
        setMachines(updated);
        flash(t.machines.saved);
        setDialogOpen(false);
        setSaving(false);
        return;
      }

      if (!currentWorkshop) return;

      if (isEditing) {
        const { error } = await supabase
          .from('machines')
          .update({
            name: editingMachine.name,
            hourly_rate: editingMachine.hourly_rate,
            max_sheet_width: editingMachine.max_sheet_width,
            max_sheet_length: editingMachine.max_sheet_length,
            power_kw: editingMachine.power_kw,
            is_active: editingMachine.is_active,
          })
          .eq('id', editingMachine.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('machines').insert({
          workshop_id: currentWorkshop.workshop_id,
          name: editingMachine.name,
          hourly_rate: editingMachine.hourly_rate,
          max_sheet_width: editingMachine.max_sheet_width,
          max_sheet_length: editingMachine.max_sheet_length,
          power_kw: editingMachine.power_kw,
          is_active: editingMachine.is_active,
        });
        if (error) throw error;
      }

      flash(t.machines.saved);
      setDialogOpen(false);
      await loadMachines();
    } catch (err) {
      console.error('Failed to save machine:', err);
      setErrorMsg('Failed to save machine');
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ─────────────────────────────────────────────────────────
  const handleDelete = async (machine: MachineRow) => {
    if (!confirm(t.machines.deleteConfirm)) return;
    setErrorMsg(null);

    try {
      if (isDevMode) {
        const updated = machines.filter((m) => m.id !== machine.id);
        localStorage.setItem(DEV_STORAGE_KEY, JSON.stringify(updated));
        setMachines(updated);
        flash(t.machines.deleted);
        return;
      }

      const { error } = await supabase
        .from('machines')
        .delete()
        .eq('id', machine.id);
      if (error) throw error;

      flash(t.machines.deleted);
      await loadMachines();
    } catch (err) {
      console.error('Failed to delete machine:', err);
      setErrorMsg('Failed to delete machine');
    }
  };

  // ── Form field updater ─────────────────────────────────────────────
  const updateField = <K extends keyof MachineRow>(
    key: K,
    value: MachineRow[K],
  ) => {
    setEditingMachine((prev) => ({ ...prev, [key]: value }));
  };

  // ── Render ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t.machines.title}</h1>
        <Button onClick={openAdd}>
          <Plus className="mr-2 h-4 w-4" />
          {t.machines.addMachine}
        </Button>
      </div>

      {/* Messages */}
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

      {/* Table Card */}
      <Card>
        <CardHeader>
          <CardTitle>{t.machines.title}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {machines.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">
              {t.machines.noMachines}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.machines.name}</TableHead>
                  <TableHead className="text-right">
                    {t.machines.hourlyRate}
                  </TableHead>
                  <TableHead className="text-right">
                    {t.machines.maxSheetWidth} &times; {t.machines.maxSheetLength}
                  </TableHead>
                  <TableHead className="text-right">
                    {t.machines.powerKw}
                  </TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {machines.map((machine) => (
                  <TableRow key={machine.id}>
                    <TableCell className="font-medium">
                      {machine.name}
                    </TableCell>
                    <TableCell className="text-right">
                      {machine.hourly_rate.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {machine.max_sheet_width != null &&
                      machine.max_sheet_length != null
                        ? `${machine.max_sheet_width.toLocaleString()} × ${machine.max_sheet_length.toLocaleString()}`
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {machine.power_kw != null ? machine.power_kw : '—'}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge
                        variant={machine.is_active ? 'default' : 'secondary'}
                      >
                        {machine.is_active
                          ? t.machines.active
                          : t.machines.inactive}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(machine)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(machine)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {isEditing ? t.machines.editMachine : t.machines.addMachine}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-2">
              <Label>{t.machines.name}</Label>
              <Input
                value={editingMachine.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="Fiber Laser 3kW"
              />
            </div>

            {/* Hourly Rate */}
            <div className="space-y-2">
              <Label>{t.machines.hourlyRate}</Label>
              <Input
                type="number"
                value={editingMachine.hourly_rate}
                onChange={(e) =>
                  updateField('hourly_rate', Number(e.target.value))
                }
              />
            </div>

            {/* Max Sheet Width & Length */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t.machines.maxSheetWidth}</Label>
                <Input
                  type="number"
                  value={editingMachine.max_sheet_width ?? ''}
                  onChange={(e) =>
                    updateField(
                      'max_sheet_width',
                      e.target.value === '' ? null : Number(e.target.value),
                    )
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{t.machines.maxSheetLength}</Label>
                <Input
                  type="number"
                  value={editingMachine.max_sheet_length ?? ''}
                  onChange={(e) =>
                    updateField(
                      'max_sheet_length',
                      e.target.value === '' ? null : Number(e.target.value),
                    )
                  }
                />
              </div>
            </div>

            {/* Power kW */}
            <div className="space-y-2">
              <Label>{t.machines.powerKw}</Label>
              <Input
                type="number"
                value={editingMachine.power_kw ?? ''}
                onChange={(e) =>
                  updateField(
                    'power_kw',
                    e.target.value === '' ? null : Number(e.target.value),
                  )
                }
              />
            </div>

            {/* Active toggle */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="machine-active"
                checked={editingMachine.is_active}
                onChange={(e) => updateField('is_active', e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <Label htmlFor="machine-active">{t.machines.active}</Label>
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
