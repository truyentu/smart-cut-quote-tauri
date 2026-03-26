'use client';

import { useState } from 'react';
import type { Material } from '@/lib/pricing/types';

interface MaterialSelectorProps {
  materials: Material[];
  selectedMaterialId?: string;
  onSelect: (material: Material) => void;
  disabled?: boolean;
}

export function MaterialSelector({
  materials,
  selectedMaterialId,
  onSelect,
  disabled = false,
}: MaterialSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedMaterial = materials.find((m) => m.id === selectedMaterialId);

  // Group materials by grade
  const groupedMaterials = materials.reduce((acc, material) => {
    const grade = material.grade || 'Khác';
    if (!acc[grade]) {
      acc[grade] = [];
    }
    acc[grade].push(material);
    return acc;
  }, {} as Record<string, Material[]>);

  const handleSelect = (material: Material) => {
    onSelect(material);
    setIsOpen(false);
  };

  return (
    <div className="relative">
      {/* Label */}
      <label className="block text-sm font-medium text-gray-700 mb-2">
        Chọn vật liệu và độ dày
      </label>

      {/* Selected material display / trigger */}
      <button
        type="button"
        onClick={() => !disabled && setIsOpen(!isOpen)}
        disabled={disabled}
        className="w-full flex items-center justify-between px-4 py-3 bg-white border border-gray-300 rounded-lg hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        <div className="flex-1 text-left">
          {selectedMaterial ? (
            <div>
              <p className="text-sm font-medium text-gray-900">
                {selectedMaterial.name}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Độ dày: {selectedMaterial.thickness}mm • {selectedMaterial.grade}
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Chọn vật liệu...</p>
          )}
        </div>

        {/* Chevron icon */}
        <svg
          className={`h-5 w-5 text-gray-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {/* Dropdown */}
      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-10"
            onClick={() => setIsOpen(false)}
          />

          {/* Menu */}
          <div className="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-80 overflow-auto">
            {Object.entries(groupedMaterials).map(([grade, materialsInGrade]) => (
              <div key={grade} className="py-2">
                {/* Grade header */}
                <div className="px-4 py-2 bg-gray-50 border-b border-gray-100">
                  <p className="text-xs font-semibold text-gray-600 uppercase">
                    {grade}
                  </p>
                </div>

                {/* Materials in this grade */}
                <div className="divide-y divide-gray-100">
                  {materialsInGrade.map((material) => (
                    <button
                      key={material.id}
                      type="button"
                      onClick={() => handleSelect(material)}
                      className={`
                        w-full px-4 py-3 text-left hover:bg-blue-50 transition-colors
                        ${
                          selectedMaterialId === material.id
                            ? 'bg-blue-50 border-l-4 border-blue-500'
                            : ''
                        }
                      `}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <p className="text-sm font-medium text-gray-900">
                            {material.name}
                          </p>
                          <div className="flex items-center gap-3 mt-1">
                            <span className="text-xs text-gray-600">
                              Độ dày: {material.thickness}mm
                            </span>
                            <span className="text-xs text-gray-400">•</span>
                            <span className="text-xs text-gray-600">
                              Mật độ: {material.density} kg/m³
                            </span>
                          </div>
                        </div>

                        {/* Checkmark if selected */}
                        {selectedMaterialId === material.id && (
                          <svg
                            className="h-5 w-5 text-blue-500 flex-shrink-0"
                            fill="currentColor"
                            viewBox="0 0 20 20"
                          >
                            <path
                              fillRule="evenodd"
                              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
