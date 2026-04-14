'use client';

import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useI18n } from '@/lib/i18n';
import { GeneralSettings } from '@/components/settings/GeneralSettings';
import { MaterialsSettings } from '@/components/settings/MaterialsSettings';
import { MachinesSettings } from '@/components/settings/MachinesSettings';
import { OperationsSettings } from '@/components/settings/OperationsSettings';
import { CuttingPricesSettings } from '@/components/settings/CuttingPricesSettings';
import { Settings, Layers, Cpu, Wrench, Scissors } from 'lucide-react';

export default function SettingsPage() {
  const { t } = useI18n();

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">{t.nav.settings}</h1>

      <Tabs defaultValue="general" className="w-full">
        <TabsList>
          <TabsTrigger value="general" className="gap-1.5">
            <Settings className="h-4 w-4" />
            {t.nav.general}
          </TabsTrigger>
          <TabsTrigger value="materials" className="gap-1.5">
            <Layers className="h-4 w-4" />
            {t.nav.materials}
          </TabsTrigger>
          <TabsTrigger value="cutting-prices" className="gap-1.5">
            <Scissors className="h-4 w-4" />
            {t.cuttingPrices.title}
          </TabsTrigger>
          <TabsTrigger value="machines" className="gap-1.5">
            <Cpu className="h-4 w-4" />
            {t.nav.machines}
          </TabsTrigger>
          <TabsTrigger value="operations" className="gap-1.5">
            <Wrench className="h-4 w-4" />
            {t.nav.operations}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="mt-4">
          <GeneralSettings />
        </TabsContent>

        <TabsContent value="materials" className="mt-4">
          <MaterialsSettings />
        </TabsContent>

        <TabsContent value="cutting-prices" className="mt-4">
          <CuttingPricesSettings />
        </TabsContent>

        <TabsContent value="machines" className="mt-4">
          <MachinesSettings />
        </TabsContent>

        <TabsContent value="operations" className="mt-4">
          <OperationsSettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}
