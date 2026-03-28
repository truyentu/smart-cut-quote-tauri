'use client';

import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { useQuoteStore } from '@/stores/quoteStore';
import { Settings2, LayoutGrid, FileText, Check } from 'lucide-react';

const stages = [
  { key: 'parts', path: '/parts', icon: Settings2 },
  { key: 'nesting', path: '/nesting', icon: LayoutGrid },
  { key: 'summary', path: '/summary', icon: FileText },
] as const;

export default function WorkflowStageIndicator() {
  const pathname = usePathname();
  const { t } = useI18n();

  // Get store state to determine completion
  const files = useQuoteStore((s) => s.files);
  const nestingResult = useQuoteStore((s) => s.nestingResult);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);

  // Only show on workflow pages
  const isWorkflowPage = stages.some((s) => pathname === s.path);
  if (!isWorkflowPage) return null;

  const currentStageIndex = stages.findIndex((s) => pathname === s.path);

  // Determine completion status
  const isStageComplete = (key: string) => {
    switch (key) {
      case 'parts':
        return files.some((f) => f.totalFabricationCost && f.totalFabricationCost > 0);
      case 'nesting':
        return !!nestingResult && materialCostsByType.length > 0;
      case 'summary':
        return false; // Summary is the final step
      default:
        return false;
    }
  };

  const labels: Record<string, string> = {
    parts: t.nav.parts,
    nesting: t.nav.nesting,
    summary: t.nav.summary,
  };

  return (
    <div className="border-b bg-muted/30 px-6 py-2">
      <div className="flex items-center justify-center gap-0 max-w-xl mx-auto">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          const isCurrent = index === currentStageIndex;
          const isComplete = isStageComplete(stage.key);
          const isPast = index < currentStageIndex;

          return (
            <div key={stage.key} className="flex items-center">
              {/* Stage circle + label */}
              <a
                href={stage.path}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1 rounded-full text-sm transition-colors',
                  isCurrent
                    ? 'bg-primary text-primary-foreground font-medium'
                    : isComplete || isPast
                    ? 'text-primary hover:bg-primary/10'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {isComplete ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
                <span>{labels[stage.key]}</span>
              </a>

              {/* Connector line */}
              {index < stages.length - 1 && (
                <div
                  className={cn(
                    'w-8 h-0.5 mx-1',
                    isPast || isComplete ? 'bg-primary' : 'bg-border'
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
