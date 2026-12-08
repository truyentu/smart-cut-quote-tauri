/**
 * Single-Part Preview Container
 *
 * Container for single-part DXF files on the Upload page.
 * Renders DxfViewer + PartConfigurationPanel (Material + Quantity + Apply + Apply-to-All).
 * Remembers the last selected material across part transitions so multi-file orders
 * do not require re-selecting Material/Grade/Thickness on every part.
 */

import { useState, useEffect, useCallback } from 'react';
import { Box, Typography, Alert } from '@mui/material';
import DxfViewer from '../Viewer/DxfViewer';
import PartViewer from '../Viewer/PartViewer';
import PartConfigurationPanel from './PartConfigurationPanel';
import { getAllMaterials } from '../../services/database/materialRepository';
import { getSettings } from '../../services/pricingServiceV2';
import { useQuoteStore } from '../../stores/quoteStore';
import type { MaterialStock } from '../../services/database/types';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import {
  DEFAULT_MATERIAL_SELECTION_PREFS,
  extractMaterialSelectionPrefs,
  type MaterialSelectionPrefs,
} from '../../utils/materialSelectionMode';

interface SelectedMaterial {
  group: string;
  grade: string;
  thickness: number;
}

/** Module-scoped remembered material so remounting across `key={fileId}` preserves user choice */
let rememberedSessionMaterial: SelectedMaterial | undefined;

interface SinglePartPreviewContainerProps {
  /** DXF file path for DxfViewer */
  filePath: string;
  /** File ID in quoteStore */
  fileId: string;
  /** Force re-render when file edited */
  editVersion?: number;
  /** Callback to auto-advance to next file after Apply */
  onFileAdvance?: () => void;
  /** Callback when material is bulk-applied to all parts */
  onBulkApplied?: (count: number) => void;
}

