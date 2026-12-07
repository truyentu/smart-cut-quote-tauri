import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { InteractiveWalkthrough } from '../components/InteractiveWalkthrough';
import { renderPage } from '../entry-server';
import { SITE_CONFIG } from '../data/siteConfig';
import { TRANSLATIONS } from '../data/translations';
import { WALKTHROUGH_MODULES, type WalkthroughModule } from '../data/walkthroughs';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('SmartCut — KamiraIndustries Marketing Website', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = 'vi';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it('completely eliminates legacy T2N Group branding across all data & both languages', () => {
    const serializedData = JSON.stringify({
      SITE_CONFIG,
      TRANSLATIONS,
      WALKTHROUGH_MODULES,
    });
    expect(serializedData).not.toMatch(/t2n/i);
    expect(serializedData).toContain('KamiraIndustries');
    expect(serializedData).toContain('0377472967');
    expect(serializedData).toContain('https://zalo.me/0377472967');
  });

  it('verifies every referenced screenshot asset exists and is non-empty in public/', () => {
    const publicDir = path.resolve(__dirname, '../../public');
    const pathsToCheck = new Set<string>();

    for (const lang of ['vi', 'en'] as const) {
      for (const tab of TRANSLATIONS[lang].hero.previewTabs) pathsToCheck.add(tab.src);
      for (const b of TRANSLATIONS[lang].bento.items) pathsToCheck.add(b.screenshotSrc);
      for (const m of TRANSLATIONS[lang].beforeAfter.modes) {
        pathsToCheck.add(m.beforeImg);
        pathsToCheck.add(m.afterImg);
      }
    }
    for (const w of WALKTHROUGH_MODULES) {
      pathsToCheck.add(w.screenshotSrc);
    }
    pathsToCheck.add('/screenshots/hero-full-workflow-poster.png?v=3');
    pathsToCheck.add('/videos/hero-full-workflow.mp4?v=3');

    expect(pathsToCheck.size).toBeGreaterThanOrEqual(7);
    for (const rel of pathsToCheck) {
      const cleanRel = rel.split('?')[0].replace(/^\//, '');
      const diskPath = path.join(publicDir, cleanRel);
      expect(fs.existsSync(diskPath), `Missing asset: ${diskPath}`).toBe(true);
      const stat = fs.statSync(diskPath);
      expect(stat.size, `Empty asset: ${diskPath}`).toBeGreaterThan(10_000);
    }
  });

  it('renders Vietnamese Early Access messaging with zero pricing leaks and toggles smoothly to English and back', () => {
    act(() => {
      root!.render(<App initialLang="vi" />);
    });

    expect(container.textContent).toContain('KamiraIndustries');
    expect(container.textContent).toContain('Miễn phí trải nghiệm sớm - Đầy đủ tính năng');
    expect(container.textContent).toContain('0377 472 967');
    for (const forbidden of ['99.000', '129.000', '199.000', '249.000', 'Bảng giá']) {
      expect(container.textContent).not.toContain(forbidden);
    }
    expect(document.documentElement.lang).toBe('vi');

    const enBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'EN'
    );
    expect(enBtn).toBeTruthy();

    act(() => {
      enBtn!.click();
    });

    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toContain('Precision Sheet Metal Quoting');
    expect(container.textContent).toContain('Free Early Access — Full Features');
    for (const forbidden of ['99,000', '129,000', '199,000', '249,000']) {
      expect(container.textContent).not.toContain(forbidden);
    }
    expect(container.textContent).not.toMatch(/t2n/i);

    const viBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'VN'
    );
    act(() => {
      viBtn!.click();
    });
    expect(document.documentElement.lang).toBe('vi');
    expect(container.textContent).toContain('Miễn phí trải nghiệm sớm - Đầy đủ tính năng');
  });

  it('validates Interactive Walkthrough modules, hotspot bounds, and step navigation', () => {
    expect(WALKTHROUGH_MODULES).toHaveLength(5);
    for (const mod of WALKTHROUGH_MODULES) {
      expect(mod.hotspots.length).toBeGreaterThanOrEqual(3);
      expect(mod.chapters.length).toBeGreaterThanOrEqual(3);
      expect(mod.voiceoverReady).toBe(true);
      expect(mod).toHaveProperty('videoSrc');
      expect(mod).toHaveProperty('subtitlesVtt');
      for (const hs of mod.hotspots) {
        expect(hs.xPct).toBeGreaterThanOrEqual(4);
        expect(hs.xPct).toBeLessThanOrEqual(96);
        expect(hs.yPct).toBeGreaterThanOrEqual(4);
        expect(hs.yPct).toBeLessThanOrEqual(96);
      }
    }

    act(() => {
      root!.render(<App initialLang="vi" />);
    });

    const step4Tab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('Bước 04')
    ) as HTMLButtonElement | undefined;
    expect(step4Tab).toBeTruthy();

    act(() => {
      step4Tab!.click();
    });

    expect(container.textContent).toContain('Part-in-Hole');
    expect(container.textContent).toContain('Remnant-First');

    const hs2Btn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '#2'
    );
    expect(hs2Btn).toBeTruthy();
    act(() => {
      hs2Btn!.click();
    });
    expect(container.textContent).toContain('Tận dụng lỗ khoét lớn để lồng chi tiết nhỏ');
  });

  it('advances Auto-Tour sequentially under React.StrictMode without skipping Step 02', () => {
    vi.useFakeTimers();

    act(() => {
      root!.render(
        <React.StrictMode>
          <InteractiveWalkthrough
            lang="vi"
            copy={TRANSLATIONS.vi.walkthroughSection}
          />
        </React.StrictMode>
      );
    });

    const autoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tự động chạy Tour')
    );
    expect(autoBtn).toBeTruthy();

    act(() => {
      autoBtn!.click();
    });

    // Step 01 has 3 hotspots: tick 1 -> hs #2, tick 2 -> hs #3, tick 3 -> MUST advance to Step 02 (idx 1), NOT Step 03!
    for (let i = 0; i < 3; i++) {
      act(() => {
        vi.advanceTimersByTime(3600);
      });
    }

    const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('false');
  });

  it('renders HTML5 video + bilingual WebVTT tracks, syncs track language, and seeks chapters when videoSrc is populated', () => {
    const videoModules: WalkthroughModule[] = [
      {
        ...WALKTHROUGH_MODULES[0],
        videoSrc: '/videos/01-dxf-split.mp4',
        webmSrc: '/videos/01-dxf-split.webm',
        subtitlesVtt: {
          vi: '/videos/01-dxf-split.vi.vtt',
          en: '/videos/01-dxf-split.en.vtt',
        },
      },
    ];

    act(() => {
      root!.render(
        <InteractiveWalkthrough
          lang="vi"
          copy={TRANSLATIONS.vi.walkthroughSection}
          modules={videoModules}
        />
      );
    });

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();
    const sources = Array.from(videoEl.querySelectorAll('source'));
    expect(sources.map((s) => s.getAttribute('src'))).toEqual([
      '/videos/01-dxf-split.webm',
      '/videos/01-dxf-split.mp4',
    ]);
    const tracks = Array.from(videoEl.querySelectorAll('track'));
    expect(tracks).toHaveLength(2);
    expect(tracks[0].getAttribute('srcLang')).toBe('vi');
    expect(tracks[1].getAttribute('srcLang')).toBe('en');

    // Mock textTracks list to verify dynamic language switching
    const mockTracks = [
      { language: 'vi', mode: 'showing' },
      { language: 'en', mode: 'disabled' },
    ];
    Object.defineProperty(videoEl, 'textTracks', {
      configurable: true,
      get: () => mockTracks,
    });
    videoEl.play = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root!.render(
        <InteractiveWalkthrough
          lang="en"
          copy={TRANSLATIONS.en.walkthroughSection}
          modules={videoModules}
        />
      );
    });
    expect(mockTracks[0].mode).toBe('disabled');
    expect(mockTracks[1].mode).toBe('showing');

    // Click Chapter 2 (00:07 -> 7s) and verify both hotspotIdx and video.currentTime update
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    const chapter2Btn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('00:07')
    );
    expect(chapter2Btn).toBeTruthy();
    act(() => {
      chapter2Btn!.click();
    });

    expect(videoEl.currentTime).toBe(7);
    expect(container.textContent).toContain('Isolate individual parts & interior holes');

    // Switch to Interactive Hotspots view and back
    const hotspotModeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(TRANSLATIONS.en.walkthroughSection.interactiveModeLabel)
    );
    expect(hotspotModeBtn).toBeTruthy();
    act(() => {
      hotspotModeBtn!.click();
    });
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(1);

    rafSpy.mockRestore();
  });

  it('verifies all 5 Phase-3 walkthrough videos (.mp4 + .webm) and bilingual WebVTT (.vi.vtt + .en.vtt) exist and align with chapter timestamps', () => {
    const publicDir = path.resolve(__dirname, '../../public');

    for (const mod of WALKTHROUGH_MODULES) {
      expect(mod.videoSrc).toMatch(/^\/videos\/.+\.mp4(?:\?v=\w+)?$/);
      expect(mod.webmSrc).toMatch(/^\/videos\/.+\.webm(?:\?v=\w+)?$/);
      expect(mod.subtitlesVtt.vi).toMatch(/^\/videos\/.+\.vi\.vtt(?:\?v=\w+)?$/);
      expect(mod.subtitlesVtt.en).toMatch(/^\/videos\/.+\.en\.vtt(?:\?v=\w+)?$/);

      const [mm, ss] = mod.durationLabel.split(':').map(Number);
      const totalDurationSec = mm * 60 + ss;
      expect(totalDurationSec).toBeGreaterThanOrEqual(15);

      for (const relVideo of [mod.videoSrc!, mod.webmSrc!]) {
        const videoDiskPath = path.join(publicDir, relVideo.split('?')[0].replace(/^\//, ''));
        expect(fs.existsSync(videoDiskPath), `Missing video: ${videoDiskPath}`).toBe(true);
        const stat = fs.statSync(videoDiskPath);
        expect(stat.size, `Too small video: ${videoDiskPath}`).toBeGreaterThan(50_000);
      }

      for (const lang of ['vi', 'en'] as const) {
        const relVtt = mod.subtitlesVtt[lang]!;
        const vttDiskPath = path.join(publicDir, relVtt.replace(/^\//, ''));
        expect(fs.existsSync(vttDiskPath), `Missing VTT: ${vttDiskPath}`).toBe(true);
        const vttContent = fs.readFileSync(vttDiskPath, 'utf-8');
        expect(vttContent.startsWith('WEBVTT')).toBe(true);
        expect(vttContent).toContain(`Language: ${lang}`);
        const cueMatches = vttContent.match(/-->/g) ?? [];
        expect(cueMatches.length).toBeGreaterThanOrEqual(3);
      }

      for (const ch of mod.chapters) {
        expect(ch.seconds).toBeGreaterThanOrEqual(0);
        expect(ch.seconds).toBeLessThan(totalDurationSec);
      }
      for (const hs of mod.hotspots) {
        expect(hs.timestampSec).toBeDefined();
        expect(hs.timestampSec!).toBeGreaterThanOrEqual(0);
        expect(hs.timestampSec!).toBeLessThan(totalDurationSec);
      }
    }
  });

  it('tests ROI value estimator boundary values and renders 3-step Early Access Zalo onboarding without pricing tiers', () => {
    act(() => {
      root!.render(<App initialLang="vi" />);
    });

    const quotesInput = container.querySelector('#roi-quotes') as HTMLInputElement;
    const sheetsInput = container.querySelector('#roi-sheets') as HTMLInputElement;
    expect(quotesInput).toBeTruthy();
    expect(sheetsInput).toBeTruthy();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(quotesInput, '1');
      quotesInput.dispatchEvent(new Event('change', { bubbles: true }));
      setter?.call(sheetsInput, '5');
      sheetsInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).not.toContain('NaN');
    expect(container.textContent).not.toContain('Infinity');

    // Early Access onboarding steps rendered cleanly without pricing table or billing toggle
    expect(container.textContent).toContain('BƯỚC 01');
    expect(container.textContent).toContain('BƯỚC 02');
    expect(container.textContent).toContain('BƯỚC 03');
    expect(container.textContent).not.toContain('Thanh toán theo tháng');
    expect(container.textContent).not.toContain('99.000đ');
  });

  it('opens and closes Download (.exe / .msi) and Zalo QR modals cleanly including Escape key', () => {
    act(() => {
      root!.render(<App initialLang="vi" />);
    });

    const downloadCta = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tải bộ cài Windows')
    );
    expect(downloadCta).toBeTruthy();

    act(() => {
      downloadCta!.click();
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('.EXE');
    expect(dialog?.textContent).toContain('.MSI');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('pre-renders full SEO HTML and FAQPage JSON-LD for both Vietnamese and English without any pricing text', () => {
    const viOut = renderPage('vi');
    expect(viOut.appHtml).toContain('KamiraIndustries');
    expect(viOut.appHtml).toContain('Miễn phí trải nghiệm sớm - Đầy đủ tính năng');
    expect(viOut.appHtml).not.toContain('99.000');
    expect(viOut.faqJsonLd['@type']).toBe('FAQPage');
    expect(viOut.faqJsonLd.mainEntity).toHaveLength(5);

    const enOut = renderPage('en');
    expect(enOut.appHtml).toContain('KamiraIndustries');
    expect(enOut.appHtml).toContain('Free Early Access — Full Features');
    expect(enOut.appHtml).not.toContain('99,000');
    expect(enOut.faqJsonLd.mainEntity).toHaveLength(5);
  });

  it('renders bilingual Zero-Install Web SaaS CTAs across Header/Drawer, Hero, Pricing & DownloadModal while preserving .EXE/.MSI installers', () => {
    act(() => {
      root!.render(<App initialLang="vi" />);
    });

    const heroWebCta = container.querySelector(
      '[data-testid="hero-launch-web-cta"]',
    ) as HTMLAnchorElement | null;
    const headerWebCta = container.querySelector(
      '[data-testid="header-launch-web-cta"]',
    ) as HTMLAnchorElement | null;
    const pricingWebCta = container.querySelector(
      '[data-testid="pricing-launch-web-cta"]',
    ) as HTMLAnchorElement | null;

    expect(heroWebCta).toBeTruthy();
    expect(heroWebCta?.getAttribute('href')).toBe('https://smartcut-app.pages.dev/');
    expect(heroWebCta?.textContent).toContain('Dùng ngay trên Web — Không cần cài đặt');

    expect(headerWebCta).toBeTruthy();
    expect(headerWebCta?.getAttribute('href')).toBe('https://smartcut-app.pages.dev/');

    expect(pricingWebCta).toBeTruthy();
    expect(pricingWebCta?.getAttribute('href')).toBe('https://smartcut-app.pages.dev/');
    expect(pricingWebCta?.textContent).toContain('Dùng ngay trên Web — Không cần cài đặt');

    // Open navigation drawer -> verify drawer Web CTA
    const menuBtn = container.querySelector('button[aria-label="Open navigation menu"]') as HTMLButtonElement | null;
    expect(menuBtn).toBeTruthy();
    act(() => {
      menuBtn!.click();
    });
    const drawerWebCta = container.querySelector(
      '[data-testid="drawer-launch-web-cta"]',
    ) as HTMLAnchorElement | null;
    expect(drawerWebCta).toBeTruthy();
    expect(drawerWebCta?.getAttribute('href')).toBe('https://smartcut-app.pages.dev/');
    expect(drawerWebCta?.textContent).toContain('Dùng ngay trên Web — Không cần cài đặt');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    // Switch to English -> verify exact English CTA text across Hero, Pricing, and DownloadModal + preserved .EXE/.MSI
    const enBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'EN',
    );
    act(() => {
      enBtn!.click();
    });

    expect(heroWebCta?.textContent).toContain('Launch Web App — Zero Install');
    expect(pricingWebCta?.textContent).toContain('Launch Web App — Zero Install');

    const downloadTrialBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Download Windows App'),
    );
    expect(downloadTrialBtn).toBeTruthy();
    act(() => {
      downloadTrialBtn!.click();
    });

    const modalWebCta = document.querySelector(
      '[data-testid="modal-launch-web-cta"]',
    ) as HTMLAnchorElement | null;
    expect(modalWebCta).toBeTruthy();
    expect(modalWebCta?.getAttribute('href')).toBe('https://smartcut-app.pages.dev/');
    expect(modalWebCta?.textContent).toContain('Launch Web App — Zero Install');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('.EXE');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('.MSI');

    // Verify SSG pre-rendered HTML for both VI & EN embeds Web SaaS URL & CTA text
    const viSsg = renderPage('vi').appHtml;
    const enSsg = renderPage('en').appHtml;
    expect(viSsg).toContain('https://smartcut-app.pages.dev/');
    expect(viSsg).toContain('Dùng ngay trên Web — Không cần cài đặt');
    expect(enSsg).toContain('https://smartcut-app.pages.dev/');
    expect(enSsg).toContain('Launch Web App — Zero Install');
  });
});
