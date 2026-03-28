'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Search, Plus, X, User, Building2, Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useQuoteStore } from '@/stores/quoteStore';
import { searchClients } from '@/lib/supabase/clients';
import type { WorkshopClient } from '@/lib/types/client';
import AddClientDialog from '@/components/clients/AddClientDialog';

interface NewQuoteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function NewQuoteDialog({ open, onOpenChange }: NewQuoteDialogProps) {
  const { t } = useI18n();
  const router = useRouter();
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const setClient = useQuoteStore((s) => s.setClient);
  const resetForNewQuote = useQuoteStore((s) => s.resetForNewQuote);

  const workshopId = currentWorkshop?.workshop_id ?? '';

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WorkshopClient[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedClient, setSelectedClient] = useState<WorkshopClient | null>(null);
  const [isWalkIn, setIsWalkIn] = useState(false);
  const [addClientOpen, setAddClientOpen] = useState(false);

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setQuery('');
      setResults([]);
      setSelectedClient(null);
      setIsWalkIn(false);
      setSearching(false);
    }
  }, [open]);

  // Debounced search
  useEffect(() => {
    if (!query.trim() || !workshopId) {
      setResults([]);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const data = await searchClients(workshopId, query);
        setResults(data);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, workshopId]);

  const handleSelectClient = useCallback((client: WorkshopClient) => {
    setSelectedClient(client);
    setIsWalkIn(false);
  }, []);

  const handleWalkIn = useCallback(() => {
    setIsWalkIn(true);
    setSelectedClient(null);
  }, []);

  const handleClientCreated = useCallback((client: WorkshopClient) => {
    setSelectedClient(client);
    setIsWalkIn(false);
    setAddClientOpen(false);
  }, []);

  const handleStartQuote = useCallback(() => {
    resetForNewQuote();
    setClient(selectedClient);
    router.push('/parts');
    onOpenChange(false);
  }, [resetForNewQuote, setClient, selectedClient, router, onOpenChange]);

  const canStart = selectedClient !== null || isWalkIn;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t.newQuote.title}</DialogTitle>
          </DialogHeader>

          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.newQuote.searchClient}
              className="pl-9"
            />
            {searching && (
              <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            )}
          </div>

          {/* Selected Client Display */}
          {selectedClient && (
            <Card className="border-green-500 border-2">
              <CardContent className="flex items-center justify-between p-3">
                <div className="flex items-center gap-3">
                  <Building2 className="h-5 w-5 text-green-600" />
                  <div>
                    <p className="font-semibold text-sm">{selectedClient.company_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[selectedClient.phone, selectedClient.email]
                        .filter(Boolean)
                        .join(' \u2022 ')}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setSelectedClient(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Walk-in Selected */}
          {isWalkIn && !selectedClient && (
            <Card className="border-green-500 border-2">
              <CardContent className="flex items-center justify-between p-3">
                <div className="flex items-center gap-3">
                  <User className="h-5 w-5 text-green-600" />
                  <p className="font-semibold text-sm">{t.newQuote.walkIn}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setIsWalkIn(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Search Results */}
          {!selectedClient && !isWalkIn && (
            <div className="max-h-60 space-y-2 overflow-y-auto">
              {/* Walk-in Option */}
              <Card
                className="cursor-pointer border-dashed hover:bg-accent/50 transition-colors"
                onClick={handleWalkIn}
              >
                <CardContent className="flex items-center gap-3 p-3">
                  <User className="h-5 w-5 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground font-medium">
                    {t.newQuote.walkIn}
                  </p>
                </CardContent>
              </Card>

              {/* Client Results */}
              {results.map((client) => (
                <Card
                  key={client.id}
                  className="cursor-pointer hover:bg-accent/50 transition-colors"
                  onClick={() => handleSelectClient(client)}
                >
                  <CardContent className="flex items-center gap-3 p-3">
                    <Building2 className="h-5 w-5 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm truncate">
                        {client.company_name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {[client.phone, client.email].filter(Boolean).join(' \u2022 ')}
                      </p>
                    </div>
                    {client.quote_prefix && (
                      <Badge variant="secondary" className="text-xs">
                        {client.quote_prefix}
                      </Badge>
                    )}
                  </CardContent>
                </Card>
              ))}

              {/* No Results */}
              {query.trim() && !searching && results.length === 0 && (
                <p className="py-3 text-center text-sm text-muted-foreground">
                  {t.newQuote.noResults}
                </p>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-between pt-2 border-t">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAddClientOpen(true)}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              {t.newQuote.createNewClient}
            </Button>
            <Button onClick={handleStartQuote} disabled={!canStart}>
              {t.newQuote.startQuote}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Nested AddClientDialog */}
      {workshopId && (
        <AddClientDialog
          open={addClientOpen}
          onOpenChange={setAddClientOpen}
          workshopId={workshopId}
          onClientCreated={handleClientCreated}
        />
      )}
    </>
  );
}
