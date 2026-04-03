'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { Save, Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const DEV_SETTINGS_KEY = 'dev_workshop_settings';

interface SettingsData {
  default_price_markup: number;
  default_material_markup: number;
  nesting_strip_height: number;
  nesting_part_spacing: number;
  nesting_time_limit: number;
  currency: string;
  small_hole_threshold: number;
  free_small_holes: number;
  small_hole_surcharge: number;
}

const DEFAULT_SETTINGS: SettingsData = {
  default_price_markup: 30,
  default_material_markup: 10,
  nesting_strip_height: 6000,
  nesting_part_spacing: 5,
  nesting_time_limit: 60,
  currency: 'VND',
  small_hole_threshold: 30,
  free_small_holes: 5,
  small_hole_surcharge: 2000,
};

export function GeneralSettings() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();
  const [settings, setSettings] = useState<SettingsData>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (!currentWorkshop) return;

    const loadSettings = async () => {
      try {
        if (isDevMode) {
          const saved = localStorage.getItem(DEV_SETTINGS_KEY);
          if (saved) {
            setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(saved) });
          }
          setLoading(false);
          return;
        }

        const { data, error } = await supabase
          .from('workshop_settings')
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id);

        if (error) throw error;

        const loaded = { ...DEFAULT_SETTINGS };
        for (const row of data || []) {
          if (row.key in loaded) {
            (loaded as any)[row.key] = isNaN(Number(row.value)) ? row.value : Number(row.value);
          }
        }
        setSettings(loaded);
      } catch (err) {
        console.error('Failed to load settings:', err);
      } finally {
        setLoading(false);
      }
    };
    loadSettings();
  }, [currentWorkshop]);

  const handleSave = async () => {
    if (!currentWorkshop) return;
    setSaving(true);

    try {
      if (isDevMode) {
        localStorage.setItem(DEV_SETTINGS_KEY, JSON.stringify(settings));
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
        setSaving(false);
        return;
      }

      const entries = Object.entries(settings).map(([key, value]) => ({
        workshop_id: currentWorkshop.workshop_id,
        key,
        value: String(value),
      }));

      for (const entry of entries) {
        await supabase
          .from('workshop_settings')
          .upsert(entry, { onConflict: 'workshop_id,key' });
      }

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save settings:', err);
    } finally {
      setSaving(false);
    }
  };

  const updateSetting = (key: keyof SettingsData, value: string | number) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      {saveSuccess && (
        <Alert>
          <AlertDescription>{t.general.saved}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.general.pricing}</CardTitle>
          <CardDescription>{t.general.pricingDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{t.general.priceMarkup}</Label>
              <Input
                type="number"
                value={settings.default_price_markup}
                onChange={(e) => updateSetting('default_price_markup', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>{t.general.materialMarkup}</Label>
              <Input
                type="number"
                value={settings.default_material_markup}
                onChange={(e) => updateSetting('default_material_markup', Number(e.target.value))}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t.general.currency}</Label>
            <Input
              value={settings.currency}
              onChange={(e) => updateSetting('currency', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.general.nestingDefaults}</CardTitle>
          <CardDescription>{t.general.nestingDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label>{t.general.stripHeight}</Label>
              <Input
                type="number"
                value={settings.nesting_strip_height}
                onChange={(e) => updateSetting('nesting_strip_height', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>{t.general.partSpacing}</Label>
              <Input
                type="number"
                value={settings.nesting_part_spacing}
                onChange={(e) => updateSetting('nesting_part_spacing', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>{t.general.timeLimit}</Label>
              <Input
                type="number"
                value={settings.nesting_time_limit}
                onChange={(e) => updateSetting('nesting_time_limit', Number(e.target.value))}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.general.smallHoleSurcharge}</CardTitle>
          <CardDescription>{t.general.smallHoleSurchargeDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label>{t.general.smallHoleThreshold}</Label>
              <Input
                type="number"
                value={settings.small_hole_threshold}
                onChange={(e) => updateSetting('small_hole_threshold', Number(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">{t.general.smallHoleThresholdHelper}</p>
            </div>
            <div className="space-y-2">
              <Label>{t.general.freeSmallHoles}</Label>
              <Input
                type="number"
                value={settings.free_small_holes}
                onChange={(e) => updateSetting('free_small_holes', Number(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">{t.general.freeSmallHolesHelper}</p>
            </div>
            <div className="space-y-2">
              <Label>{t.general.surchargePerHole}</Label>
              <Input
                type="number"
                value={settings.small_hole_surcharge}
                onChange={(e) => updateSetting('small_hole_surcharge', Number(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">{t.general.surchargePerHoleHelper}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? (
            <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t.general.saving}</>
          ) : (
            <><Save className="mr-2 h-4 w-4" /> {t.general.saveSettings}</>
          )}
        </Button>
      </div>
    </div>
  );
}
