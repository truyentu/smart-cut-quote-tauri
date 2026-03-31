'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { Plus, FileText, Loader2 } from 'lucide-react';
import NewQuoteDialog from '@/components/quotes/NewQuoteDialog';

interface Quote {
  id: string;
  quote_number: string;
  client_name: string;
  status: string;
  total_cost: number;
  created_at: string;
}

export default function QuotesPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const [showNewQuote, setShowNewQuote] = useState(false);

  useEffect(() => {
    if (!currentWorkshop) return;

    const loadQuotes = async () => {
      try {
        const { data, error } = await supabase
          .from('workshop_quotes')
          .select('id, quote_number, status, data, created_at')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .order('created_at', { ascending: false })
          .limit(50);

        if (error) {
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
        console.warn('Could not load quotes:', err);
        setQuotes([]);
      } finally {
        setLoading(false);
      }
    };
    loadQuotes();
  }, [currentWorkshop]);

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('vi-VN');
  };

  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');

  const statusColor = (status: string) => {
    switch (status) {
      case 'sent': return 'default' as const;
      case 'accepted': return 'default' as const;
      case 'draft': return 'secondary' as const;
      case 'rejected': return 'destructive' as const;
      default: return 'outline' as const;
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Quotes</h1>
        <Button onClick={() => setShowNewQuote(true)}>
          <Plus className="mr-2 h-4 w-4" /> New Quote
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center h-32">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : quotes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <FileText className="h-8 w-8 mb-2" />
              <p>No quotes yet. Create your first quote.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quote #</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quotes.map((quote) => (
                  <TableRow
                    key={quote.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => router.push(`/quotes/${quote.id}`)}
                  >
                    <TableCell className="font-medium">{quote.quote_number}</TableCell>
                    <TableCell>{quote.client_name}</TableCell>
                    <TableCell>
                      <Badge variant={statusColor(quote.status)}>
                        {quote.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(quote.total_cost)} ₫
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(quote.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <NewQuoteDialog open={showNewQuote} onOpenChange={setShowNewQuote} />
    </div>
  );
}
