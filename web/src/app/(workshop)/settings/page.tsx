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

const isDevMode = process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true';
const DEV_SETTINGS_KEY = 'dev_workshop_settings';

interface SettingsData {
  default_price_markup: number;
  default_material_markup: number;
  nesting_strip_height: number;
  nesting_part_spacing: number;
  nesting_time_limit: number;
  currency: string;
}

const DEFAULT_SETTINGS: SettingsData = {
  default_price_markup: 30,
  default_material_markup: 10,
  nesting_strip_height: 6000,
  nesting_part_spacing: 5,
  nesting_time_limit: 60,
  currency: 'VND',
};

export default function SettingsPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const [settings, setSettings] = useState<SettingsData>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (!currentWorkshop) return;

    const loadSettings = async () => {
      try {
        // DEV MODE: Load from localStorage instead of Supabase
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
      // DEV MODE: Save to localStorage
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
    <div className="p-6 space-y-6 max-w-2xl">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Settings</h1>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? (
            <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
          ) : (
            <><Save className="mr-2 h-4 w-4" /> Save Settings</>
          )}
        </Button>
      </div>

      {saveSuccess && (
        <Alert>
          <AlertDescription>Settings saved successfully</AlertDescription>
        </Alert>
      )}

      {/* Pricing */}
      <Card>
        <CardHeader>
          <CardTitle>Pricing</CardTitle>
          <CardDescription>Default markup percentages for quotes</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Price Markup (%)</Label>
              <Input
                type="number"
                value={settings.default_price_markup}
                onChange={(e) => updateSetting('default_price_markup', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>Material Markup (%)</Label>
              <Input
                type="number"
                value={settings.default_material_markup}
                onChange={(e) => updateSetting('default_material_markup', Number(e.target.value))}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Currency</Label>
            <Input
              value={settings.currency}
              onChange={(e) => updateSetting('currency', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Nesting Defaults */}
      <Card>
        <CardHeader>
          <CardTitle>Nesting Defaults</CardTitle>
          <CardDescription>Default parameters for nesting calculations</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label>Strip Height (mm)</Label>
              <Input
                type="number"
                value={settings.nesting_strip_height}
                onChange={(e) => updateSetting('nesting_strip_height', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>Part Spacing (mm)</Label>
              <Input
                type="number"
                value={settings.nesting_part_spacing}
                onChange={(e) => updateSetting('nesting_part_spacing', Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label>Time Limit (s)</Label>
              <Input
                type="number"
                value={settings.nesting_time_limit}
                onChange={(e) => updateSetting('nesting_time_limit', Number(e.target.value))}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
