import React, { useCallback, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import type { TranslationDictionary } from '../data/translations';

interface BeforeAfterSliderProps {
  copy: TranslationDictionary['beforeAfter'];
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({ copy }) => {
  const [activeModeIdx, setActiveModeIdx] = useState(0);
  const [splitPct, setSplitPct] = useState(50);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const activeMode = copy.modes[activeModeIdx] ?? copy.modes[0];

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(96, Math.max(4, Math.round(raw * 10) / 10));
    setSplitPct(clamped);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <section id="before-after" className="bg-white py-14 sm:py-20 px-4 sm:px-8">
      <div className="max-w-5xl mx-auto">
        {/* Centered Gallery Heading + Rounded Pill Mode Switcher */}
        <div className="text-center mb-8 sm:mb-10">
          <div className="text-[11px] tracking-[0.24em] uppercase text-ink-500 font-medium">
            {copy.eyebrow}
          </div>
          <h2 className="mt-2 text-3xl sm:text-4xl font-medium text-obsidian-950 tracking-tight">
            {copy.title}
          </h2>

          <div
            className="mt-6 inline-flex flex-wrap justify-center rounded-full bg-stone-100 p-1 gap-1"
            role="tablist"
          >
            {copy.modes.map((mode, idx) => {
              const active = idx === activeModeIdx;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveModeIdx(idx);
                    setSplitPct(50);
                  }}
                  className={`px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-all ${
                    active
                      ? 'bg-obsidian-950 text-white shadow-sm'
                      : 'text-ink-700 hover:text-obsidian-950'
                  }`}
                >
                  {mode.tabLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Rounded-3xl Showroom Comparison Frame */}
        <div className="rounded-3xl border border-black/10 bg-white shadow-gallery overflow-hidden">
          <div className="px-5 py-3 bg-stone-50 border-b border-black/5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink-700">{activeMode.beforeBadge}</span>
            <span className="font-mono text-ink-500 hidden sm:inline">
              ↔ {copy.dragHint} ({Math.round(splitPct)}%)
            </span>
            <span className="font-semibold text-obsidian-950">{activeMode.afterBadge}</span>
          </div>

          <div
            ref={containerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative w-full aspect-[1080/960] overflow-hidden select-none cursor-ew-resize bg-white touch-pan-y"
          >
            <img
              src={activeMode.afterImg}
              alt={activeMode.afterLabel}
              draggable={false}
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              <img
                src={activeMode.beforeImg}
                alt={activeMode.beforeLabel}
                draggable={false}
                className="absolute inset-0 w-full h-full object-cover"
              />
            </div>

            <div
              className="absolute top-0 bottom-0 z-20 w-[2px] bg-obsidian-950 pointer-events-none"
              style={{ left: `${splitPct}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-obsidian-950 border-2 border-white text-white flex items-center justify-center shadow-xl">
                <MoveHorizontal className="w-4 h-4" />
              </div>
            </div>

            <input
              type="range"
              min={4}
              max={96}
              value={Math.round(splitPct)}
              aria-label={copy.dragHint}
              onChange={(e) => setSplitPct(Number(e.target.value))}
              className="sr-only"
            />
          </div>
        </div>

        {/* Minimal 3-Pill Telemetry Row Below */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {activeMode.metrics.map((m) => (
            <div
              key={m.label}
              className="px-5 py-3.5 rounded-2xl bg-stone-50 flex items-center justify-between sm:block text-center"
            >
              <div className="text-[11px] uppercase tracking-wider text-ink-500">{m.label}</div>
              <div className="text-sm font-mono font-semibold text-obsidian-950 mt-0.5">
                {m.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
