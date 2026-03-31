'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useQuoteStore } from '@/stores/quoteStore';
import { supabase } from '@/lib/supabase/client';
import { useI18n } from '@/lib/i18n';
import { useRouter } from 'next/navigation';
import NewQuoteDialog from '@/components/quotes/NewQuoteDialog';
import {
  FileText, Package, Calculator, TrendingUp,
  Plus, Loader2, Send, Check, X, ArrowRight,
} from 'lucide-react';

interface DashboardQuote {
  id: string;
  quote_number: string;
  client_name: string;
  status: string;
  total_cost: number;
  created_at: string;
}

export default function DashboardPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const files = useQuoteStore((s) => s.files);
  const { t } = useI18n();
  const router = useRouter();

  const [quotes, setQuotes] = useState<DashboardQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewQuote, setShowNewQuote] = useState(false);

  const loadQuotes = useCallback(async () => {
    if (!currentWorkshop) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('workshop_quotes')
        .select('id, quote_number, status, data, created_at')
        .eq('workshop_id', currentWorkshop.workshop_id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        // Silently handle - table may not exist in dev mode
        console.warn('Could not load quotes:', error.message);
        setQuotes([]);
        return;
      }

      setQuotes((data || []).map((q: any) => ({
        id: q.id,
        quote_number: q.quote_number || '—',
        client_name: q.data?.clientName || 'Unknown',
        status: q.status || 'draft',
        total_cost: q.data?.totalCost || 0,
        created_at: q.created_at,
      })));
    } catch (err) {
      // Network/connection errors - don't crash the page
      console.warn('Could not load quotes:', err);
      setQuotes([]);
    } finally {
      setLoading(false);
    }
  }, [currentWorkshop]);

  useEffect(() => {
    loadQuotes();
  }, [loadQuotes]);

  // Computed stats
  const activeQuotes = quotes.filter((q) => q.status === 'sent' || q.status === 'accepted').length;
  const totalRevenue = quotes
    .filter((q) => q.status === 'accepted')
    .reduce((sum, q) => sum + q.total_cost, 0);
  const totalQty = files.reduce((sum, f) => sum + (f.quantity || 0), 0);

  const stats = [
    {
      title: t.dashboard.stats.activeQuotes,
      value: activeQuotes.toString(),
      description: t.dashboard.stats.activeDesc,
      icon: FileText,
    },
    {
      title: t.dashboard.stats.totalRevenue,
      value: totalRevenue > 0 ? `${(totalRevenue / 1_000_000).toFixed(1)}M` : '—',
      description: t.dashboard.stats.revenueDesc,
      icon: TrendingUp,
    },
    {
      title: t.dashboard.stats.partsInSession,
      value: files.length > 0 ? `${files.length} (${totalQty})` : '—',
      description: t.dashboard.stats.sessionDesc,
      icon: Package,
    },
    {
      title: t.dashboard.stats.totalQuotes,
      value: quotes.length.toString(),
      description: t.dashboard.stats.quotesDesc,
      icon: Calculator,
    },
  ];

  // Status update
  const updateQuoteStatus = async (quoteId: string, newStatus: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const { error } = await supabase
        .from('workshop_quotes')
        .update({ status: newStatus })
        .eq('id', quoteId);
      if (error) throw error;
      await loadQuotes();
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const formatDate = (dateStr: string) => new Date(dateStr).toLocaleDateString('vi-VN');
  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');

  const statusLabel = (status: string) => {
    const map: Record<string, string> = {
      draft: t.dashboard.draft,
      sent: t.dashboard.sent,
      accepted: t.dashboard.accepted,
      rejected: t.dashboard.rejected,
    };
    return map[status] || status;
  };

  const statusVariant = (status: string) => {
    switch (status) {
      case 'accepted': return 'default' as const;
      case 'sent': return 'secondary' as const;
      case 'rejected': return 'destructive' as const;
      default: return 'outline' as const;
    }
  };

  const recentQuotes = quotes.slice(0, 10);

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t.dashboard.title}</h1>
          <p className="text-muted-foreground">
            {t.dashboard.welcome} {currentWorkshop?.workshop_name || 'SmartCut'}
          </p>
        </div>
        <Button onClick={() => setShowNewQuote(true)}>
          <Plus className="mr-2 h-4 w-4" />
          {t.dashboard.newQuote}
        </Button>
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

      {/* Recent Quotes Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-lg">{t.dashboard.recentQuotes}</CardTitle>
            <CardDescription>{quotes.length} {t.dashboard.stats.quotesDesc.toLowerCase()}</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={() => router.push('/quotes')}>
            {t.dashboard.viewAll} <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center h-32">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : recentQuotes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <FileText className="h-8 w-8 mb-2" />
              <p className="font-medium">{t.dashboard.noQuotes}</p>
              <p className="text-sm">{t.dashboard.noQuotesDesc}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.dashboard.quoteNo}</TableHead>
                  <TableHead>{t.dashboard.client}</TableHead>
                  <TableHead>{t.dashboard.status}</TableHead>
                  <TableHead className="text-right">{t.dashboard.total}</TableHead>
                  <TableHead>{t.dashboard.date}</TableHead>
                  <TableHead className="w-[140px]">{t.dashboard.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentQuotes.map((quote) => (
                  <TableRow
                    key={quote.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => router.push(`/quotes/${quote.id}`)}
                  >
                    <TableCell className="font-medium">{quote.quote_number}</TableCell>
                    <TableCell>{quote.client_name}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(quote.status)}>
                        {statusLabel(quote.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(quote.total_cost)} ₫
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(quote.created_at)}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                        {quote.status === 'draft' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={(e) => updateQuoteStatus(quote.id, 'sent', e)}
                          >
                            <Send className="h-3 w-3 mr-1" />
                            {t.dashboard.markSent}
                          </Button>
                        )}
                        {quote.status === 'sent' && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs text-green-600 hover:text-green-700"
                              onClick={(e) => updateQuoteStatus(quote.id, 'accepted', e)}
                            >
                              <Check className="h-3 w-3 mr-1" />
                              {t.dashboard.accept}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs text-red-600 hover:text-red-700"
                              onClick={(e) => updateQuoteStatus(quote.id, 'rejected', e)}
                            >
                              <X className="h-3 w-3 mr-1" />
                              {t.dashboard.reject}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Quick Actions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t.dashboard.quickActions}</CardTitle>
          <CardDescription>{t.dashboard.quickActionsDesc}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <a href="/parts" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <Package className="h-4 w-4" />
              {t.nav.parts}
            </a>
            <a href="/nesting" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <Calculator className="h-4 w-4" />
              {t.nav.nesting}
            </a>
            <a href="/quotes" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <FileText className="h-4 w-4" />
              {t.nav.quotes}
            </a>
            <a href="/settings" className="inline-flex items-center gap-2 px-4 py-2 rounded-md border hover:bg-muted transition-colors">
              <TrendingUp className="h-4 w-4" />
              {t.nav.settings}
            </a>
          </div>
        </CardContent>
      </Card>

      <NewQuoteDialog open={showNewQuote} onOpenChange={setShowNewQuote} />
    </div>
  );
}
