/**
 * Material Selector Component
 *
 * Smart hierarchical dropdown selector for materials:
 * Group (Steel, Aluminum, etc.) -> Grade (SS304, AL6061, etc.) -> Thickness (1mm, 2mm, etc.)
 * Supports Package A Quick Material Selection modes (`auto_collapse`, `fixed_default`, `full`).
 */

import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  SelectChangeEvent,
} from '@mui/material';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import { translateMaterialName, useI18n } from '../../i18n';
import {
  DEFAULT_MATERIAL_SELECTION_PREFS,
  resolveMaterialSelectionView,
  resolveSelectionAfterGradeChange,
  resolveSelectionAfterGroupChange,
  type MaterialSelectionPrefs,
} from '../../utils/materialSelectionMode';

interface SelectedMaterial {
  group: string;
  grade: string;
  thickness: number;
}

interface MaterialSelectorProps {
  /** List of materials from database */
  materials: SplitPreviewMaterial[];

  /** Selected material */
  selected?: SelectedMaterial;

  /** Callback when material changes */
  onChange: (material: SelectedMaterial | undefined) => void;

  /** Component size */
  size?: 'small' | 'medium';

  /** Workshop quick-selection mode preferences */
  selectionPrefs?: MaterialSelectionPrefs;
}

export default function MaterialSelector({
  materials,
  selected,
  onChange,
  size = 'small',
  selectionPrefs = DEFAULT_MATERIAL_SELECTION_PREFS,
}: MaterialSelectorProps) {
  const { t, language } = useI18n();
  const [overrideExpanded, setOverrideExpanded] = useState(false);

  // Reset override expansion if mode changes away from fixed_default
  useEffect(() => {
    if (selectionPrefs.mode !== 'fixed_default') {
      setOverrideExpanded(false);
    }
  }, [selectionPrefs.mode]);

  const view = useMemo(
    () => resolveMaterialSelectionView(materials, selected, selectionPrefs, overrideExpanded),
    [materials, selected, selectionPrefs, overrideExpanded]
  );

  // Keep parent state synced if effective group/grade was auto-resolved
  const effectiveGroup = view.effectiveGroup;
  const effectiveGrade = view.effectiveGrade;
  const effectiveThickness = view.effectiveThickness;

  // Handlers
  const handleGroupChange = (event: SelectChangeEvent<string>) => {
    const nextGroup = event.target.value;
    onChange(resolveSelectionAfterGroupChange(materials, nextGroup));
  };

  const handleGradeChange = (event: SelectChangeEvent<string>) => {
    const nextGrade = event.target.value;
    if (!effectiveGroup) return;
    onChange(resolveSelectionAfterGradeChange(materials, effectiveGroup, nextGrade));
  };

  const handleThicknessChange = (event: SelectChangeEvent<string>) => {
    const thickness = Number(event.target.value);
    if (!effectiveGroup || !effectiveGrade) return;
    onChange({
      group: effectiveGroup,
      grade: effectiveGrade,
      thickness: Number.isFinite(thickness) ? thickness : 0,
    });
  };

  const collapsedLabelParts: string[] = [];
  if (view.collapsedPrefix.group) {
    collapsedLabelParts.push(translateMaterialName(view.collapsedPrefix.group, language));
  }
  if (view.collapsedPrefix.grade) {
    collapsedLabelParts.push(view.collapsedPrefix.grade);
  }

  return (
    <Box
      className="material-selector"
      sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}
    >
      {/* Compact badge showing collapsed Group/Grade when hidden */}
      {collapsedLabelParts.length > 0 && (
        <Chip
          label={collapsedLabelParts.join(' · ')}
          size="small"
          color="primary"
          variant="outlined"
          sx={{ fontWeight: 500, height: 32 }}
        />
      )}

      {/* Group */}
      {view.showGroup && (
        <FormControl size={size} sx={{ minWidth: 140 }}>
          <InputLabel id="material-group-label">{t.splitPreview.materialLabel}</InputLabel>
          <Select
            labelId="material-group-label"
            id="material-group-select"
            value={effectiveGroup}
            label={t.splitPreview.materialLabel}
            onChange={handleGroupChange}
          >
            <MenuItem value="">
              <em>{t.splitPreview.selectPlaceholder}</em>
            </MenuItem>
            {view.groups.map((group) => (
              <MenuItem key={group} value={group}>
                {translateMaterialName(group, language)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}

      {/* Grade */}
      {view.showGrade && (
        <FormControl size={size} sx={{ minWidth: 120 }} disabled={!effectiveGroup}>
          <InputLabel id="material-grade-label">{t.splitPreview.gradeLabel}</InputLabel>
          <Select
            labelId="material-grade-label"
            id="material-grade-select"
            value={effectiveGrade}
            label={t.splitPreview.gradeLabel}
            onChange={handleGradeChange}
          >
            <MenuItem value="">
              <em>{t.splitPreview.selectPlaceholder}</em>
            </MenuItem>
            {view.grades.map((grade) => (
              <MenuItem key={grade} value={grade}>
                {grade}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}

      {/* Thickness */}
      <FormControl size={size} sx={{ minWidth: 110 }} disabled={!effectiveGroup || !effectiveGrade}>
        <InputLabel id="material-thickness-label">{t.splitPreview.thicknessLabel}</InputLabel>
        <Select
          labelId="material-thickness-label"
          id="material-thickness-select"
          value={effectiveThickness ? String(effectiveThickness) : ''}
          label={t.splitPreview.thicknessLabel}
          onChange={handleThicknessChange}
        >
          <MenuItem value="">
            <em>{t.splitPreview.selectPlaceholder}</em>
          </MenuItem>
          {view.thicknesses.map((th) => (
            <MenuItem key={th} value={String(th)}>
              {th} mm
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* Override toggle when locked by fixed_default */}
      {view.canOverrideFixed && !overrideExpanded && (
        <Button
          size="small"
          variant="text"
          startIcon={<SwapHorizIcon fontSize="small" />}
          onClick={() => setOverrideExpanded(true)}
          sx={{ minWidth: 'auto', px: 0.75, fontSize: 12 }}
        >
          {t.splitPreview.changeMaterialType}
        </Button>
      )}
    </Box>
  );
}
