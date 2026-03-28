'use client';
import { Badge } from '@/components/ui/badge';
import { Timer } from 'lucide-react';

interface CuttingTimeBadgeProps {
  cutLengthMm: number;         // metadata.cutLength (mm)
  cuttingSpeedMPerMin: number;  // material.cuttingSpeed (m/min)
  pierceCount: number;          // metadata.pierceCount
  pierceTimeSec?: number;       // per pierce time, default 0.5s
  quantity: number;
}

export function CuttingTimeBadge({
  cutLengthMm,
  cuttingSpeedMPerMin,
  pierceCount,
  pierceTimeSec = 0.5,
  quantity,
}: CuttingTimeBadgeProps) {
  if (cuttingSpeedMPerMin <= 0) return null;

  // Time = CutLength(m) / Speed(m/min) + pierces × pierceTime(s) / 60
  const cutLengthM = cutLengthMm / 1000;
  const cutTimeMin = cutLengthM / cuttingSpeedMPerMin;
  const pierceTimeMin = (pierceCount * pierceTimeSec) / 60;
  const unitTime = cutTimeMin + pierceTimeMin;
  const totalTime = unitTime * quantity;

  if (totalTime <= 0) return null;

  // Format: < 1m, Xm, Xh Ym (matching desktop format)
  const formatTime = (minutes: number): string => {
    if (minutes < 1) return '< 1m';
    const hrs = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    if (hrs === 0) return `${mins}m`;
    if (mins === 0) return `${hrs}h`;
    return `${hrs}h ${mins}m`;
  };

  return (
    <Badge variant="outline" className="text-[10px] gap-0.5 h-5 px-1.5" title={`${unitTime.toFixed(2)} min/pc × ${quantity}`}>
      <Timer className="h-3 w-3" />
      {formatTime(totalTime)}
    </Badge>
  );
}
