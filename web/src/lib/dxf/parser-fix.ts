/**
 * Sparrow format interfaces (matches sparrow-wasm format exactly)
 */
export interface SparrowItem {
  id: number;
  demand: number;
  dxf: string;
  allowed_orientations: number[];
  shape: {
    type: 'simple_polygon';
    data: number[][];
  };
}

export interface SparrowInput {
  name: string;
  strip_height: number;
  items: SparrowItem[];
}

// Temporary simple parser - creates bounding box
export function mergeDxfToSparrow(
  dxfFiles: Array<{ id: string; content: string; quantity: number }>,
  stripHeight: number
): SparrowInput {
  const items: SparrowItem[] = [];

  for (let i = 0; i < dxfFiles.length; i++) {
    const file = dxfFiles[i];
    
    // Simple bounds extraction (100x50 rectangle for test)
    const polygonData: number[][] = [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ];

    const item: SparrowItem = {
      id: i,
      demand: file.quantity,
      dxf: file.id,
      allowed_orientations: [0.0, 90.0, 180.0, 270.0],
      shape: {
        type: 'simple_polygon',
        data: polygonData,
      },
    };

    items.push(item);
  }

  return {
    name: 'web_quote_multi',
    strip_height: stripHeight,
    items,
  };
}