export default function SinglePartPreviewContainer({
  filePath,
  fileId,
  editVersion,
  onFileAdvance,
  onBulkApplied,
}: SinglePartPreviewContainerProps) {
  const [materials, setMaterials] = useState<SplitPreviewMaterial[]>([]);
  const [dbMaterials, setDbMaterials] = useState<MaterialStock[]>([]);
  const [selectionPrefs, setSelectionPrefs] = useState<MaterialSelectionPrefs>(
    DEFAULT_MATERIAL_SELECTION_PREFS
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMaterial, setSelectedMaterial] = useState<SelectedMaterial | undefined>(
    rememberedSessionMaterial
  );
  const [quantity, setQuantity] = useState(1);

  const files = useQuoteStore((state) => state.files);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const currentFile = files.find((f) => f.id === fileId);
  const partPolygon = currentFile?.partPolygon;
  const hasPartPolygon = Boolean(partPolygon?.exterior && partPolygon.exterior.length > 0);

  // Read existing config from store on mount / fileId change, falling back to rememberedSessionMaterial
  useEffect(() => {
    const file = files.find((f) => f.id === fileId);
    if (!file) return;

    if (file.materialGroup && file.materialGrade && file.materialThickness) {
      const existing = {
        group: file.materialGroup,
        grade: file.materialGrade,
        thickness: file.materialThickness,
      };
      rememberedSessionMaterial = existing;
      setSelectedMaterial(existing);
    } else if (rememberedSessionMaterial) {
      setSelectedMaterial(rememberedSessionMaterial);
    } else {
      setSelectedMaterial(undefined);
    }

    setQuantity(file.quantity || 1);
  }, [fileId, files]);

  const handleMaterialChange = useCallback(
    (mat: SelectedMaterial | undefined) => {
      setSelectedMaterial(mat);
      if (mat?.group && mat?.grade && mat?.thickness > 0) {
        rememberedSessionMaterial = mat;
        const spec = dbMaterials.find(
          (m) => m.name === mat.group && m.grade === mat.grade && m.thickness === mat.thickness,
        );
        updateFile(fileId, {
          materialGroup: mat.group,
          materialGrade: mat.grade,
          materialThickness: mat.thickness,
          ...(spec
            ? {
                material: {
                  id: spec.id,
                  name: mat.group,
                  grade: mat.grade,
                  thickness: mat.thickness,
                  pricePerKg: spec.price_per_kg,
                  density: spec.density,
                  cuttingSpeed: spec.cutting_speed,
                  pierceCost: spec.pierce_cost,
                  cutPricePerMeter: spec.cut_price_per_meter || 0,
                },
              }
            : {}),
          quantity,
        });
      }
    },
    [dbMaterials, fileId, quantity, updateFile],
  );

  const handleQuantityChange = useCallback(
    (nextQty: number) => {
      setQuantity(nextQty);
      if (nextQty > 0) {
        updateFile(fileId, { quantity: nextQty });
      }
    },
    [fileId, updateFile],
  );

  // Load materials from DB on mount
  useEffect(() => {
    loadMaterials();
  }, []);

  const loadMaterials = async () => {
    try {
      setLoading(true);
      const [rawMaterials, appSettings] = await Promise.all([
        getAllMaterials(),
        getSettings().catch(() => null),
      ]);
      setDbMaterials(rawMaterials);
      setSelectionPrefs(extractMaterialSelectionPrefs(appSettings));

      const splitMaterials: SplitPreviewMaterial[] = rawMaterials.map((mat: MaterialStock) => ({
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

  const buildMaterialSpecPayload = useCallback(
    (mat: SelectedMaterial) => {
      const spec = dbMaterials.find(
        (m) => m.name === mat.group && m.grade === mat.grade && m.thickness === mat.thickness
      );
      return {
        materialGroup: mat.group,
        materialGrade: mat.grade,
        materialThickness: mat.thickness,
        ...(spec
          ? {
              material: {
                id: spec.id,
                name: mat.group,
                grade: mat.grade,
                thickness: mat.thickness,
                pricePerKg: spec.price_per_kg,
                density: spec.density,
                cuttingSpeed: spec.cutting_speed,
                pierceCost: spec.pierce_cost,
                cutPricePerMeter: spec.cut_price_per_meter || 0,
              },
            }
          : {}),
      };
    },
    [dbMaterials]
  );

  const handleApply = useCallback(() => {
    if (!selectedMaterial?.group || !selectedMaterial?.grade || !selectedMaterial?.thickness) {
      return;
    }

    rememberedSessionMaterial = selectedMaterial;
    updateFile(fileId, {
      ...buildMaterialSpecPayload(selectedMaterial),
      quantity,
    });

    if (onFileAdvance) {
      onFileAdvance();
    }
  }, [fileId, selectedMaterial, quantity, updateFile, onFileAdvance, buildMaterialSpecPayload]);

  const handleApplyToAll = useCallback(() => {
    if (!selectedMaterial?.group || !selectedMaterial?.grade || !selectedMaterial?.thickness) {
      return;
    }

    rememberedSessionMaterial = selectedMaterial;
    const matPayload = buildMaterialSpecPayload(selectedMaterial);

    for (const f of files) {
      updateFile(f.id, {
        ...matPayload,
        quantity: f.id === fileId ? quantity : f.quantity || 1,
      });
    }

    if (onBulkApplied) {
      onBulkApplied(files.length);
    }
  }, [selectedMaterial, files, fileId, quantity, updateFile, buildMaterialSpecPayload, onBulkApplied]);

  if (error) {
    return (
      <Alert severity="warning" sx={{ m: 2 }}>
        {error}. Using empty material list.
      </Alert>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
      {/* Unified Part Viewer (outer dark + holes red) when partPolygon is available; fallback to DxfViewer for open/raw files */}
      <Box
        sx={{
          flexGrow: 1,
          minHeight: 0,
          position: 'relative',
          ...(hasPartPolygon ? { p: 1, display: 'flex' } : {}),
        }}
      >
        {hasPartPolygon && partPolygon ? (
          <PartViewer
            key={`part-${fileId}-${editVersion || 0}-${partPolygon.exterior.length}-${partPolygon.holes.length}`}
            exterior={partPolygon.exterior}
            holes={partPolygon.holes}
            internalLines={partPolygon.internalLines}
            boundingBox={partPolygon.boundingBox}
            showDimensions={true}
            showHideInternalToggle={Boolean(partPolygon.internalLines && partPolygon.internalLines.length > 0)}
            enableZoomPan={true}
          />
        ) : (
          <DxfViewer
            key={`dxf-${fileId}-${editVersion || 0}`}
            filePath={filePath}
            fileId={fileId}
          />
        )}
      </Box>

      {/* Configuration Panel — fixed at bottom */}
      {!loading && (
        <PartConfigurationPanel
          materials={materials}
          selectedMaterial={selectedMaterial}
          onMaterialChange={handleMaterialChange}
          quantity={quantity}
          onQuantityChange={handleQuantityChange}
          onApply={handleApply}
          onApplyToAll={handleApplyToAll}
          totalPartsCount={files.length}
          selectionPrefs={selectionPrefs}
          autoSave={true}
          hasNextPart={Boolean(onFileAdvance) && files.length > 1}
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
