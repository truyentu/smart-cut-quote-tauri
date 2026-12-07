import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  Check,
  Clock,
  Crosshair,
  Film,
  Pause,
  Play,
} from 'lucide-react';
import { pickLang, type Lang } from '../data/siteConfig';
import { WALKTHROUGH_MODULES, type WalkthroughModule } from '../data/walkthroughs';
import type { TranslationDictionary } from '../data/translations';

interface InteractiveWalkthroughProps {
  lang: Lang;
  copy: TranslationDictionary['walkthroughSection'];
  modules?: readonly WalkthroughModule[];
  externalJump?: { moduleIdx: number; seq: number } | null;
}

export const InteractiveWalkthrough: React.FC<InteractiveWalkthroughProps> = ({
  lang,
  copy,
  modules = WALKTHROUGH_MODULES,
  externalJump = null,
}) => {
  const [cursor, setCursor] = useState<{ moduleIdx: number; hotspotIdx: number }>({
    moduleIdx: 0,
    hotspotIdx: 0,
  });
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [viewMode, setViewMode] = useState<'video' | 'hotspots'>(() =>
    modules[0]?.videoSrc ? 'video' : 'hotspots'
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const safeModules = modules.length > 0 ? modules : WALKTHROUGH_MODULES;
  const activeModule: WalkthroughModule =
    safeModules[cursor.moduleIdx] ?? safeModules[0];
  const hasVideo = Boolean(activeModule.videoSrc);
  const showVideoPlayer = hasVideo && viewMode === 'video';
  const activeHotspot =
    activeModule.hotspots[cursor.hotspotIdx] ?? activeModule.hotspots[0] ?? null;

  useEffect(() => {
    if (!externalJump) return;
    setAutoPlaying(false);
    const clamped = Math.max(0, Math.min(safeModules.length - 1, externalJump.moduleIdx));
    setCursor({ moduleIdx: clamped, hotspotIdx: 0 });
    setViewMode('video');
  }, [externalJump, safeModules.length]);

  useEffect(() => {
    if (autoPlaying) return;
    setViewMode(activeModule.videoSrc ? 'video' : 'hotspots');
  }, [activeModule.id, activeModule.videoSrc, autoPlaying]);

  const syncTextTracks = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const tracks = videoEl.textTracks;
    if (!tracks) return;
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      tr.mode = tr.language === lang ? 'showing' : 'disabled';
    }
  }, [lang]);

  useEffect(() => {
    if (!showVideoPlayer) return undefined;
    syncTextTracks();
    const rafId = window.requestAnimationFrame(syncTextTracks);
    const timerId = window.setTimeout(syncTextTracks, 80);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [syncTextTracks, activeModule.id, activeModule.videoSrc, showVideoPlayer]);

  useEffect(() => {
    if (!autoPlaying) return undefined;
    const timer = window.setInterval(() => {
      setCursor((prev) => {
        const mod = safeModules[prev.moduleIdx] ?? safeModules[0];
        const nextHs = prev.hotspotIdx + 1;
        if (nextHs < mod.hotspots.length) {
          return { moduleIdx: prev.moduleIdx, hotspotIdx: nextHs };
        }
        return {
          moduleIdx: (prev.moduleIdx + 1) % safeModules.length,
          hotspotIdx: 0,
        };
      });
    }, 3600);
    return () => window.clearInterval(timer);
  }, [autoPlaying, safeModules]);

  const handleSeekChapter = (seconds: number, chapterIdx: number) => {
    setAutoPlaying(false);
    const boundedIdx = Math.min(
      chapterIdx,
      Math.max(0, activeModule.hotspots.length - 1)
    );
    setCursor((prev) => ({ ...prev, hotspotIdx: boundedIdx }));

    if (hasVideo) {
      setViewMode('video');
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.currentTime = seconds;
          void videoRef.current.play().catch(() => { });
        }
      });
    }
  };

  const handleVideoTimeUpdate = () => {
    const videoEl = videoRef.current;
    if (!videoEl || activeModule.chapters.length === 0) return;
    const t = videoEl.currentTime;
    let matchedIdx = 0;
    for (let i = 0; i < activeModule.chapters.length; i++) {
      if (t >= activeModule.chapters[i].seconds) {
        matchedIdx = i;
      }
    }
    const bounded = Math.min(matchedIdx, Math.max(0, activeModule.hotspots.length - 1));
    if (bounded !== cursor.hotspotIdx) {
      setCursor((prev) =>
        prev.hotspotIdx === bounded ? prev : { ...prev, hotspotIdx: bounded }
      );
    }
  };

  return (
    <section id="walkthrough" className="bg-white py-10 sm:py-16 px-4 sm:px-8">
      {/* Harmonious Soft Porcelain Studio Container (Matches Light-UI App Polarity) */}
      <div className="max-w-7xl mx-auto rounded-3xl bg-stone-50 text-obsidian-950 border border-black/[0.07] shadow-gallery overflow-hidden">
        {/* Studio Top Bar */}
        <div className="px-6 sm:px-8 py-6 border-b border-black/[0.06] bg-white/70 backdrop-blur-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] tracking-[0.24em] uppercase text-ink-500 font-medium">
              {copy.eyebrow}
            </div>
            <h2 className="mt-1 text-2xl sm:text-3xl font-medium text-obsidian-950 tracking-tight">
              {copy.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {hasVideo && (
              <div
                role="group"
                aria-label="Walkthrough display mode"
                className="inline-flex rounded-full bg-stone-100 p-1 border border-black/[0.06]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlaying(false);
                    setViewMode('video');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                    showVideoPlayer
                      ? 'bg-obsidian-950 text-white font-semibold shadow-sm'
                      : 'text-ink-700 hover:text-obsidian-950'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('hotspots')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                    !showVideoPlayer
                      ? 'bg-obsidian-950 text-white font-semibold shadow-sm'
                      : 'text-ink-700 hover:text-obsidian-950'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>{copy.interactiveModeLabel}</span>
                </button>
              </div>
            )}

            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill-light text-ink-700 text-xs font-medium">
              <Captions className="w-3.5 h-3.5 text-obsidian-950" />
              <span>{copy.videoReadyBadge}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                setAutoPlaying((prev) => {
                  const next = !prev;
                  if (next) {
                    if (videoRef.current) {
                      try {
                        videoRef.current.pause();
                      } catch {
                        // Ignore jsdom unimplemented pause()
                      }
                    }
                    setViewMode('hotspots');
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                autoPlaying
                  ? 'bg-obsidian-950 text-white font-semibold'
                  : 'glass-pill-light text-obsidian-950 hover:bg-white'
              }`}
            >
              {autoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {autoPlaying ? copy.autoTourStop : copy.autoTourStart}
            </button>
          </div>
        </div>

        {/* 2-Column Porcelain Studio */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left: 5 Clean Tabs + Highlights */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-black/[0.06] flex flex-col justify-between bg-stone-50">
            <div
              className="divide-y divide-black/[0.06]"
              role="tablist"
              aria-label="Walkthrough steps"
            >
              {safeModules.map((mod, idx) => {
                const isSelected = idx === cursor.moduleIdx;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setAutoPlaying(false);
                      setCursor({ moduleIdx: idx, hotspotIdx: 0 });
                    }}
                    className={`w-full text-left px-5 py-4 transition-all border-l-[3px] ${
                      isSelected
                        ? 'bg-white border-l-obsidian-950 shadow-panel'
                        : 'bg-transparent border-l-transparent hover:bg-white/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wider ${
                          isSelected ? 'text-obsidian-950 font-semibold' : 'text-ink-500'
                        }`}
                      >
                        {pickLang(mod.categoryBadge, lang)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-ink-700 bg-stone-100 px-2 py-0.5 rounded-full">
                        <Clock className="w-2.5 h-2.5" />
                        {mod.durationLabel}
                      </span>
                    </div>
                    <div
                      className={`text-xs sm:text-sm leading-snug line-clamp-2 ${
                        isSelected ? 'text-obsidian-950 font-semibold' : 'text-ink-700 font-normal'
                      }`}
                    >
                      {pickLang(mod.title, lang)}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-5 border-t border-black/[0.06] bg-white/60 space-y-1.5">
              <div className="text-[10px] tracking-[0.2em] uppercase text-ink-500 font-medium">
                {copy.takeawaysLabel}
              </div>
              {activeModule.keyTakeaways.map((tk, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-ink-700 leading-snug">
                  <Check className="w-3.5 h-3.5 text-obsidian-950 shrink-0 mt-0.5" />
                  <span>{pickLang(tk, lang)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Crisp 1080x960 Frame + Light Chapter Pills */}
          <div className="lg:col-span-8 p-4 sm:p-6 bg-stone-50/50 flex flex-col justify-between">
            <div className="relative rounded-2xl border border-black/10 overflow-hidden bg-white shadow-elevated">
              {showVideoPlayer && activeModule.videoSrc ? (
                <video
                  ref={videoRef}
                  key={activeModule.videoSrc}
                  controls
                  playsInline
                  preload="metadata"
                  poster={activeModule.screenshotSrc}
                  onLoadedMetadata={syncTextTracks}
                  onPlay={syncTextTracks}
                  onTimeUpdate={handleVideoTimeUpdate}
                  className="block w-full h-auto bg-white"
                >
                  {activeModule.webmSrc && (
                    <source src={activeModule.webmSrc} type="video/webm" />
                  )}
                  <source src={activeModule.videoSrc} type="video/mp4" />
                  {activeModule.subtitlesVtt.vi && (
                    <track
                      kind="captions"
                      src={activeModule.subtitlesVtt.vi}
                      srcLang="vi"
                      label="Tiếng Việt"
                      default={lang === 'vi'}
                    />
                  )}
                  {activeModule.subtitlesVtt.en && (
                    <track
                      kind="captions"
                      src={activeModule.subtitlesVtt.en}
                      srcLang="en"
                      label="English"
                      default={lang === 'en'}
                    />
                  )}
                </video>
              ) : (
                <div className="relative w-full bg-white">
                  <img
                    src={activeModule.screenshotSrc}
                    alt={pickLang(activeModule.screenshotAlt, lang)}
                    className="block w-full h-auto select-none"
                  />

                  {activeModule.hotspots.map((hs, hsIdx) => {
                    const isActiveHs = hsIdx === cursor.hotspotIdx;
                    return (
                      <button
                        key={hs.id}
                        type="button"
                        aria-label={`${hs.stepNumber}. ${pickLang(hs.label, lang)}`}
                        onClick={() => {
                          setAutoPlaying(false);
                          setCursor((prev) => ({ ...prev, hotspotIdx: hsIdx }));
                        }}
                        style={{ left: `${hs.xPct}%`, top: `${hs.yPct}%` }}
                        className={`-translate-x-1/2 -translate-y-1/2 absolute z-20 w-8 h-8 rounded-full font-mono text-xs font-bold flex items-center justify-center transition-transform ${
                          isActiveHs
                            ? 'bg-obsidian-950 text-white border-2 border-white scale-110 hotspot-pulse shadow-lg'
                            : 'bg-obsidian-950/85 text-white border border-white hover:scale-105 shadow-md'
                        }`}
                      >
                        {hs.stepNumber}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Horizontal 3-Pill Chapter Strip */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
              {activeModule.chapters.map((ch, idx) => (
                <button
                  key={ch.time}
                  type="button"
                  onClick={() => handleSeekChapter(ch.seconds, idx)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-left text-xs border transition-all ${
                    idx === cursor.hotspotIdx
                      ? 'bg-obsidian-950 text-white border-obsidian-950 font-semibold shadow-sm'
                      : 'bg-white border-black/[0.07] text-ink-700 hover:border-black/20'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] shrink-0 ${
                      idx === cursor.hotspotIdx ? 'text-white/80' : 'text-ink-500'
                    }`}
                  >
                    {ch.time}
                  </span>
                  <span className="truncate">{pickLang(ch.label, lang)}</span>
                </button>
              ))}
            </div>

            {/* Minimal Active Control Readout */}
            {activeHotspot && (
              <div className="mt-2.5 px-4 py-3 rounded-xl bg-white border border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-stone-100 text-obsidian-950 text-[10px] font-mono font-medium">
                      {pickLang(activeHotspot.actionBadge, lang)}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-obsidian-950">
                      {pickLang(activeHotspot.label, lang)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-700 line-clamp-1">
                    {pickLang(activeHotspot.description, lang)}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {activeModule.hotspots.map((hs, hsIdx) => (
                    <button
                      key={hs.id}
                      type="button"
                      onClick={() => {
                        setAutoPlaying(false);
                        setCursor((prev) => ({ ...prev, hotspotIdx: hsIdx }));
                        if (showVideoPlayer && videoRef.current && hs.timestampSec !== undefined) {
                          videoRef.current.currentTime = hs.timestampSec;
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-xs font-mono font-semibold transition-colors ${
                        hsIdx === cursor.hotspotIdx
                          ? 'bg-obsidian-950 text-white'
                          : 'bg-stone-100 text-ink-700 hover:bg-stone-200'
                      }`}
                    >
                      #{hs.stepNumber}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
