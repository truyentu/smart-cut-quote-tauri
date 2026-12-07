/**
 * ClientQuickPickerBar & ClientQuickPickerSheet
 *
 * Mobile/Tablet quick client picker integrated into FileUpload & Summary:
 * - 1-tap default "KHÁCH LẺ"
 * - Top 3 recent clients
 * - Fast search by Name or Phone (accent-insensitive)
 * - "+ Thêm khách nhanh" requiring ONLY Name + Phone (Email/Address/Tax ID collapsed)
 * - Link to full `/client` page
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import SearchIcon from '@mui/icons-material/Search';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useNavigate } from 'react-router-dom';
import {
  createClient,
  getAllClients,
  type Client as DbClient,
} from '../../services/database';
import { useQuoteStore } from '../../stores/quoteStore';
import type { Client } from '../../types/quote';
import { useI18n } from '../../i18n';

function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function toQuoteClient(c: DbClient): Client {
  return {
    id: c.id,
    name: c.company_name,
    company: c.company_name,
    email: c.email || '',
    phone: c.phone || '',
  };
}

export interface ClientQuickPickerSheetProps {
  open: boolean;
  onClose: () => void;
  onSelected?: (client: Client) => void;
}

export function ClientQuickPickerSheet({
  open,
  onClose,
  onSelected,
}: ClientQuickPickerSheetProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();

  const currentClient = useQuoteStore((s) => s.client);
  const savedQuotes = useQuoteStore((s) => s.savedQuotes);
  const setClient = useQuoteStore((s) => s.setClient);

  const [clients, setClients] = useState<DbClient[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick-add form state (ONLY Name + Phone required!)
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newTaxNo, setNewTaxNo] = useState('');

  const loadClients = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const list = await getAllClients();
      setClients(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setSearch('');
      setShowQuickAdd(false);
      setShowOptionalFields(false);
      setError(null);
      void loadClients();
    }
  }, [open, loadClients]);

  const walkInDbClient = useMemo(() => {
    return clients.find((c) => {
      const n = normalizeVi(c.company_name);
      return c.id === 'cash_sales' || n.includes('khach le') || n.includes('cash sale') || n.includes('walk-in');
    });
  }, [clients]);

  // Top 3 recent non-walk-in clients ordered by recent quote activity, falling back to latest clients
  const recentClients = useMemo(() => {
    const orderedIds: string[] = [];
    const seen = new Set<string>();
    const walkInId = walkInDbClient?.id;

    for (const q of savedQuotes) {
      if (q.clientId && q.clientId !== walkInId && !seen.has(q.clientId)) {
        seen.add(q.clientId);
        orderedIds.push(q.clientId);
      }
    }

    const byId = new Map(clients.map((c) => [c.id, c]));
    const result: DbClient[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) result.push(found);
      if (result.length >= 3) break;
    }

    if (result.length < 3) {
      for (const c of clients) {
        if (c.id === walkInId || result.some((r) => r.id === c.id)) continue;
        result.push(c);
        if (result.length >= 3) break;
      }
    }

    return result;
  }, [clients, savedQuotes, walkInDbClient?.id]);

  const filteredClients = useMemo(() => {
    const q = normalizeVi(search.trim());
    if (!q) return clients.slice(0, 12);
    return clients.filter((c) => {
      const hay = normalizeVi(`${c.company_name} ${c.phone || ''} ${c.email || ''}`);
      return hay.includes(q);
    });
  }, [clients, search]);

  const handleSelectClient = (clientObj: Client) => {
    setClient(clientObj);
    onSelected?.(clientObj);
    onClose();
  };

  const handleSelectWalkIn = () => {
    if (walkInDbClient) {
      handleSelectClient(toQuoteClient(walkInDbClient));
      return;
    }
    handleSelectClient({
      id: 'cash_sales',
      name: isVi ? 'KHÁCH LẺ' : 'Walk-in Client',
      company: isVi ? 'KHÁCH LẺ' : 'Walk-in Client',
    });
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedPhone = newPhone.trim();
    if (!trimmedName) {
      setError(isVi ? 'Vui lòng nhập tên khách hàng.' : 'Please enter client name.');
      return;
    }
    try {
      setSaving(true);
      setError(null);
      const id = await createClient({
        company_name: trimmedName,
        phone: trimmedPhone || undefined,
        email: newEmail.trim() || undefined,
        billing_address_line1: newAddress.trim() || undefined,
        business_no: newTaxNo.trim() || undefined,
        quote_prefix: 'Q',
      });
      const created: Client = {
        id,
        name: trimmedName,
        company: trimmedName,
        phone: trimmedPhone,
        email: newEmail.trim(),
      };
      setNewName('');
      setNewPhone('');
      setNewEmail('');
      setNewAddress('');
      setNewTaxNo('');
      setShowQuickAdd(false);
      handleSelectClient(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={saving ? undefined : onClose}
      data-testid="client-quick-picker-sheet"
      PaperProps={{
        sx: {
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          maxHeight: '86dvh',
          display: 'flex',
          flexDirection: 'column',
          pb: 'env(safe-area-inset-bottom, 0px)',
        },
      }}
    >
      {/* Sheet Header */}
      <Box
        sx={{
          px: 2,
          py: 1.25,
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <Typography variant="subtitle1" fontWeight={700}>
          {showQuickAdd
            ? isVi
              ? '+ Thêm khách hàng nhanh'
              : '+ Quick Add Client'
            : isVi
              ? 'Chọn nhanh khách hàng'
              : 'Quick Client Picker'}
        </Typography>
        <IconButton size="small" onClick={onClose} disabled={saving} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      {/* Sheet Body */}
      <Box sx={{ p: 2, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {error && (
          <Alert severity="error" onClose={() => setError(null)} sx={{ py: 0.25 }}>
            {error}
          </Alert>
        )}

        {showQuickAdd ? (
          <Box component="form" onSubmit={handleQuickCreate} data-testid="client-quick-add-form">
            <Stack spacing={1.5}>
              <TextField
                required
                fullWidth
                size="small"
                label={isVi ? 'Tên khách hàng / Xưởng *' : 'Client / Company Name *'}
                placeholder={isVi ? 'VD: Cơ khí Hoàng Anh' : 'e.g. Hoang Anh Mechanics'}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={saving}
                slotProps={{ htmlInput: { 'data-testid': 'client-quick-add-name' } }}
              />
              <TextField
                fullWidth
                size="small"
                type="tel"
                label={isVi ? 'Số điện thoại / Zalo' : 'Phone / Zalo'}
                placeholder="VD: 0912345678"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                disabled={saving}
                slotProps={{ htmlInput: { 'data-testid': 'client-quick-add-phone', inputMode: 'tel' } }}
              />

              <Button
                type="button"
                size="small"
                color="inherit"
                onClick={() => setShowOptionalFields((v) => !v)}
                endIcon={showOptionalFields ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                sx={{ alignSelf: 'flex-start', textTransform: 'none', color: 'text.secondary' }}
              >
                {isVi ? 'Thông tin thêm (Email, Địa chỉ, MST)' : 'Optional (Email, Address, Tax ID)'}
              </Button>

              <Collapse in={showOptionalFields}>
                <Stack spacing={1.25} sx={{ pt: 0.25 }}>
                  <TextField
                    fullWidth
                    size="small"
                    type="email"
                    label="Email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    disabled={saving}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    label={isVi ? 'Địa chỉ' : 'Address'}
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    disabled={saving}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    label={isVi ? 'Mã số thuế (MST)' : 'Tax ID / Business No.'}
                    value={newTaxNo}
                    onChange={(e) => setNewTaxNo(e.target.value)}
                    disabled={saving}
                  />
                </Stack>
              </Collapse>

              <Stack direction="row" spacing={1} sx={{ pt: 0.5 }}>
                <Button
                  type="button"
                  variant="outlined"
                  color="inherit"
                  onClick={() => setShowQuickAdd(false)}
                  disabled={saving}
                  sx={{ minHeight: 44 }}
                >
                  {isVi ? 'Quay lại' : 'Back'}
                </Button>
                <Button
                  type="submit"
                  variant="contained"
                  fullWidth
                  disabled={saving}
                  data-testid="client-quick-add-submit"
                  sx={{ minHeight: 44, fontWeight: 700 }}
                >
                  {saving ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : isVi ? (
                    'Lưu & Chọn ngay'
                  ) : (
                    'Save & Select'
                  )}
                </Button>
              </Stack>
            </Stack>
          </Box>
        ) : (
          <>
            {/* 1-Tap Default Walk-in + Quick Add Row */}
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
              <Button
                variant={
                  !currentClient ||
                  currentClient.id === 'cash_sales' ||
                  normalizeVi(currentClient.name).includes('khach le')
                    ? 'contained'
                    : 'outlined'
                }
                color="primary"
                onClick={handleSelectWalkIn}
                data-testid="client-quick-walkin-btn"
                sx={{ minHeight: 44, fontWeight: 700, borderRadius: 2, textTransform: 'none' }}
              >
                {isVi ? 'KHÁCH LẺ' : 'Walk-in Client'}
              </Button>
              <Button
                variant="outlined"
                color="success"
                startIcon={<PersonAddIcon />}
                onClick={() => setShowQuickAdd(true)}
                data-testid="client-quick-open-add-btn"
                sx={{ minHeight: 44, fontWeight: 700, borderRadius: 2, textTransform: 'none' }}
              >
                {isVi ? '+ Thêm khách nhanh' : '+ Quick Add'}
              </Button>
            </Box>

            {/* Fast Search by Name or Phone */}
            <TextField
              fullWidth
              size="small"
              placeholder={isVi ? 'Tìm theo Tên hoặc SĐT...' : 'Search by Name or Phone...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              slotProps={{
                htmlInput: { 'data-testid': 'client-quick-search-input' },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                },
              }}
            />

            {/* Top 3 Recent Clients */}
            {!search.trim() && recentClients.length > 0 && (
              <Box data-testid="client-quick-recent-list">
                <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ display: 'block', mb: 0.75 }}>
                  {isVi ? 'KHÁCH GẦN ĐÂY' : 'RECENT CLIENTS'}
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  {recentClients.map((rc) => {
                    const isActive = currentClient?.id === rc.id;
                    return (
                      <Chip
                        key={rc.id}
                        label={rc.phone ? `${rc.company_name} • ${rc.phone}` : rc.company_name}
                        color={isActive ? 'primary' : 'default'}
                        variant={isActive ? 'filled' : 'outlined'}
                        onClick={() => handleSelectClient(toQuoteClient(rc))}
                        sx={{ height: 34, fontWeight: 600, maxWidth: '100%' }}
                      />
                    );
                  })}
                </Box>
              </Box>
            )}

            <Divider />

            {/* Searchable Client List */}
            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
                <CircularProgress size={24} />
              </Box>
            ) : filteredClients.length === 0 ? (
              <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ py: 2 }}>
                {isVi ? 'Không tìm thấy khách hàng phù hợp.' : 'No matching clients found.'}
              </Typography>
            ) : (
              <Stack spacing={0.75}>
                {filteredClients.map((c) => {
                  const isActive = currentClient?.id === c.id;
                  return (
                    <Paper
                      key={c.id}
                      variant="outlined"
                      onClick={() => handleSelectClient(toQuoteClient(c))}
                      sx={{
                        p: 1.25,
                        borderRadius: 2,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 1,
                        borderColor: isActive ? 'primary.main' : 'divider',
                        bgcolor: isActive ? 'rgba(25, 118, 210, 0.06)' : '#ffffff',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" fontWeight={700} noWrap>
                          {c.company_name}
                        </Typography>
                        {c.phone && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {c.phone}
                          </Typography>
                        )}
                      </Box>
                      {isActive && <CheckCircleIcon color="primary" fontSize="small" />}
                    </Paper>
                  );
                })}
              </Stack>
            )}

            <Button
              size="small"
              variant="text"
              endIcon={<OpenInNewIcon fontSize="small" />}
              onClick={() => {
                onClose();
                navigate('/client');
              }}
              sx={{ alignSelf: 'center', textTransform: 'none', mt: 0.5 }}
            >
              {isVi ? 'Mở trang quản lý khách hàng đầy đủ' : 'Open full Client Management'}
            </Button>
          </>
        )}
      </Box>
    </Drawer>
  );
}

export function ClientQuickPickerBar() {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const client = useQuoteStore((s) => s.client);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Paper
        variant="outlined"
        onClick={() => setOpen(true)}
        data-testid="client-quick-picker-trigger"
        sx={{
          px: 1.5,
          py: 1,
          borderRadius: 2,
          bgcolor: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          cursor: 'pointer',
          borderColor: '#CBD5E1',
          '&:active': { bgcolor: '#F8FAFC' },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          <PersonOutlineIcon fontSize="small" color="primary" sx={{ flexShrink: 0 }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.1 }}>
              {isVi ? 'Khách hàng báo giá' : 'Quote Client'}
            </Typography>
            <Typography variant="body2" fontWeight={700} noWrap sx={{ color: '#0F172A' }}>
              {client?.name || (isVi ? 'KHÁCH LẺ' : 'Walk-in Client')}
              {client?.phone ? ` • ${client.phone}` : ''}
            </Typography>
          </Box>
        </Box>
        <Chip
          size="small"
          label={isVi ? 'Đổi' : 'Change'}
          color="primary"
          variant="outlined"
          sx={{ fontWeight: 700, flexShrink: 0 }}
        />
      </Paper>

      <ClientQuickPickerSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
