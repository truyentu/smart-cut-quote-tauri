'use client';

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Building2, Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { createClient } from '@/lib/supabase/clients';
import type { WorkshopClient, CreateClientData } from '@/lib/types/client';

interface AddClientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workshopId: string;
  onClientCreated: (client: WorkshopClient) => void;
}

const emptyForm: CreateClientData = {
  company_name: '',
  phone: '',
  email: '',
  business_no: '',
  billing_address_line1: '',
  billing_address_line2: '',
  billing_city: '',
  billing_state: '',
  billing_zip: '',
  billing_country: '',
  shipping_address_line1: '',
  shipping_address_line2: '',
  shipping_city: '',
  shipping_state: '',
  shipping_zip: '',
  shipping_country: '',
  quote_prefix: '',
  additional_price_markup: 0,
  additional_material_markup: 0,
};

export default function AddClientDialog({
  open,
  onOpenChange,
  workshopId,
  onClientCreated,
}: AddClientDialogProps) {
  const { t } = useI18n();

  const [form, setForm] = useState<CreateClientData>({ ...emptyForm });
  const [sameAsBilling, setSameAsBilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clear form when dialog opens
  useEffect(() => {
    if (open) {
      setForm({ ...emptyForm });
      setSameAsBilling(false);
      setSaving(false);
      setError(null);
    }
  }, [open]);

  // Sync shipping address when "same as billing" is checked
  useEffect(() => {
    if (sameAsBilling) {
      setForm((prev) => ({
        ...prev,
        shipping_address_line1: prev.billing_address_line1,
        shipping_address_line2: prev.billing_address_line2,
        shipping_city: prev.billing_city,
        shipping_state: prev.billing_state,
        shipping_zip: prev.billing_zip,
        shipping_country: prev.billing_country,
      }));
    }
  }, [
    sameAsBilling,
    form.billing_address_line1,
    form.billing_address_line2,
    form.billing_city,
    form.billing_state,
    form.billing_zip,
    form.billing_country,
  ]);

  const updateField = (field: keyof CreateClientData, value: string | number) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (!form.company_name.trim()) return;

    setSaving(true);
    setError(null);

    try {
      const result = await createClient(workshopId, {
        ...form,
        company_name: form.company_name.trim(),
      });
      onClientCreated(result);
      onOpenChange(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save client';
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            {t.clients.addClient}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <Tabs defaultValue="info" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="info">{t.clients.companyInfo}</TabsTrigger>
            <TabsTrigger value="address">{t.clients.billingAddress}</TabsTrigger>
            <TabsTrigger value="pricing">{t.clients.pricing}</TabsTrigger>
          </TabsList>

          {/* Company Info Tab */}
          <TabsContent value="info" className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="company_name">
                {t.clients.companyName} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="company_name"
                value={form.company_name}
                onChange={(e) => updateField('company_name', e.target.value)}
                placeholder={t.clients.companyName}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="phone">{t.clients.phone}</Label>
                <Input
                  id="phone"
                  value={form.phone ?? ''}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder={t.clients.phone}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">{t.clients.email}</Label>
                <Input
                  id="email"
                  type="email"
                  value={form.email ?? ''}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder={t.clients.email}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="business_no">{t.clients.businessNo}</Label>
              <Input
                id="business_no"
                value={form.business_no ?? ''}
                onChange={(e) => updateField('business_no', e.target.value)}
                placeholder={t.clients.businessNo}
              />
            </div>
          </TabsContent>

          {/* Address Tab */}
          <TabsContent value="address" className="space-y-6 pt-4">
            {/* Billing Address */}
            <div className="space-y-4">
              <h4 className="text-sm font-medium">{t.clients.billingAddress}</h4>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-2">
                  <Label>Address Line 1</Label>
                  <Input
                    value={form.billing_address_line1 ?? ''}
                    onChange={(e) => updateField('billing_address_line1', e.target.value)}
                  />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>Address Line 2</Label>
                  <Input
                    value={form.billing_address_line2 ?? ''}
                    onChange={(e) => updateField('billing_address_line2', e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>City</Label>
                  <Input
                    value={form.billing_city ?? ''}
                    onChange={(e) => updateField('billing_city', e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>State</Label>
                  <Input
                    value={form.billing_state ?? ''}
                    onChange={(e) => updateField('billing_state', e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>ZIP Code</Label>
                  <Input
                    value={form.billing_zip ?? ''}
                    onChange={(e) => updateField('billing_zip', e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Country</Label>
                  <Input
                    value={form.billing_country ?? ''}
                    onChange={(e) => updateField('billing_country', e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Same as Billing checkbox */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="sameAsBilling"
                checked={sameAsBilling}
                onChange={(e) => setSameAsBilling(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <Label htmlFor="sameAsBilling" className="cursor-pointer">
                {t.clients.sameAsBilling}
              </Label>
            </div>

            {/* Shipping Address */}
            <div className="space-y-4">
              <h4 className="text-sm font-medium">{t.clients.shippingAddress}</h4>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-2">
                  <Label>Address Line 1</Label>
                  <Input
                    value={form.shipping_address_line1 ?? ''}
                    onChange={(e) => updateField('shipping_address_line1', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>Address Line 2</Label>
                  <Input
                    value={form.shipping_address_line2 ?? ''}
                    onChange={(e) => updateField('shipping_address_line2', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
                <div className="space-y-2">
                  <Label>City</Label>
                  <Input
                    value={form.shipping_city ?? ''}
                    onChange={(e) => updateField('shipping_city', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
                <div className="space-y-2">
                  <Label>State</Label>
                  <Input
                    value={form.shipping_state ?? ''}
                    onChange={(e) => updateField('shipping_state', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
                <div className="space-y-2">
                  <Label>ZIP Code</Label>
                  <Input
                    value={form.shipping_zip ?? ''}
                    onChange={(e) => updateField('shipping_zip', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Country</Label>
                  <Input
                    value={form.shipping_country ?? ''}
                    onChange={(e) => updateField('shipping_country', e.target.value)}
                    disabled={sameAsBilling}
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Pricing Tab */}
          <TabsContent value="pricing" className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="quote_prefix">{t.clients.quotePrefix}</Label>
              <Input
                id="quote_prefix"
                value={form.quote_prefix ?? ''}
                onChange={(e) => updateField('quote_prefix', e.target.value)}
                placeholder="e.g. ABC"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="price_markup">{t.clients.priceMarkup}</Label>
                <Input
                  id="price_markup"
                  type="number"
                  min={0}
                  step={0.1}
                  value={form.additional_price_markup ?? 0}
                  onChange={(e) =>
                    updateField('additional_price_markup', parseFloat(e.target.value) || 0)
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="material_markup">{t.clients.materialMarkup}</Label>
                <Input
                  id="material_markup"
                  type="number"
                  min={0}
                  step={0.1}
                  value={form.additional_material_markup ?? 0}
                  onChange={(e) =>
                    updateField('additional_material_markup', parseFloat(e.target.value) || 0)
                  }
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>

        {/* Footer */}
        <div className="flex justify-end gap-2 pt-4 border-t">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t.common.cancel}
          </Button>
          <Button onClick={handleSave} disabled={saving || !form.company_name.trim()}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t.common.save}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
