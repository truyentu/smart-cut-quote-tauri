/**
 * Material Selector Component
 *
 * 3-level dropdown selector for materials:
 * Group (Steel, Aluminum, etc.) → Grade (SS304, AL6061, etc.) → Thickness (1mm, 2mm, etc.)
 */

import { useMemo } from 'react';
import {
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  SelectChangeEvent,
} from '@mui/material';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import { translateMaterialName, useI18n } from '../../i18n';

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
}

export default function MaterialSelector({
  materials,
  selected,
  onChange,
  size = 'small',
}: MaterialSelectorProps) {
  const { t, language } = useI18n();
  // Build hierarchical data: group → grades → thicknesses
  const hierarchy = useMemo(() => {
    const map = new Map<string, Map<string, number[]>>();

    for (const mat of materials) {
      if (!map.has(mat.group)) {
        map.set(mat.group, new Map());
      }
      const gradeMap = map.get(mat.group)!;

      if (!gradeMap.has(mat.grade)) {
        gradeMap.set(mat.grade, []);
      }
      const thicknesses = gradeMap.get(mat.grade)!;
      if (!thicknesses.includes(mat.thickness)) {
        thicknesses.push(mat.thickness);
      }
    }

    // Sort thicknesses
    for (const gradeMap of map.values()) {
      for (const thicknesses of gradeMap.values()) {
        thicknesses.sort((a, b) => a - b);
      }
    }

    return map;
  }, [materials]);

  // Get available groups
  const groups = useMemo(() => Array.from(hierarchy.keys()).sort(), [hierarchy]);

  // Get available grades for selected group
  const grades = useMemo(() => {
    if (!selected?.group) return [];
    const gradeMap = hierarchy.get(selected.group);
    return gradeMap ? Array.from(gradeMap.keys()).sort() : [];
  }, [hierarchy, selected?.group]);

  // Get available thicknesses for selected grade
  const thicknesses = useMemo(() => {
    if (!selected?.group || !selected?.grade) return [];
    const gradeMap = hierarchy.get(selected.group);
    if (!gradeMap) return [];
    return gradeMap.get(selected.grade) || [];
  }, [hierarchy, selected?.group, selected?.grade]);

  // Handlers
  const handleGroupChange = (event: SelectChangeEvent<string>) => {
    const group = event.target.value;
    if (!group) {
      onChange(undefined);
    } else {
      onChange({ group, grade: '', thickness: 0 });
    }
  };

  const handleGradeChange = (event: SelectChangeEvent<string>) => {
    const grade = event.target.value;
    if (!selected?.group || !grade) return;
    onChange({ group: selected.group, grade, thickness: 0 });
  };

  const handleThicknessChange = (event: SelectChangeEvent<string>) => {
    const thickness = Number(event.target.value);
    if (!selected?.group || !selected?.grade) return;
    onChange({ group: selected.group, grade: selected.grade, thickness });
  };

  return (
    <Box className="material-selector" sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
      {/* Group */}
      <FormControl size={size} sx={{ minWidth: 140 }}>
        <InputLabel id="material-group-label">{t.splitPreview.materialLabel}</InputLabel>
        <Select
          labelId="material-group-label"
          id="material-group-select"
          value={selected?.group || ''}
          label={t.splitPreview.materialLabel}
          onChange={handleGroupChange}
        >
          <MenuItem value="">
            <em>{t.splitPreview.selectPlaceholder}</em>
          </MenuItem>
          {groups.map((group) => (
            <MenuItem key={group} value={group}>
              {translateMaterialName(group, language)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* Grade */}
      <FormControl size={size} sx={{ minWidth: 120 }} disabled={!selected?.group}>
        <InputLabel id="material-grade-label">{t.splitPreview.gradeLabel}</InputLabel>
        <Select
          labelId="material-grade-label"
          id="material-grade-select"
          value={selected?.grade || ''}
          label={t.splitPreview.gradeLabel}
          onChange={handleGradeChange}
        >
          <MenuItem value="">
            <em>{t.splitPreview.selectPlaceholder}</em>
          </MenuItem>
          {grades.map((grade) => (
            <MenuItem key={grade} value={grade}>
              {grade}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* Thickness */}
      <FormControl size={size} sx={{ minWidth: 100 }} disabled={!selected?.grade}>
        <InputLabel id="material-thickness-label">{t.splitPreview.thicknessLabel}</InputLabel>
        <Select
          labelId="material-thickness-label"
          id="material-thickness-select"
          value={selected?.thickness ? String(selected.thickness) : ''}
          label={t.splitPreview.thicknessLabel}
          onChange={handleThicknessChange}
        >
          <MenuItem value="">
            <em>{t.splitPreview.selectPlaceholder}</em>
          </MenuItem>
          {thicknesses.map((th) => (
            <MenuItem key={th} value={String(th)}>
              {th} mm
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </Box>
  );
}
