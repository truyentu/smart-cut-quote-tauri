'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useQuoteStore } from '@/stores/quoteStore';
import { FileText, Package, Calculator, TrendingUp } from 'lucide-react';

export default function DashboardPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const files = useQuoteStore((s) => s.files);

  const stats = [
    {
      title: 'Active Quotes',
      value: '—',
      description: 'Quotes in progress',
      icon: FileText,
    },
    {
      title: 'Parts in Library',
      value: files.length.toString(),
      description: 'Current session',
      icon: Package,
    },
    {
      title: 'Total Quantity',
      value: files.reduce((sum, f) => sum + (f.quantity || 0), 0).toString(),
      description: 'Parts to produce',
      icon: Calculator,
    },
    {
      title: 'Workshop',
      value: currentWorkshop?.workshop_name || '—',
      description: currentWorkshop?.role || '',
      icon: TrendingUp,
    },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <p className="text-muted-foreground">
          Welcome to {currentWorkshop?.workshop_name || 'SmartCut'}
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.title}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {stat.title}
              </CardTitle>
              <stat.icon className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stat.value}</div>
              <p className="text-xs text-muted-foreground">{stat.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Quick Actions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Quick Actions</CardTitle>
          <CardDescription>Common tasks for your workshop</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <a href="/parts" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <Package className="h-4 w-4" />
              Part Library
            </a>
            <a href="/nesting" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <Calculator className="h-4 w-4" />
              Nesting
            </a>
            <a href="/quotes" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <FileText className="h-4 w-4" />
              Quotes
            </a>
            <a href="/settings" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <TrendingUp className="h-4 w-4" />
              Settings
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
