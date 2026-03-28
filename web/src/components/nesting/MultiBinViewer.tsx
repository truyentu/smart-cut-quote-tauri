'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';

export interface Bin {
  binIndex: number;
  svgString?: string;
  utilization: number;
  itemsPlaced: number;
  width: number;
  height: number;
}

interface MultiBinViewerProps {
  bins: Bin[];
  totalSheets: number;
  overallUtilization: number;
}

export function MultiBinViewer({
  bins,
  totalSheets,
  overallUtilization,
}: MultiBinViewerProps) {
  if (bins.length === 0) {
    return (
      <div className="text-muted-foreground text-sm text-center py-8">
        No bins available.
      </div>
    );
  }

  const overallPct = Math.round(overallUtilization * 100);

  return (
    <div className="flex flex-col h-full">
      {/* Summary bar */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <Badge variant="outline">
          Total: {totalSheets} sheet{totalSheets !== 1 ? 's' : ''}
        </Badge>
        <Badge variant={overallUtilization > 0.8 ? 'default' : 'secondary'}>
          Overall: {overallPct}% utilization
        </Badge>
      </div>

      {/* Tabbed bin viewer */}
      <Tabs defaultValue={String(bins[0].binIndex)} className="flex-1 flex flex-col min-h-0">
        <TabsList className="w-fit flex-wrap h-auto gap-1">
          {bins.map((bin) => {
            const binPct = Math.round(bin.utilization * 100);
            return (
              <TabsTrigger
                key={bin.binIndex}
                value={String(bin.binIndex)}
                className="text-xs"
              >
                Sheet {bin.binIndex + 1}
                <Badge
                  variant="secondary"
                  className="ml-1 text-[9px] px-1 py-0"
                >
                  {binPct}%
                </Badge>
              </TabsTrigger>
            );
          })}
        </TabsList>

        {bins.map((bin) => (
          <TabsContent
            key={bin.binIndex}
            value={String(bin.binIndex)}
            className="flex-1 min-h-0 mt-2"
          >
            <div className="h-full border rounded bg-white flex flex-col">
              {/* Bin stats */}
              <div className="flex items-center gap-2 px-3 py-2 border-b text-xs text-muted-foreground">
                <span>
                  {bin.width.toFixed(0)} &times; {bin.height.toFixed(0)} mm
                </span>
                <span>&middot;</span>
                <span>{bin.itemsPlaced} items</span>
                <span>&middot;</span>
                <span>{Math.round(bin.utilization * 100)}% utilization</span>
              </div>

              {/* SVG content */}
              <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto p-2">
                {bin.svgString ? (
                  <div
                    className="w-full h-full [&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:mx-auto [&>svg]:block"
                    dangerouslySetInnerHTML={{ __html: bin.svgString }}
                  />
                ) : (
                  <div className="text-muted-foreground text-sm text-center">
                    <div className="mb-1">Sheet {bin.binIndex + 1}</div>
                    <div className="text-xs">
                      {bin.itemsPlaced} items placed &middot;{' '}
                      {Math.round(bin.utilization * 100)}% utilization
                    </div>
                    <div className="text-xs mt-1">
                      {bin.width.toFixed(0)} &times; {bin.height.toFixed(0)} mm
                    </div>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
