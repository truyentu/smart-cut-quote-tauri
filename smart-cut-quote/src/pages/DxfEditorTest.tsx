/**
 * Test page for DXF Repair Editor
 * Temporary page to test Phase 1 functionality
 */

import { Box } from '@mui/material';
import { DxfRepairEditor } from '../components/dxf-editor';
import type { CADEntity } from '../components/dxf-editor';

// Sample test entities
const sampleEntities: CADEntity[] = [
  // A rectangle
  {
    id: 'line-1',
    type: 'LINE',
    start: { x: 0, y: 0 },
    end: { x: 100, y: 0 },
    layer: '0',
    color: '#000000',
    visible: true,
    locked: false,
  },
  {
    id: 'line-2',
    type: 'LINE',
    start: { x: 100, y: 0 },
    end: { x: 100, y: 80 },
    layer: '0',
    color: '#000000',
    visible: true,
    locked: false,
  },
  {
    id: 'line-3',
    type: 'LINE',
    start: { x: 100, y: 80 },
    end: { x: 0, y: 80 },
    layer: '0',
    color: '#000000',
    visible: true,
    locked: false,
  },
  {
    id: 'line-4',
    type: 'LINE',
    start: { x: 0, y: 80 },
    end: { x: 0, y: 0 },
    layer: '0',
    color: '#000000',
    visible: true,
    locked: false,
  },
  // A circle inside
  {
    id: 'circle-1',
    type: 'CIRCLE',
    center: { x: 50, y: 40 },
    radius: 15,
    layer: '0',
    color: '#FF0000',
    visible: true,
    locked: false,
  },
  // Some additional lines
  {
    id: 'line-5',
    type: 'LINE',
    start: { x: 120, y: 10 },
    end: { x: 180, y: 10 },
    layer: '0',
    color: '#0000FF',
    visible: true,
    locked: false,
  },
  {
    id: 'line-6',
    type: 'LINE',
    start: { x: 180, y: 10 },
    end: { x: 150, y: 60 },
    layer: '0',
    color: '#0000FF',
    visible: true,
    locked: false,
  },
  {
    id: 'line-7',
    type: 'LINE',
    start: { x: 150, y: 60 },
    end: { x: 120, y: 10 },
    layer: '0',
    color: '#0000FF',
    visible: true,
    locked: false,
  },
];

export default function DxfEditorTest() {
  const handleSave = (entities: CADEntity[]) => {
    console.log('Saved entities:', entities);
    alert(`Saved ${entities.length} entities!`);
  };

  const handleCancel = () => {
    console.log('Cancelled');
    alert('Cancelled!');
  };

  return (
    <Box sx={{ height: '100vh', width: '100%' }}>
      <DxfRepairEditor
        initialEntities={sampleEntities}
        onSave={handleSave}
        onCancel={handleCancel}
        width={1200}
        height={800}
      />
    </Box>
  );
}
