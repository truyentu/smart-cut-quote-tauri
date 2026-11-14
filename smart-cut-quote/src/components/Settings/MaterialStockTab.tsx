/**
 * Material Stock Management Tab
 * CRUD interface for managing materials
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
  Tabs,
  Tab,
  Autocomplete,
} from '@mui/material';
import { DataGrid, GridColDef, GridActionsCellItem } from '@mui/x-data-grid';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import RefreshIcon from '@mui/icons-material/Refresh';

import {
  getAllMaterials,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  MaterialStock,
  MaterialStockInput,
} from '../../services/database';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n, translateMaterialName } from '../../i18n';

interface MaterialFormData {
  name: string;
  grade: string;
  thickness: string;
  sheet_width: string;
  sheet_max_length: string;
  price_per_kg: string;
  density: string;
  quantity_in_stock: string;
  min_quantity: string;
  cutting_speed: string;
  pierce_time: string;
  pierce_cost: string;
  cut_price_per_meter: string;
}

const initialFormData: MaterialFormData = {
  name: '',
  grade: '',
  thickness: '',
  sheet_width: '1500',
  sheet_max_length: '6000',
  price_per_kg: '',
  density: '7850',
  quantity_in_stock: '0',
  min_quantity: '0',
  cutting_speed: '3000',
  pierce_time: '0.5',
  pierce_cost: '0.15',
  cut_price_per_meter: '1.50',
};

export default function MaterialStockTab() {
  const { t, language } = useI18n();
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<MaterialFormData>(initialFormData);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('all');

  const loadMaterials = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAllMaterials();
      setMaterials(data);
    } catch (err: any) {
      setError(err.message || t.settings.failedToLoad);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMaterials();
  }, [loadMaterials]);

  // Get unique material groups and filter materials based on selected tab
  const materialGroups = useMemo(() => {
    const groups = Array.from(new Set(materials.map(m => m.name))).sort();
    return ['all', ...groups];
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    if (selectedTab === 'all') {
      return materials;
    }
    return materials.filter(m => m.name === selectedTab);
  }, [materials, selectedTab]);

  // Get unique grades for the selected material name
  const availableGrades = useMemo(() => {
    if (!formData.name) return [];
    const gradesForMaterial = materials
      .filter(m => m.name === formData.name)
      .map(m => m.grade);
    return Array.from(new Set(gradesForMaterial)).sort();
  }, [materials, formData.name]);

  const handleOpenDialog = (material?: MaterialStock) => {
    if (material) {
      setEditingId(material.id);
      setFormData({
        name: material.name,
        grade: material.grade,
        thickness: material.thickness.toString(),
        sheet_width: material.sheet_width.toString(),
        sheet_max_length: material.sheet_max_length.toString(),
        price_per_kg: material.price_per_kg.toString(),
        density: material.density.toString(),
        quantity_in_stock: material.quantity_in_stock.toString(),
        min_quantity: material.min_quantity.toString(),
        cutting_speed: material.cutting_speed.toString(),
        pierce_time: material.pierce_time.toString(),
        pierce_cost: material.pierce_cost.toString(),
        cut_price_per_meter: material.cut_price_per_meter.toString(),
      });
    } else {
      setEditingId(null);
      // Auto-fill material name if adding from a specific tab (not "all")
      const prefilledName = selectedTab !== 'all' ? selectedTab : '';
      setFormData({
        ...initialFormData,
        name: prefilledName,
      });
    }
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingId(null);
    setFormData(initialFormData);
  };

  const handleInputChange = (field: keyof MaterialFormData) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setFormData((prev) => ({
      ...prev,
      [field]: e.target.value,
    }));
  };

  const handleSave = async () => {
    try {
      const input: MaterialStockInput = {
        name: formData.name,
        grade: formData.grade,
        thickness: parseFloat(formData.thickness),
        sheet_width: parseFloat(formData.sheet_width),
        sheet_max_length: parseFloat(formData.sheet_max_length),
        price_per_kg: parseFloat(formData.price_per_kg),
        density: parseFloat(formData.density),
        quantity_in_stock: parseInt(formData.quantity_in_stock),
        min_quantity: parseInt(formData.min_quantity),
        cutting_speed: parseFloat(formData.cutting_speed),
        pierce_time: parseFloat(formData.pierce_time),
        pierce_cost: parseFloat(formData.pierce_cost),
        cut_price_per_meter: parseFloat(formData.cut_price_per_meter),
      };

      if (editingId) {
        await updateMaterial(editingId, input);
        setSuccess('Material updated successfully');
      } else {
        await createMaterial(input);
        setSuccess('Material created successfully');
      }

      handleCloseDialog();
      loadMaterials();
    } catch (err: any) {
      setError(err.message || 'Failed to save material');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t.settings.confirmDeleteMaterial)) return;

    try {
      await deleteMaterial(id);
      setSuccess('Material deleted successfully');
      loadMaterials();
    } catch (err: any) {
      setError(err.message || 'Failed to delete material');
    }
  };

  const columns: GridColDef[] = [
    {
      field: 'name',
      headerName: t.settings.material,
      width: 150,
      valueGetter: (value: string) => translateMaterialName(value, language),
    },
    {
      field: 'grade',
      headerName: t.settings.materialGrade,
      width: 100,
    },
    {
      field: 'thickness',
      headerName: t.settings.thicknessMm,
      width: 120,
      type: 'number',
    },
    {
      field: 'sheet_width',
      headerName: t.settings.widthMm,
      width: 100,
      type: 'number',
    },
    {
      field: 'sheet_max_length',
      headerName: t.settings.lengthMm,
      width: 100,
      type: 'number',
    },
    {
      field: 'price_per_kg',
      headerName: t.settings.pricePerKgCol,
      width: 100,
      type: 'number',
      valueFormatter: (value: number) => formatCurrency(value),
    },
    {
      field: 'density',
      headerName: t.settings.densityKgM3,
      width: 120,
      type: 'number',
    },
    {
      field: 'cutting_speed',
      headerName: t.settings.cutSpeedMmMin,
      width: 140,
      type: 'number',
    },
    {
      field: 'pierce_cost',
      headerName: t.settings.pierceCost,
      width: 110,
      type: 'number',
      valueFormatter: (value: number) => formatCurrency(value),
    },
    {
      field: 'cut_price_per_meter',
      headerName: t.settings.cutPriceM,
      width: 130,
      type: 'number',
      valueFormatter: (value: number) => value != null ? `${formatCurrency(value)}/m` : '0/m',
    },
    {
      field: 'quantity_in_stock',
      headerName: t.settings.stock,
      width: 80,
      type: 'number',
    },
    {
      field: 'actions',
      type: 'actions',
      headerName: t.common.actions,
      width: 100,
      getActions: (params) => [
        <GridActionsCellItem
          icon={<EditIcon />}
          label={t.common.edit}
          onClick={() => handleOpenDialog(params.row)}
        />,
        <GridActionsCellItem
          icon={<DeleteIcon />}
          label={t.common.delete}
          onClick={() => handleDelete(params.row.id)}
        />,
      ],
    },
  ];

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1.5, flexShrink: 0 }}>
        <Typography variant="h6">{t.settings.materialStock}</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title={t.common.refresh}>
            <IconButton onClick={loadMaterials}>
              <RefreshIcon />
            </IconButton>
          </Tooltip>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => handleOpenDialog()}
          >
            {t.settings.addMaterial}
          </Button>
        </Box>
      </Box>

      {/* Material Group Tabs */}
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 1.5, flexShrink: 0 }}>
        <Tabs
          value={selectedTab}
          onChange={(_, newValue) => setSelectedTab(newValue)}
          variant="scrollable"
          scrollButtons="auto"
        >
          {materialGroups.map((group) => (
            <Tab
              key={group}
              label={group === 'all' ? t.settings.allMaterials : translateMaterialName(group, language)}
              value={group}
            />
          ))}
        </Tabs>
      </Box>

      {/* Data Grid */}
      <Box sx={{ flex: 1, minHeight: 320, width: '100%' }}>
        <DataGrid
          rows={filteredMaterials}
          columns={columns}
          loading={loading}
          pageSizeOptions={[10, 25, 50]}
          initialState={{
            pagination: { paginationModel: { pageSize: 10 } },
          }}
          disableRowSelectionOnClick
        />
      </Box>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onClose={handleCloseDialog} maxWidth="md" fullWidth>
        <DialogTitle>
          {editingId ? t.settings.editMaterial : t.settings.addNewMaterial}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, mt: 1 }}>
            <Autocomplete
              freeSolo
              options={materialGroups.filter(g => g !== 'all')}
              value={formData.name}
              onInputChange={(_, newValue) => {
                setFormData(prev => ({ ...prev, name: newValue }));
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t.settings.materialNameLabel}
                  required
                  placeholder={t.settings.materialNamePlaceholder}
                  helperText={t.settings.materialNameHelper}
                />
              )}
            />
            <Autocomplete
              freeSolo
              options={availableGrades}
              value={formData.grade}
              onInputChange={(_, newValue) => {
                setFormData(prev => ({ ...prev, grade: newValue }));
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t.settings.gradeLabel}
                  required
                  placeholder={t.settings.gradePlaceholder}
                  helperText={t.settings.gradeHelper}
                />
              )}
            />
            <TextField
              label={t.settings.thicknessMm}
              value={formData.thickness}
              onChange={handleInputChange('thickness')}
              type="number"
              required
            />
            <TextField
              label={t.settings.densityKgM3}
              value={formData.density}
              onChange={handleInputChange('density')}
              type="number"
              required
            />
            <TextField
              label={t.settings.sheetWidthMm}
              value={formData.sheet_width}
              onChange={handleInputChange('sheet_width')}
              type="number"
              required
            />
            <TextField
              label={t.settings.sheetMaxLengthMm}
              value={formData.sheet_max_length}
              onChange={handleInputChange('sheet_max_length')}
              type="number"
              required
            />
            <TextField
              label={t.settings.pricePerKg}
              value={formData.price_per_kg}
              onChange={handleInputChange('price_per_kg')}
              type="number"
              required
            />
            <TextField
              label={t.settings.cutPricePerM}
              value={formData.cut_price_per_meter}
              onChange={handleInputChange('cut_price_per_meter')}
              type="number"
              required
              helperText={t.settings.cutPriceHelper}
            />
            <TextField
              label={t.settings.cuttingSpeedMmMin}
              value={formData.cutting_speed}
              onChange={handleInputChange('cutting_speed')}
              type="number"
            />
            <TextField
              label={t.settings.pierceTimeS}
              value={formData.pierce_time}
              onChange={handleInputChange('pierce_time')}
              type="number"
            />
            <TextField
              label={t.settings.pierceCost}
              value={formData.pierce_cost}
              onChange={handleInputChange('pierce_cost')}
              type="number"
            />
            <TextField
              label={t.settings.quantityInStock}
              value={formData.quantity_in_stock}
              onChange={handleInputChange('quantity_in_stock')}
              type="number"
            />
            <TextField
              label={t.settings.minimumQuantity}
              value={formData.min_quantity}
              onChange={handleInputChange('min_quantity')}
              type="number"
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseDialog}>{t.common.cancel}</Button>
          <Button onClick={handleSave} variant="contained">
            {editingId ? t.settings.update : t.settings.create}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Error Snackbar */}
      <Snackbar
        open={!!error}
        autoHideDuration={6000}
        onClose={() => setError(null)}
      >
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      </Snackbar>

      {/* Success Snackbar */}
      <Snackbar
        open={!!success}
        autoHideDuration={3000}
        onClose={() => setSuccess(null)}
      >
        <Alert severity="success" onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      </Snackbar>
    </Box>
  );
}
