/**
 * Operations Library Tab
 * CRUD interface for managing operations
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
  MenuItem,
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
  getAllOperations,
  createOperation,
  updateOperation,
  deleteOperation,
  Operation,
  OperationInput,
  OperationCostType,
} from '../../services/database';
import { useI18n } from '../../i18n';
import { formatCurrency } from '../../lib/formatCurrency';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';

function getCostTypeOptions(isVi: boolean): { value: OperationCostType; label: string }[] {
  return [
    { value: 'per_unit', label: isVi ? 'Trọn gói / chi tiết' : 'Per Unit (flat fee)' },
    { value: 'per_area', label: isVi ? 'Theo diện tích (/m²)' : 'Per Area (/m²)' },
    { value: 'per_length', label: isVi ? 'Theo chiều dài (/m)' : 'Per Length (/m)' },
    { value: 'per_count', label: isVi ? 'Theo số lượng (/lỗ, /mối)' : 'Per Count (/piece)' },
    { value: 'time_based', label: isVi ? 'Theo thời gian (phút × giá giờ)' : 'Time Based (min × hourly rate)' },
  ];
}

interface OperationsTabProps {
  onNavigateToPricing?: () => void;
}

interface OperationFormData {
  name: string;
  cost_type: OperationCostType;
  cost: string;
  time_minutes: string;
  description: string;
}

const initialFormData: OperationFormData = {
  name: '',
  cost_type: 'per_unit',
  cost: '',
  time_minutes: '',
  description: '',
};

export default function OperationsTab({ onNavigateToPricing }: OperationsTabProps = {}) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const costTypes = useMemo(() => getCostTypeOptions(isVi), [isVi]);
  const { isMobile } = useResponsiveLayout();
  const [operations, setOperations] = useState<Operation[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<OperationFormData>(initialFormData);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mobileSearch, setMobileSearch] = useState('');
  const [quickOp, setQuickOp] = useState<Operation | null>(null);
  const [quickCost, setQuickCost] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  const loadOperations = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAllOperations();
      setOperations(data);
    } catch (err: any) {
      setError(err.message || t.settings.failedToLoad);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOperations();
  }, [loadOperations]);

  const handleOpenDialog = (operation?: Operation) => {
    if (operation) {
      setEditingId(operation.id);
      setFormData({
        name: operation.name,
        cost_type: operation.cost_type,
        cost: operation.cost.toString(),
        time_minutes: operation.time_minutes?.toString() || '',
        description: operation.description || '',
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

  const handleSave = async () => {
    try {
      const input: OperationInput = {
        name: formData.name,
        cost_type: formData.cost_type,
        cost: parseFloat(formData.cost),
        time_minutes: formData.time_minutes ? parseFloat(formData.time_minutes) : undefined,
        description: formData.description || undefined,
      };

      if (editingId) {
        await updateOperation(editingId, input);
        setSuccess('Operation updated successfully');
      } else {
        await createOperation(input);
        setSuccess('Operation created successfully');
      }

      handleCloseDialog();
      loadOperations();
    } catch (err: any) {
      setError(err.message || 'Failed to save operation');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t.settings.confirmDeleteOperation)) return;

    try {
      await deleteOperation(id);
      setSuccess('Operation deleted successfully');
      loadOperations();
    } catch (err: any) {
      setError(err.message || 'Failed to delete operation');
    }
  };

  const columns: GridColDef[] = [
    { field: 'name', headerName: t.settings.operationName, width: 150 },
    {
      field: 'cost_type',
      headerName: t.settings.costType,
      width: 180,
      valueFormatter: (value: string) => costTypes.find(ct => ct.value === value)?.label || value,
    },
    {
      field: 'cost',
      headerName: t.settings.cost,
      width: 130,
      type: 'number',
      valueFormatter: (value: number) => formatCurrency(value ?? 0),
    },
    { field: 'time_minutes', headerName: t.settings.timeMin, width: 100, type: 'number' },
    { field: 'description', headerName: t.settings.operationDescription, width: 200 },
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

  const filteredOperations = useMemo(() => {
    const q = mobileSearch.trim().toLowerCase();
    if (!q) return operations;
    return operations.filter((op) =>
      `${op.name} ${op.description || ''}`.toLowerCase().includes(q),
    );
  }, [operations, mobileSearch]);

  const handleSaveQuickOp = async () => {
    if (!quickOp) return;
    try {
      setSavingQuick(true);
      await updateOperation(quickOp.id, {
        name: quickOp.name,
        cost_type: quickOp.cost_type,
        cost: parseFloat(quickCost) || 0,
        time_minutes: quickOp.time_minutes,
        description: quickOp.description,
      });
      setQuickOp(null);
      setSuccess(isVi ? 'Đã cập nhật đơn giá nguyên công' : 'Operation cost updated');
      loadOperations();
    } catch (err: any) {
      setError(err.message || 'Failed to save operation');
    } finally {
      setSavingQuick(false);
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, gap: 1 }}>
        <Typography variant={isMobile ? 'subtitle1' : 'h6'} fontWeight={isMobile ? 700 : undefined}>
          {t.settings.operationsLibrary}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title={t.common.refresh}>
            <IconButton onClick={loadOperations} size={isMobile ? 'small' : 'medium'}><RefreshIcon /></IconButton>
          </Tooltip>
          <Button
            variant="contained"
            size={isMobile ? 'small' : 'medium'}
            startIcon={<AddIcon />}
            onClick={() => handleOpenDialog()}
            sx={isMobile ? { minHeight: 38, borderRadius: 2 } : undefined}
          >
            {t.settings.addOperation}
          </Button>
        </Box>
      </Box>

      <Alert
        severity="info"
        data-testid="operations-bending-redirect-banner"
        sx={{ mb: 1.5, alignItems: 'center' }}
        action={
          onNavigateToPricing ? (
            <Button
              size="small"
              color="info"
              variant="outlined"
              onClick={onNavigateToPricing}
              sx={{ whiteSpace: 'nowrap', fontWeight: 700, textTransform: 'none' }}
            >
              {isVi ? 'Mở cấu hình Công Chấn →' : 'Open Bending Pricing →'}
            </Button>
          ) : undefined
        }
      >
        {isVi
          ? 'Công chấn CNC được tính tự động theo số nhát, chiều dài, bậc độ dày & loại vật liệu tại Tab Giá. Thư viện này chỉ dùng cho công đoạn phụ (Taro ren, Hàn TIG/MIG, Mài ba via, Sơn tĩnh điện...).'
          : 'CNC Bending is calculated automatically by strokes, length, thickness tier & material in the Pricing tab. Use this library for secondary operations (Tapping, Welding, Deburring, Coating...).'}
      </Alert>

      {isMobile ? (
        <Stack spacing={1.25} sx={{ pb: 2 }}>
          <TextField
            size="small"
            fullWidth
            placeholder={isVi ? 'Tìm nguyên công (chấn, hàn, taro...)' : 'Search operations...'}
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

          <Stack spacing={1} data-testid="settings-operations-mobile-cards">
            {filteredOperations.map((op) => (
              <Paper
                key={op.id}
                variant="outlined"
                sx={{ p: 1.25, borderRadius: 2, borderColor: '#E2E8F0', bgcolor: '#FFFFFF' }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" fontWeight={800} noWrap>
                      {op.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                      {costTypes.find((ct) => ct.value === op.cost_type)?.label || op.cost_type}
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<EditIcon fontSize="small" />}
                    onClick={() => {
                      setQuickOp(op);
                      setQuickCost(String(op.cost ?? 0));
                    }}
                    data-testid={`settings-operation-quick-edit-${op.id}`}
                    sx={{ minHeight: 36, borderRadius: 1.75, fontWeight: 700, flexShrink: 0 }}
                  >
                    {isVi ? 'Sửa giá' : 'Edit Cost'}
                  </Button>
                </Box>
                <Box sx={{ mt: 0.75, pt: 0.75, borderTop: '1px dashed #E2E8F0', display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary">{t.settings.cost}:</Typography>
                  <Typography variant="body2" fontWeight={800} color="primary">
                    {formatCurrency(op.cost ?? 0)}
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Stack>
        </Stack>
      ) : (
        <Box sx={{ height: 400, width: '100%' }}>
          <DataGrid
            rows={operations}
            columns={columns}
            loading={loading}
            pageSizeOptions={[10, 25]}
            initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
            disableRowSelectionOnClick
          />
        </Box>
      )}

      {/* Mobile Quick Cost Bottom Sheet */}
      <Drawer
        anchor="bottom"
        open={Boolean(quickOp)}
        onClose={() => !savingQuick && setQuickOp(null)}
        PaperProps={{
          'data-testid': 'settings-operation-quick-sheet',
          sx: { borderTopLeftRadius: 16, borderTopRightRadius: 16, pb: 'env(safe-area-inset-bottom, 0px)' },
        }}
      >
        {quickOp && (
          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={800}>
                  {isVi ? 'Sửa nhanh đơn giá nguyên công' : 'Quick Edit Operation Cost'}
                </Typography>
                <Typography variant="caption" color="text.secondary">{quickOp.name}</Typography>
              </Box>
              <IconButton size="small" onClick={() => setQuickOp(null)} aria-label="Close">
                <CloseIcon />
              </IconButton>
            </Box>
            <Divider sx={{ mb: 2 }} />
            <Stack spacing={1.5}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t.settings.cost}
                value={quickCost}
                onChange={(e) => setQuickCost(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  variant="outlined"
                  onClick={() => {
                    const o = quickOp;
                    setQuickOp(null);
                    handleOpenDialog(o);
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
                  onClick={() => void handleSaveQuickOp()}
                  sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
                >
                  {isVi ? 'Lưu giá mới' : 'Save Cost'}
                </Button>
              </Box>
            </Stack>
          </Box>
        )}
      </Drawer>

      <Dialog open={dialogOpen} onClose={handleCloseDialog} maxWidth="sm" fullWidth fullScreen={isMobile}>
        <DialogTitle>{editingId ? t.settings.editOperation : t.settings.addNewOperation}</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gap: 2, mt: 1 }}>
            <TextField
              label={t.settings.operationName}
              value={formData.name}
              onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
              required
            />
            <TextField
              select
              label={t.settings.costType}
              value={formData.cost_type}
              onChange={(e) => setFormData(prev => ({ ...prev, cost_type: e.target.value as OperationCostType }))}
              required
            >
              {costTypes.map(type => (
                <MenuItem key={type.value} value={type.value}>{type.label}</MenuItem>
              ))}
            </TextField>
            <TextField
              label={t.settings.cost}
              value={formData.cost}
              onChange={(e) => setFormData(prev => ({ ...prev, cost: e.target.value }))}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            {formData.cost_type === 'time_based' && (
              <TextField
                label={t.settings.timeMinutes}
                value={formData.time_minutes}
                onChange={(e) => setFormData(prev => ({ ...prev, time_minutes: e.target.value }))}
                type="number"
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
            )}
            <TextField
              label={t.settings.operationDescription}
              value={formData.description}
              onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
              multiline
              rows={2}
            />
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
