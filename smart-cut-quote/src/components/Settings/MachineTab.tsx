/**
 * Machine Configuration Tab
 * CRUD interface for managing machines
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Typography,
  Alert,
  Snackbar,
  Tooltip,
  Paper,
  Stack,
  Drawer,
  Divider,
  InputAdornment,
} from '@mui/material';
import { DataGrid, GridColDef, GridActionsCellItem } from '@mui/x-data-grid';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import SaveIcon from '@mui/icons-material/Save';
import CloseIcon from '@mui/icons-material/Close';

import {
  getAllMachines,
  createMachine,
  updateMachine,
  deleteMachine,
  Machine,
  MachineInput,
} from '../../services/database';
import { useI18n } from '../../i18n';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface MachineFormData {
  name: string;
  hourly_rate: string;
  max_sheet_width: string;
  max_sheet_length: string;
  power_kw: string;
}

const initialFormData: MachineFormData = {
  name: '',
  hourly_rate: '',
  max_sheet_width: '1500',
  max_sheet_length: '6000',
  power_kw: '',
};

export default function MachineTab() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<MachineFormData>(initialFormData);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mobileSearch, setMobileSearch] = useState('');
  const [quickMachine, setQuickMachine] = useState<Machine | null>(null);
  const [quickHourlyRate, setQuickHourlyRate] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  const loadMachines = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAllMachines();
      setMachines(data);
    } catch (err: any) {
      setError(err.message || t.settings.failedToLoad);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMachines();
  }, [loadMachines]);

  const handleOpenDialog = (machine?: Machine) => {
    if (machine) {
      setEditingId(machine.id);
      setFormData({
        name: machine.name,
        hourly_rate: machine.hourly_rate.toString(),
        max_sheet_width: machine.max_sheet_width?.toString() || '',
        max_sheet_length: machine.max_sheet_length?.toString() || '',
        power_kw: machine.power_kw?.toString() || '',
      });
    } else {
      setEditingId(null);
      setFormData(initialFormData);
    }
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingId(null);
    setFormData(initialFormData);
  };

  const handleInputChange = (field: keyof MachineFormData) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setFormData((prev) => ({
      ...prev,
      [field]: e.target.value,
    }));
  };

  const handleSave = async () => {
    try {
      const input: MachineInput = {
        name: formData.name,
        hourly_rate: parseFloat(formData.hourly_rate),
        max_sheet_width: formData.max_sheet_width ? parseFloat(formData.max_sheet_width) : undefined,
        max_sheet_length: formData.max_sheet_length ? parseFloat(formData.max_sheet_length) : undefined,
        power_kw: formData.power_kw ? parseFloat(formData.power_kw) : undefined,
      };

      if (editingId) {
        await updateMachine(editingId, input);
        setSuccess('Machine updated successfully');
      } else {
        await createMachine(input);
        setSuccess('Machine created successfully');
      }

      handleCloseDialog();
      loadMachines();
    } catch (err: any) {
      setError(err.message || 'Failed to save machine');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t.settings.confirmDeleteMachine)) return;

    try {
      await deleteMachine(id);
      setSuccess('Machine deleted successfully');
      loadMachines();
    } catch (err: any) {
      setError(err.message || 'Failed to delete machine');
    }
  };

  const columns: GridColDef[] = [
    { field: 'name', headerName: t.settings.machineName, width: 200 },
    {
      field: 'hourly_rate',
      headerName: t.settings.hourlyRateDollar,
      width: 130,
      type: 'number',
      valueFormatter: (value: number) => `$${value.toFixed(2)}/hr`,
    },
    { field: 'max_sheet_width', headerName: t.settings.maxWidthMm, width: 130, type: 'number' },
    { field: 'max_sheet_length', headerName: t.settings.maxLengthMm, width: 130, type: 'number' },
    { field: 'power_kw', headerName: t.settings.powerKw, width: 100, type: 'number' },
    {
      field: 'actions',
      type: 'actions',
      headerName: t.common.actions,
      width: 100,
      getActions: (params) => [
        <GridActionsCellItem icon={<EditIcon />} label={t.common.edit} onClick={() => handleOpenDialog(params.row)} />,
        <GridActionsCellItem icon={<DeleteIcon />} label={t.common.delete} onClick={() => handleDelete(params.row.id)} />,
      ],
    },
  ];

  const filteredMachines = useMemo(() => {
    const q = mobileSearch.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter((m) => m.name.toLowerCase().includes(q));
  }, [machines, mobileSearch]);

  const handleSaveQuickMachine = async () => {
    if (!quickMachine) return;
    try {
      setSavingQuick(true);
      await updateMachine(quickMachine.id, {
        name: quickMachine.name,
        hourly_rate: parseFloat(quickHourlyRate) || 0,
        max_sheet_width: quickMachine.max_sheet_width,
        max_sheet_length: quickMachine.max_sheet_length,
        power_kw: quickMachine.power_kw,
      });
      setQuickMachine(null);
      setSuccess(isVi ? 'Đã cập nhật giá giờ máy' : 'Machine rate updated');
      loadMachines();
    } catch (err: any) {
      setError(err.message || 'Failed to save machine');
    } finally {
      setSavingQuick(false);
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, gap: 1 }}>
        <Typography variant={isMobile ? 'subtitle1' : 'h6'} fontWeight={isMobile ? 700 : undefined}>
          {t.settings.machines}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title={t.common.refresh}>
            <IconButton onClick={loadMachines} size={isMobile ? 'small' : 'medium'}><RefreshIcon /></IconButton>
          </Tooltip>
          <Button
            variant="contained"
            size={isMobile ? 'small' : 'medium'}
            startIcon={<AddIcon />}
            onClick={() => handleOpenDialog()}
            sx={isMobile ? { minHeight: 38, borderRadius: 2 } : undefined}
          >
            {t.settings.addMachine}
          </Button>
        </Box>
      </Box>

      {isMobile ? (
        <Stack spacing={1.25} sx={{ pb: 2 }}>
          <TextField
            size="small"
            fullWidth
            placeholder={isVi ? 'Tìm máy cắt...' : 'Search machines...'}
            value={mobileSearch}
            onChange={(e) => setMobileSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />

          <Stack spacing={1} data-testid="settings-machines-mobile-cards">
            {filteredMachines.map((machine) => (
              <Paper
                key={machine.id}
                variant="outlined"
                sx={{ p: 1.25, borderRadius: 2, borderColor: '#E2E8F0', bgcolor: '#FFFFFF' }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" fontWeight={800} noWrap>
                      {machine.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {machine.max_sheet_width || '—'}×{machine.max_sheet_length || '—'}mm
                      {machine.power_kw ? ` • ${machine.power_kw} kW` : ''}
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<EditIcon fontSize="small" />}
                    onClick={() => {
                      setQuickMachine(machine);
                      setQuickHourlyRate(String(machine.hourly_rate ?? 0));
                    }}
                    data-testid={`settings-machine-quick-edit-${machine.id}`}
                    sx={{ minHeight: 36, borderRadius: 1.75, fontWeight: 700, flexShrink: 0 }}
                  >
                    {isVi ? 'Sửa giá' : 'Edit Rate'}
                  </Button>
                </Box>
                <Box sx={{ mt: 0.75, pt: 0.75, borderTop: '1px dashed #E2E8F0', display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary">{t.settings.hourlyRate}:</Typography>
                  <Typography variant="body2" fontWeight={800} color="primary">
                    {machine.hourly_rate.toLocaleString()}/hr
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Stack>
        </Stack>
      ) : (
        <Box sx={{ height: 400, width: '100%' }}>
          <DataGrid
            rows={machines}
            columns={columns}
            loading={loading}
            pageSizeOptions={[10, 25]}
            initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
            disableRowSelectionOnClick
          />
        </Box>
      )}

      {/* Mobile Quick Rate Bottom Sheet */}
      <Drawer
        anchor="bottom"
        open={Boolean(quickMachine)}
        onClose={() => !savingQuick && setQuickMachine(null)}
        PaperProps={{
          'data-testid': 'settings-machine-quick-sheet',
          sx: { borderTopLeftRadius: 16, borderTopRightRadius: 16, pb: 'env(safe-area-inset-bottom, 0px)' },
        }}
      >
        {quickMachine && (
          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={800}>
                  {isVi ? 'Sửa nhanh giá giờ máy' : 'Quick Edit Machine Rate'}
                </Typography>
                <Typography variant="caption" color="text.secondary">{quickMachine.name}</Typography>
              </Box>
              <IconButton size="small" onClick={() => setQuickMachine(null)} aria-label="Close">
                <CloseIcon />
              </IconButton>
            </Box>
            <Divider sx={{ mb: 2 }} />
            <Stack spacing={1.5}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t.settings.hourlyRate}
                value={quickHourlyRate}
                onChange={(e) => setQuickHourlyRate(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  variant="outlined"
                  onClick={() => {
                    const m = quickMachine;
                    setQuickMachine(null);
                    handleOpenDialog(m);
                  }}
                  sx={{ minHeight: 44, borderRadius: 2 }}
                >
                  {isVi ? 'Sửa đầy đủ' : 'Full Edit'}
                </Button>
                <Button
                  fullWidth
                  variant="contained"
                  startIcon={<SaveIcon />}
                  disabled={savingQuick}
                  onClick={() => void handleSaveQuickMachine()}
                  sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
                >
                  {isVi ? 'Lưu giá mới' : 'Save Rate'}
                </Button>
              </Box>
            </Stack>
          </Box>
        )}
      </Drawer>

      <Dialog open={dialogOpen} onClose={handleCloseDialog} maxWidth="sm" fullWidth fullScreen={isMobile}>
        <DialogTitle>{editingId ? t.settings.editMachine : t.settings.addNewMachine}</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gap: 2, mt: 1 }}>
            <TextField label={t.settings.machineName} value={formData.name} onChange={handleInputChange('name')} required />
            <TextField label={t.settings.hourlyRate} value={formData.hourly_rate} onChange={handleInputChange('hourly_rate')} type="number" required slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
            <TextField label={t.settings.maxSheetWidthMm} value={formData.max_sheet_width} onChange={handleInputChange('max_sheet_width')} type="number" slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
            <TextField label={t.settings.maxSheetLengthMm} value={formData.max_sheet_length} onChange={handleInputChange('max_sheet_length')} type="number" slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
            <TextField label={t.settings.powerKw} value={formData.power_kw} onChange={handleInputChange('power_kw')} type="number" slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          </Box>
        </DialogContent>
        <DialogActions sx={isMobile ? { px: 2, pb: 'calc(16px + env(safe-area-inset-bottom, 0px))' } : undefined}>
          <Button onClick={handleCloseDialog}>{t.common.cancel}</Button>
          <Button onClick={handleSave} variant="contained">{editingId ? t.settings.update : t.settings.create}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!error} autoHideDuration={6000} onClose={() => setError(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>
      </Snackbar>
      <Snackbar open={!!success} autoHideDuration={3000} onClose={() => setSuccess(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>
      </Snackbar>
    </Box>
  );
}
