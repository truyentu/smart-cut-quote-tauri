'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { supabase } from '@/lib/supabase/client';
import { ArrowLeft, Loader2, Send, Check, X } from 'lucide-react';

interface QuoteData {
  clientName?: string;
  clientPhone?: string;
  files?: {
    id: string;
    name: string;
    quantity: number;
    materialGroup?: string;
    materialGrade?: string;
    materialThickness?: number;
    unitFabricationCost?: number;
    totalFabricationCost?: number;
  }[];
  nestingResult?: {
    utilization: number;
    stripWidth: number;
    stripHeight: number;
  };
  materialCostsByType?: {
    materialGroup: string;
    grade: string;
    thickness: number;
    area: number;
    totalCost: number;
  }[];
  totalFabricationCost?: number;
  totalMaterialCost?: number;
  totalCost?: number;
}

interface QuoteRecord {
  id: string;
  quote_number: string;
  status: string;
  data: QuoteData;
  created_at: string;
  updated_at: string;
}

export default function QuoteDetailPage() {
  const params = useParams();
  const router = useRouter();
  const quoteId = params.id as string;

  const [quote, setQuote] = useState<QuoteRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!quoteId) return;

    const loadQuote = async () => {
      try {
        const { data, error: fetchError } = await supabase
          .from('workshop_quotes')
          .select('*')
          .eq('id', quoteId)
          .single();

        if (fetchError) throw fetchError;
        setQuote(data as QuoteRecord);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to load quote';
        setError(message);
      } finally {
        setLoading(false);
      }
    };

    loadQuote();
  }, [quoteId]);

  const handleStatusChange = async (newStatus: string) => {
    if (!quote) return;
    setUpdating(true);

    try {
      const { error: updateError } = await supabase
        .from('workshop_quotes')
        .update({ status: newStatus })
        .eq('id', quote.id);

      if (updateError) throw updateError;
      setQuote({ ...quote, status: newStatus });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update status';
      setError(message);
    } finally {
      setUpdating(false);
    }
  };

  const formatCurrency = (val: number) =>
    val.toLocaleString('vi-VN');

  const formatDate = (dateStr: string) =>
    new Date(dateStr).toLocaleString('vi-VN');

  const statusColor = (status: string) => {
    switch (status) {
      case 'sent': return 'default' as const;
      case 'accepted': return 'default' as const;
      case 'draft': return 'secondary' as const;
      case 'rejected': return 'destructive' as const;
      default: return 'outline' as const;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !quote) {
    return (
      <div className="p-6 space-y-4">
        <Button variant="ghost" onClick={() => router.push('/quotes')}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Quotes
        </Button>
        <Card>
          <CardContent className="py-8 text-center text-destructive">
            {error || 'Quote not found'}
          </CardContent>
        </Card>
      </div>
    );
  }

  const data = quote.data || {};
  const files = data.files || [];
  const materialCosts = data.materialCostsByType || [];
  const totalFab = data.totalFabricationCost || 0;
  const totalMat = data.totalMaterialCost || 0;
  const totalCost = data.totalCost || 0;

  return (
    <div className="p-6 space-y-4 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => router.push('/quotes')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold">{quote.quote_number}</h1>
            <p className="text-sm text-muted-foreground">
              {data.clientName || 'No client'} • Created {formatDate(quote.created_at)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={statusColor(quote.status)} className="text-sm">
            {quote.status}
          </Badge>

          {quote.status === 'draft' && (
            <Button
              size="sm"
              onClick={() => handleStatusChange('sent')}
              disabled={updating}
            >
              <Send className="mr-1 h-3 w-3" /> Mark Sent
            </Button>
          )}
          {quote.status === 'sent' && (
            <>
              <Button
                size="sm"
                variant="default"
                onClick={() => handleStatusChange('accepted')}
                disabled={updating}
              >
                <Check className="mr-1 h-3 w-3" /> Accept
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => handleStatusChange('rejected')}
                disabled={updating}
              >
                <X className="mr-1 h-3 w-3" /> Reject
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Cost Summary */}
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Fabrication</p>
            <p className="text-xl font-bold font-mono">{formatCurrency(totalFab)} ₫</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Material</p>
            <p className="text-xl font-bold font-mono">{formatCurrency(totalMat)} ₫</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total</p>
            <p className="text-2xl font-bold font-mono text-primary">{formatCurrency(totalCost)} ₫</p>
          </CardContent>
        </Card>
      </div>

      {/* Nesting Info */}
      {data.nestingResult && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm">Nesting</CardTitle>
          </CardHeader>
          <CardContent className="flex gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">Utilization:</span>{' '}
              <span className="font-medium">
                {(data.nestingResult.utilization * 100).toFixed(1)}%
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Strip:</span>{' '}
              <span className="font-medium">
                {data.nestingResult.stripWidth} × {data.nestingResult.stripHeight} mm
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Parts Table */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm">Parts ({files.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part Name</TableHead>
                <TableHead>Material</TableHead>
                <TableHead className="text-center">Qty</TableHead>
                <TableHead className="text-right">Unit Cost</TableHead>
                <TableHead className="text-right">Total Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {files.map((file) => (
                <TableRow key={file.id}>
                  <TableCell className="font-medium">{file.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {file.materialGroup || '—'}{' '}
                    {file.materialGrade || ''}{' '}
                    {file.materialThickness ? `${file.materialThickness}mm` : ''}
                  </TableCell>
                  <TableCell className="text-center">{file.quantity}</TableCell>
                  <TableCell className="text-right font-mono">
                    {file.unitFabricationCost
                      ? `${formatCurrency(file.unitFabricationCost)} ₫`
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {file.totalFabricationCost
                      ? `${formatCurrency(file.totalFabricationCost)} ₫`
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Material Costs Breakdown */}
      {materialCosts.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm">Material Costs</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Material</TableHead>
                  <TableHead>Thickness</TableHead>
                  <TableHead className="text-right">Area (m²)</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {materialCosts.map((mc, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      {mc.materialGroup} {mc.grade}
                    </TableCell>
                    <TableCell>{mc.thickness}mm</TableCell>
                    <TableCell className="text-right font-mono">{mc.area}</TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(mc.totalCost)} ₫
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
