'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useWorkshopStore } from '@/stores/workshopStore';
import { getClients, deleteClient } from '@/lib/supabase/clients';
import type { WorkshopClient } from '@/lib/types/client';
import AddClientDialog from '@/components/clients/AddClientDialog';
import { useI18n } from '@/lib/i18n';
import { Plus, Search, Loader2, Trash2, Users } from 'lucide-react';

export default function ClientsPage() {
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();
  const [clients, setClients] = useState<WorkshopClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const loadClients = useCallback(async () => {
    if (!currentWorkshop) return;
    setLoading(true);
    try {
      const data = await getClients(currentWorkshop.workshop_id);
      setClients(data);
    } catch (err) {
      console.error('Failed to load clients:', err);
    } finally {
      setLoading(false);
    }
  }, [currentWorkshop]);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  const filtered = clients.filter((c) =>
    c.company_name.toLowerCase().includes(search.toLowerCase())
  );

  const handleDelete = async (client: WorkshopClient) => {
    if (!currentWorkshop || !client.row_id) return;
    if (!window.confirm(t.clients.deleteConfirm)) return;
    try {
      await deleteClient(currentWorkshop.workshop_id, client.row_id);
      await loadClients();
    } catch (err) {
      console.error('Failed to delete client:', err);
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t.clients.title}</h1>
        <Button onClick={() => setShowAdd(true)}>
          <Plus className="mr-2 h-4 w-4" />
          {t.clients.addClient}
        </Button>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={t.clients.searchClients}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center h-32">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <Users className="h-8 w-8 mb-2" />
              <p>{search ? t.clients.noClients : t.clients.noClients}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.clients.companyName}</TableHead>
                  <TableHead>{t.clients.phone}</TableHead>
                  <TableHead>{t.clients.email}</TableHead>
                  <TableHead>{t.clients.businessNo}</TableHead>
                  <TableHead>{t.clients.quotePrefix}</TableHead>
                  <TableHead className="w-[80px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((client) => (
                  <TableRow key={client.row_id || client.id}>
                    <TableCell className="font-medium">{client.company_name}</TableCell>
                    <TableCell>{client.phone || '\u2014'}</TableCell>
                    <TableCell>{client.email || '\u2014'}</TableCell>
                    <TableCell>{client.business_no || '\u2014'}</TableCell>
                    <TableCell>
                      {client.quote_prefix ? (
                        <Badge variant="outline">{client.quote_prefix}</Badge>
                      ) : '\u2014'}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                        onClick={() => handleDelete(client)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Client Dialog */}
      {currentWorkshop && (
        <AddClientDialog
          open={showAdd}
          onOpenChange={setShowAdd}
          workshopId={currentWorkshop.workshop_id}
          onClientCreated={() => {
            setShowAdd(false);
            loadClients();
          }}
        />
      )}
    </div>
  );
}
