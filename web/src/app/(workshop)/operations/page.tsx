'use client';

import { useEffect, useState } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useI18n } from '@/lib/i18n';

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const DEV_STORAGE_KEY = 'dev_operations';

interface OperationRow {
  id: string;
  name: string;
  cost_type: string;
  cost: number;
  time_minutes: number | null;
  description: string | null;
  is_active: boolean;
}

const DEFAULTS: OperationRow = {
  id: '',
  name: '',
  cost_type: 'per_unit',
  cost: 0,
  time_minutes: null,
  description: null,
  is_active: true,
};

const COST_TYPES = ['per_unit', 'per_area', 'per_length', 'per_count', 'time_based'];

export default function OperationsPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();

  const [operations, setOperations] = useState<OperationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<OperationRow>({ ...DEFAULTS });
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // ── Load operations ──────────────────────────────────────────────
  useEffect(() => {
    loadOperations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkshop]);

  const loadOperations = async () => {
    setLoading(true);
    try {
      if (isDevMode) {
        const saved = localStorage.getItem(DEV_STORAGE_KEY);
        setOperations(saved ? JSON.parse(saved) : []);
        setLoading(false);
        return;
      }

      if (!currentWorkshop) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('operations')
        .select('*')
        .eq('workshop_id', currentWorkshop.workshop_id)
        .order('name');

      if (error) throw error;
      setOperations((data ?? []) as OperationRow[]);
    } catch (err) {
      console.error('Failed to load operations:', err);
    } finally {
      setLoading(false);
    }
  };

  // ── Save (create / update) ──────────────────────────────────────
  const handleSave = async () => {
    if (!form.name.trim()) return;
    setSaving(true);

    try {
      if (isDevMode) {
        let updated: OperationRow[];
        if (editingId) {
          updated = operations.map((op) =>
            op.id === editingId ? { ...form, id: editingId } : op
          );
        } else {
          const newOp: OperationRow = { ...form, id: `op-${Date.now()}` };
          updated = [...operations, newOp];
        }
        localStorage.setItem(DEV_STORAGE_KEY, JSON.stringify(updated));
        setOperations(updated);
        showSuccess(t.operations.saved);
        closeDialog();
        return;
      }

      if (!currentWorkshop) return;

      if (editingId) {
        const { error } = await supabase
          .from('operations')
          .update({
            name: form.name,
            cost_type: form.cost_type,
            cost: form.cost,
            time_minutes: form.time_minutes,
            description: form.description || null,
            is_active: form.is_active,
          })
          .eq('id', editingId)
          .eq('workshop_id', currentWorkshop.workshop_id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('operations').insert({
          workshop_id: currentWorkshop.workshop_id,
          name: form.name,
          cost_type: form.cost_type,
          cost: form.cost,
          time_minutes: form.time_minutes,
          description: form.description || null,
          is_active: form.is_active,
        });
        if (error) throw error;
      }

      showSuccess(t.operations.saved);
      closeDialog();
      await loadOperations();
    } catch (err) {
      console.error('Failed to save operation:', err);
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ──────────────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    try {
      if (isDevMode) {
        const updated = operations.filter((op) => op.id !== id);
        localStorage.setItem(DEV_STORAGE_KEY, JSON.stringify(updated));
        setOperations(updated);
        showSuccess(t.operations.deleted);
        setDeleteConfirmId(null);
        return;
      }

      if (!currentWorkshop) return;

      const { error } = await supabase
        .from('operations')
        .delete()
        .eq('id', id)
        .eq('workshop_id', currentWorkshop.workshop_id);
      if (error) throw error;

      showSuccess(t.operations.deleted);
      setDeleteConfirmId(null);
      await loadOperations();
    } catch (err) {
      console.error('Failed to delete operation:', err);
    }
  };

  // ── Helpers ─────────────────────────────────────────────────────
  const openCreate = () => {
    setEditingId(null);
    setForm({ ...DEFAULTS });
    setDialogOpen(true);
  };

  const openEdit = (op: OperationRow) => {
    setEditingId(op.id);
    setForm({ ...op });
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingId(null);
    setForm({ ...DEFAULTS });
  };

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  // ── Loading state ───────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // ── Render ──────────────────────────────────────────────────────
  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t.operations.title}</h1>
        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" />
          {t.operations.addOperation}
        </Button>
      </div>

      {/* Success message */}
      {successMsg && (
        <Alert>
          <AlertDescription>{successMsg}</AlertDescription>
        </Alert>
      )}

      {/* Table card */}
      <Card>
        <CardHeader>
          <CardTitle>{t.operations.title}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {operations.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground">
              {t.operations.noOperations}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.operations.name}</TableHead>
                  <TableHead>{t.operations.costType}</TableHead>
                  <TableHead className="text-right">{t.operations.cost}</TableHead>
                  <TableHead className="text-right">{t.operations.timeMinutes}</TableHead>
                  <TableHead>{t.operations.description}</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {operations.map((op) => (
                  <TableRow key={op.id}>
                    <TableCell className="font-medium">{op.name}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {t.operations.costTypes[op.cost_type] ?? op.cost_type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {op.cost.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {op.time_minutes != null ? op.time_minutes : '—'}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">
                      {op.description || '—'}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant={op.is_active ? 'default' : 'outline'}>
                        {op.is_active ? t.operations.active : t.operations.inactive}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(op)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteConfirmId(op.id)}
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

      {/* ── Create / Edit Dialog ─────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={(open: boolean) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingId ? t.operations.editOperation : t.operations.addOperation}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-2">
              <Label>{t.operations.name}</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={t.operations.name}
              />
            </div>

            {/* Cost Type */}
            <div className="space-y-2">
              <Label>{t.operations.costType}</Label>
              <Select
                value={form.cost_type}
                onValueChange={(v: string) => setForm({ ...form, cost_type: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COST_TYPES.map((ct) => (
                    <SelectItem key={ct} value={ct}>
                      {t.operations.costTypes[ct]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Cost */}
            <div className="space-y-2">
              <Label>{t.operations.cost}</Label>
              <Input
                type="number"
                value={form.cost}
                onChange={(e) =>
                  setForm({ ...form, cost: parseFloat(e.target.value) || 0 })
                }
              />
            </div>

            {/* Time (minutes) */}
            <div className="space-y-2">
              <Label>{t.operations.timeMinutes}</Label>
              <Input
                type="number"
                value={form.time_minutes ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    time_minutes: e.target.value ? parseFloat(e.target.value) : null,
                  })
                }
                placeholder="Optional"
              />
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label>{t.operations.description}</Label>
              <Input
                value={form.description ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    description: e.target.value || null,
                  })
                }
                placeholder={t.operations.description}
              />
            </div>

            {/* Active toggle */}
            <div className="flex items-center gap-2">
              <Label>{t.operations.active}</Label>
              <Button
                type="button"
                variant={form.is_active ? 'default' : 'outline'}
                size="sm"
                onClick={() => setForm({ ...form, is_active: !form.is_active })}
              >
                {form.is_active ? t.operations.active : t.operations.inactive}
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>
              {t.common.cancel}
            </Button>
            <Button onClick={handleSave} disabled={saving || !form.name.trim()}>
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

      {/* ── Delete Confirmation Dialog ───────────────────────────── */}
      <Dialog
        open={!!deleteConfirmId}
        onOpenChange={(open: boolean) => !open && setDeleteConfirmId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.operations.deleteConfirm}</DialogTitle>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && handleDelete(deleteConfirmId)}
            >
              {t.common.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
