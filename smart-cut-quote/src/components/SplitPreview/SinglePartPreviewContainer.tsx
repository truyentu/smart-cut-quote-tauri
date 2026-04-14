/**
 * Single-Part Preview Container
 *
 * Container for single-part DXF files on the Upload page.
 * Renders DxfViewer + PartConfigurationPanel (Material + Quantity + Apply).
 * Mirrors the pattern of MultiPartPreviewContainer for consistency.
 */

import { useState, useEffect, useCallback } from 'react';
import { Box, Typography, Alert } from '@mui/material';
import DxfViewer from '../Viewer/DxfViewer';
import PartConfigurationPanel from './PartConfigurationPanel';
import { getAllMaterials } from '../../services/database/materialRepository';
import { useQuoteStore } from '../../stores/quoteStore';
import type { MaterialStock } from '../../services/database/types';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';

interface SelectedMaterial {
  group: string;
  grade: string;
  thickness: number;
}

interface SinglePartPreviewContainerProps {
  /** DXF file path for DxfViewer */
  filePath: string;
  /** File ID in quoteStore */
  fileId: string;
  /** Force re-render when file edited */
  editVersion?: number;
  /** Callback to auto-advance to next file after Apply */
  onFileAdvance?: () => void;
}

export default function SinglePartPreviewContainer({
  filePath,
  fileId,
  editVersion,
  onFileAdvance,
}: SinglePartPreviewContainerProps) {
  const [materials, setMaterials] = useState<SplitPreviewMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMaterial, setSelectedMaterial] = useState<SelectedMaterial | undefined>();
  const [quantity, setQuantity] = useState(1);

  const files = useQuoteStore((state) => state.files);
  const updateFile = useQuoteStore((state) => state.updateFile);

  // Read existing config from store on mount / fileId change
  useEffect(() => {
    const file = files.find((f) => f.id === fileId);
    if (!file) return;

    if (file.materialGroup && file.materialGrade && file.materialThickness) {
      setSelectedMaterial({
        group: file.materialGroup,
        grade: file.materialGrade,
        thickness: file.materialThickness,
      });
    } else {
      setSelectedMaterial(undefined);
    }

    setQuantity(file.quantity || 1);
  }, [fileId, files]);

  // Load materials from DB on mount
  useEffect(() => {
    loadMaterials();
  }, []);

  const loadMaterials = async () => {
    try {
      setLoading(true);
      const dbMaterials = await getAllMaterials();

      const splitMaterials: SplitPreviewMaterial[] = dbMaterials.map((mat: MaterialStock) => ({
        id: mat.id,
        group: mat.name,
        grade: mat.grade,
        thickness: mat.thickness,
        thicknessDisplay: `${mat.thickness}mm`,
        pricePerKg: mat.price_per_kg,
        density: mat.density,
      }));

      setMaterials(splitMaterials);
      setError(null);
    } catch (err) {
      console.error('Error loading materials:', err);
      setError('Failed to load materials from database');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = useCallback(() => {
    if (!selectedMaterial) return;

    updateFile(fileId, {
      materialGroup: selectedMaterial.group,
      materialGrade: selectedMaterial.grade,
      materialThickness: selectedMaterial.thickness,
      quantity,
    });

    if (onFileAdvance) {
      onFileAdvance();
    }
  }, [fileId, selectedMaterial, quantity, updateFile, onFileAdvance]);

  if (error) {
    return (
      <Alert severity="warning" sx={{ m: 2 }}>
        {error}. Using empty material list.
      </Alert>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
      {/* DXF Viewer — takes remaining space */}
      <Box sx={{ flexGrow: 1, minHeight: 0, position: 'relative' }}>
        <DxfViewer
          key={`dxf-${fileId}-${editVersion || 0}`}
          filePath={filePath}
          fileId={fileId}
        />
      </Box>

      {/* Configuration Panel — fixed at bottom */}
      {!loading && (
        <PartConfigurationPanel
          materials={materials}
          selectedMaterial={selectedMaterial}
          onMaterialChange={setSelectedMaterial}
          quantity={quantity}
          onQuantityChange={setQuantity}
          onApply={handleApply}
        />
      )}

      {loading && (
        <Box sx={{ p: 2, textAlign: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            Loading materials...
          </Typography>
        </Box>
      )}
    </Box>
  );
}
