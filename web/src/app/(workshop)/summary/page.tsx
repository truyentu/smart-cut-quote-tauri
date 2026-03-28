'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuoteStore, type SummaryAdjustments } from '@/stores/quoteStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useI18n } from '@/lib/i18n';
import { ArrowLeft, Save, Loader2, AlertTriangle, FileDown } from 'lucide-react';
import { generateWorkshopQuotePdf } from '@/lib/pdf/generateWorkshopQuotePdf';

export default function SummaryPage() {
  const router = useRouter();
  const { t } = useI18n();
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);

  const files = useQuoteStore((s) => s.files);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const client = useQuoteStore((s) => s.client);
  const summaryAdjustments = useQuoteStore((s) => s.summaryAdjustments);
  const setSummaryAdjustments = useQuoteStore((s) => s.setSummaryAdjustments);
  const saveQuote = useQuoteStore((s) => s.saveQuote);

  // Local state for adjustments
  const [adj, setAdj] = useState<SummaryAdjustments>({
    materialMarkup: client?.additional_material_markup || 0,
    shipping: 0,
    taxRate: 10,
    showFabrication: true,
    notes: '',
    discount: 0,
  });
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Restore from store if exists
  useEffect(() => {
    if (summaryAdjustments) {
      setAdj(summaryAdjustments);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist adjustments to store whenever they change
  useEffect(() => {
    setSummaryAdjustments(adj);
  }, [adj, setSummaryAdjustments]);

  // Parts with costs only
  const partsWithCosts = files.filter((f) => f.totalFabricationCost && f.totalFabricationCost > 0);

  // Calculated totals
  const totals = useMemo(() => {
    const fabrication = files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);
    const material = materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0);
    const subtotal = fabrication + material;
    const markupAmount = material * (adj.materialMarkup / 100);
    const afterMarkup = subtotal + markupAmount;
    const shipping = adj.shipping || 0;
    const taxAmount = (afterMarkup + shipping) * (adj.taxRate / 100);
    const discount = adj.discount || 0;
    const grandTotal = afterMarkup + shipping + taxAmount - discount;

    return { fabrication, material, subtotal, markupAmount, afterMarkup, shipping, taxAmount, discount, grandTotal };
  }, [files, materialCostsByType, adj]);

  const fmt = (v: number) => Math.round(v).toLocaleString('vi-VN');

  const handleSave = async () => {
    if (!currentWorkshop) return;
    setSaving(true);
    try {
      const result = await saveQuote(currentWorkshop.workshop_id);
      setSaveSuccess(result.quoteNumber || result.id);
    } catch (err) {
      console.error('Save error:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = () => {
    generateWorkshopQuotePdf({
      workshopName: currentWorkshop?.workshop_name || 'Workshop',
      client,
      files,
      materialCostsByType,
      adjustments: adj,
      quoteNumber: saveSuccess || undefined,
    });
  };

  // No parts warning
  if (partsWithCosts.length === 0) {
    return (
      <div className="p-6">
        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
          <AlertTriangle className="h-12 w-12 mb-4" />
          <p className="text-lg font-medium">{t.summary.noPartsWarning}</p>
          <Button variant="outline" className="mt-4" onClick={() => router.push('/parts')}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to Parts
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t.summary.title}</h1>
          {client && (
            <p className="text-muted-foreground">
              {client.company_name} {client.phone ? `· ${client.phone}` : ''}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.push('/parts')}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Parts
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {t.summary.saveQuote}
          </Button>
          <Button variant="outline" onClick={handleExportPdf}>
            <FileDown className="mr-2 h-4 w-4" />
            {t.summary.exportPdf}
          </Button>
        </div>
      </div>

      {/* Save success alert */}
      {saveSuccess && (
        <div className="rounded-md bg-green-50 border border-green-200 p-3 text-green-800 text-sm">
          Quote saved: <span className="font-mono font-bold">{saveSuccess}</span>
        </div>
      )}

      {/* Main content: 2/3 parts + 1/3 breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Parts Table - 2/3 */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t.summary.partsTable}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Part</TableHead>
                  <TableHead>Material</TableHead>
                  <TableHead className="text-center">Qty</TableHead>
                  <TableHead className="text-right">{t.summary.unitCost}</TableHead>
                  <TableHead className="text-right">{t.summary.totalCost}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {partsWithCosts.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="font-medium">{f.name}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {f.materialGroup || '\u2014'} {f.materialThickness ? `${f.materialThickness}mm` : ''}
                    </TableCell>
                    <TableCell className="text-center">{f.quantity}</TableCell>
                    <TableCell className="text-right font-mono">
                      {fmt(f.unitFabricationCost || 0)} \u20ab
                    </TableCell>
                    <TableCell className="text-right font-mono font-medium">
                      {fmt(f.totalFabricationCost || 0)} \u20ab
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Cost Breakdown - 1/3 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t.summary.costBreakdown}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Fabrication */}
            <div className="flex justify-between text-sm">
              <span>{t.summary.fabricationCost}</span>
              <span className="font-mono">{fmt(totals.fabrication)} \u20ab</span>
            </div>

            {/* Material */}
            <div className="flex justify-between text-sm">
              <span>{t.summary.materialCost}</span>
              <span className="font-mono">{fmt(totals.material)} \u20ab</span>
            </div>

            <div className="border-t pt-2">
              <div className="flex justify-between text-sm font-medium">
                <span>Subtotal</span>
                <span className="font-mono">{fmt(totals.subtotal)} \u20ab</span>
              </div>
            </div>

            {/* Material Markup */}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm whitespace-nowrap">{t.summary.materialMarkup}</Label>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={adj.materialMarkup}
                  onChange={(e) => setAdj({ ...adj, materialMarkup: parseFloat(e.target.value) || 0 })}
                  className="w-20 h-8 text-right text-sm"
                />
                <span className="text-sm text-muted-foreground font-mono">
                  +{fmt(totals.markupAmount)}
                </span>
              </div>
            </div>

            {/* Shipping */}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm">{t.summary.shipping}</Label>
              <Input
                type="number"
                value={adj.shipping}
                onChange={(e) => setAdj({ ...adj, shipping: parseFloat(e.target.value) || 0 })}
                className="w-28 h-8 text-right text-sm"
              />
            </div>

            {/* Tax */}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm">{t.summary.tax}</Label>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={adj.taxRate}
                  onChange={(e) => setAdj({ ...adj, taxRate: parseFloat(e.target.value) || 0 })}
                  className="w-20 h-8 text-right text-sm"
                />
                <span className="text-sm text-muted-foreground font-mono">
                  +{fmt(totals.taxAmount)}
                </span>
              </div>
            </div>

            {/* Discount */}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm">{t.summary.discount}</Label>
              <Input
                type="number"
                value={adj.discount}
                onChange={(e) => setAdj({ ...adj, discount: parseFloat(e.target.value) || 0 })}
                className="w-28 h-8 text-right text-sm"
              />
            </div>

            {/* Grand Total */}
            <div className="border-t-2 border-primary pt-3">
              <div className="flex justify-between items-center">
                <span className="text-lg font-bold">{t.summary.grandTotal}</span>
                <span className="text-xl font-bold font-mono text-primary">
                  {fmt(totals.grandTotal)} \u20ab
                </span>
              </div>
            </div>

            {/* Notes */}
            <div className="pt-2">
              <Label className="text-sm">{t.summary.notes}</Label>
              <textarea
                value={adj.notes}
                onChange={(e) => setAdj({ ...adj, notes: e.target.value })}
                placeholder={t.summary.notesPlaceholder}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm min-h-[80px] resize-none focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            {/* Show fabrication toggle */}
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={adj.showFabrication}
                onChange={(e) => setAdj({ ...adj, showFabrication: e.target.checked })}
                className="rounded"
              />
              {t.summary.showFabrication}
            </label>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
