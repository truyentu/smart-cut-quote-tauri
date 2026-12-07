import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Globe,
  HardDriveDownload,
  Menu,
  MessageCircle,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { SITE_CONFIG, type Lang } from './data/siteConfig';
import { TRANSLATIONS } from './data/translations';
import { BeforeAfterSlider } from './components/BeforeAfterSlider';
import { InteractiveWalkthrough } from './components/InteractiveWalkthrough';
import { RoiCalculator } from './components/RoiCalculator';
import { DownloadModal, LightboxModal, ZaloModal } from './components/ConversionModals';
import { ZaloQrSvg } from './components/ZaloQrSvg';

export interface AppProps {
  initialLang?: Lang;
}

const SHOWROOM_TO_MODULE_INDEX: Record<string, number> = {
  'bento-split': 0,
  'bento-photo': 1,
  'bento-minicad': 2,
  'bento-nesting': 3,
  'bento-vietqr': 4,
};

export const App: React.FC<AppProps> = ({ initialLang = 'vi' }) => {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [menuDrawerOpen, setMenuDrawerOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [zaloModalOpen, setZaloModalOpen] = useState(false);
  const [walkthroughJump, setWalkthroughJump] = useState<{ moduleIdx: number; seq: number } | null>(
    null
  );
  const [lightbox, setLightbox] = useState<{ src: string | null; alt: string }>({
    src: null,
    alt: '',
  });

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const qLang = params.get('lang');
    if (qLang === 'en' || qLang === 'vi') {
      setLang(qLang);
      return;
    }
    if (window.location.pathname.startsWith('/en')) {
      setLang('en');
      return;
    }
    try {
      const saved = window.localStorage.getItem('smartcut_lang');
      if (saved === 'en' || saved === 'vi') {
        setLang(saved);
      }
    } catch {
      // Ignore storage errors in restricted WebViews
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title = t.meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute('content', t.meta.description);
    }
    try {
      window.localStorage.setItem('smartcut_lang', lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang, t.meta.title, t.meta.description]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuDrawerOpen(false);
        setDownloadModalOpen(false);
        setZaloModalOpen(false);
        setLightbox({ src: null, alt: '' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectShowroomCard = (id: string, fallbackSrc: string, fallbackAlt: string) => {
    const mappedIdx = SHOWROOM_TO_MODULE_INDEX[id];
    if (mappedIdx !== undefined) {
      setWalkthroughJump((prev) => ({ moduleIdx: mappedIdx, seq: (prev?.seq ?? 0) + 1 }));
      const el = document.getElementById('walkthrough');
      el?.scrollIntoView({ behavior: 'smooth' });
    } else {
      setLightbox({ src: fallbackSrc, alt: fallbackAlt });
    }
  };

  return (
    <div id="top" className="min-h-screen bg-white text-obsidian-950 flex flex-col pb-14 md:pb-0">
      {/* TRUE TRANSLUCENT FROSTED GLASS HEADER (Glides transparently over content) */}
      <header className="sticky top-0 z-40 glass-header text-obsidian-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between relative">
          {/* Left: ≡ Menu */}
          <button
            type="button"
            onClick={() => setMenuDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex items-center gap-2 px-3 py-1.5 -ml-2 rounded-lg text-sm font-medium text-obsidian-950/85 hover:text-obsidian-950 hover:bg-black/[0.05] transition-colors"
          >
            <Menu className="w-5 h-5" />
            <span>Menu</span>
          </button>

          {/* Center: Wide-Tracked Brand Wordmark */}
          <a href="#top" className="absolute left-1/2 -translate-x-1/2 text-center">
            <div className="porsche-wordmark text-xs sm:text-base text-obsidian-950">
              SMARTCUT
            </div>
            <div className="hidden sm:block text-[9px] tracking-[0.28em] uppercase text-ink-500 mt-0.5">
              {SITE_CONFIG.brandName}
            </div>
          </a>

          {/* Right: VN/EN Switcher + Sleek Obsidian Pill CTA */}
          <div className="flex items-center gap-2.5">
            <div
              role="group"
              aria-label="Language switcher"
              className="inline-flex rounded-full bg-black/[0.06] p-0.5"
            >
              <button
                type="button"
                onClick={() => setLang('vi')}
                aria-pressed={lang === 'vi'}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold transition-all ${
                  lang === 'vi'
                    ? 'bg-obsidian-950 text-white shadow-sm'
                    : 'text-ink-700 hover:text-obsidian-950'
                }`}
              >
                VN
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold transition-all ${
                  lang === 'en'
                    ? 'bg-obsidian-950 text-white shadow-sm'
                    : 'text-ink-700 hover:text-obsidian-950'
                }`}
              >
                EN
              </button>
            </div>

            <a
              href={SITE_CONFIG.webAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="header-launch-web-cta"
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-obsidian-950 text-white hover:bg-obsidian-850 text-xs font-semibold transition-colors"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{t.nav.launchWeb}</span>
            </a>

            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="hidden lg:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.nav.downloadTrial}</span>
            </button>
          </div>
        </div>
      </header>

      {/* SLIDE-OVER NAVIGATION DRAWER */}
      {menuDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex"
          onClick={() => setMenuDrawerOpen(false)}
        >
          <nav
            className="w-full max-w-sm bg-white/95 backdrop-blur-xl text-obsidian-950 h-full p-8 flex flex-col justify-between shadow-2xl border-r border-black/[0.06]"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-6 border-b border-black/10">
                <span className="porsche-wordmark text-xs text-obsidian-950">SMARTCUT</span>
                <button
                  type="button"
                  onClick={() => setMenuDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-6 space-y-1">
                {[
                  { href: '#features', label: t.nav.features },
                  { href: '#walkthrough', label: t.nav.walkthrough },
                  { href: '#before-after', label: t.nav.beforeAfter },
                  { href: '#roi', label: t.nav.roi },
                  { href: '#early-access', label: t.nav.earlyAccess },
                  { href: '#faq', label: t.nav.faq },
                ].map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuDrawerOpen(false)}
                    className="flex items-center justify-between py-3 px-3 rounded-xl text-lg font-medium text-obsidian-950 hover:bg-stone-100 transition-colors"
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="w-4 h-4 text-ink-500" />
                  </a>
                ))}
              </div>
            </div>

            <div className="pt-6 border-t border-black/10 space-y-2.5">
              <a
                href={SITE_CONFIG.webAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="drawer-launch-web-cta"
                onClick={() => setMenuDrawerOpen(false)}
                className="w-full py-3 px-4 rounded-xl bg-obsidian-950 text-white hover:bg-obsidian-850 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Globe className="w-4 h-4 shrink-0" />
                <span>{t.nav.launchWebFull}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0 opacity-80" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setMenuDrawerOpen(false);
                  setDownloadModalOpen(true);
                }}
                className="w-full py-3 px-4 rounded-xl bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>{t.hero.primaryCta}</span>
              </button>
              <a
                href={SITE_CONFIG.zaloUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-stone-100 text-obsidian-950 text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t.nav.chatZalo}</span>
              </a>
            </div>
          </nav>
        </div>
      )}

      {/* 90% UNIFIED DAYLIGHT PORCELAIN GALLERY (Zero Dark Overlays Suffocating Media, Zero Split-Theme Disharmony) */}
      <main className="flex-1 bg-white">
        {/* STAGE 1: DAYLIGHT CINEMA SHOWCASE HERO (100% Un-dimmed Video Clarity + Frosted Glass Floating HUD) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-8 pt-8 sm:pt-12 pb-10">
          <div className="mb-8">
            <div className="max-w-3xl">
              <div className="text-[11px] tracking-[0.26em] uppercase text-ink-500 font-medium mb-2.5">
                {t.hero.eyebrow}
              </div>

              <h1 className="text-4xl sm:text-6xl font-medium text-obsidian-950 tracking-tight leading-[1.06]">
                {t.hero.headlineStart}
                <span>{t.hero.headlineAccent}</span>
                {t.hero.headlineEnd}
              </h1>

              <p className="mt-3.5 text-base sm:text-lg text-ink-700 font-normal leading-relaxed max-w-2xl">
                {t.hero.subheadline}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href={SITE_CONFIG.webAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="hero-launch-web-cta"
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-obsidian-950 text-white hover:bg-obsidian-850 font-semibold text-sm transition-colors shadow-sm"
              >
                <Globe className="w-4 h-4 shrink-0" />
                <span>{t.hero.webSaasCta}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0 opacity-80" />
              </a>

              <button
                type="button"
                onClick={() => setDownloadModalOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 font-semibold text-sm transition-colors shadow-sm"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{t.hero.primaryCta}</span>
              </button>

              <a
                href="#walkthrough"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-stone-100 hover:bg-stone-200 text-obsidian-950 text-sm font-medium transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{t.hero.watchTourCta}</span>
              </a>

              <a
                href={SITE_CONFIG.zaloUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                    e.preventDefault();
                    setZaloModalOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-3.5 rounded-full text-ink-700 hover:text-obsidian-950 text-sm font-medium transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t.hero.secondaryCta}</span>
              </a>
            </div>
          </div>

          {/* 100% Clear Un-Dimmed Motion Stage on Soft Porcelain Pedestal + Unobstructed Spec Bar */}
          <div className="relative rounded-3xl bg-stone-50 p-2.5 sm:p-4 border border-black/[0.07] shadow-gallery">
            <div className="relative rounded-2xl overflow-hidden border border-black/[0.08] bg-white shadow-elevated">
              <video
                autoPlay
                muted
                loop
                controls
                playsInline
                poster="/screenshots/hero-full-workflow-poster.png?v=3"
                className="block w-full h-auto"
              >
                <source src="/videos/hero-full-workflow.mp4?v=3" type="video/mp4" />
              </video>
            </div>

            {/* Translucent Frosted Glass Spec Bar Below Video (Zero obstruction of bottom SmartCut controls) */}
            <div className="hidden sm:flex glass-hud mt-3 rounded-2xl px-5 py-3 items-center justify-between gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-obsidian-950">
                <span className="font-semibold">{t.topRibbon.priceHighlight}</span>
                <span className="text-ink-500">·</span>
                <span className="text-ink-700">{t.topRibbon.message}</span>
              </div>
              <span className="font-mono text-[11px] text-ink-700 shrink-0 hidden lg:inline">
                {t.hero.primarySub}
              </span>
            </div>

            {/* Mobile Spec Caption */}
            <div className="sm:hidden pt-3 px-2 text-center text-[11px] text-ink-700">
              <span className="font-semibold text-obsidian-950">{t.topRibbon.priceHighlight}</span>
              <span className="mx-1.5">·</span>
              <span>{t.topRibbon.message}</span>
            </div>
          </div>

          {/* 3 Harmonious Soft-Porcelain Spotlight Tiles */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
            {t.hero.stats.slice(0, 3).map((st, idx) => (
              <a
                key={st.value}
                href={idx === 2 ? '#early-access' : '#walkthrough'}
                className="group rounded-2xl bg-stone-50 hover:bg-stone-100 border border-black/[0.06] p-5 flex items-center justify-between gap-4 transition-colors"
              >
                <div>
                  <div className="text-xl sm:text-2xl font-semibold text-obsidian-950 tracking-tight">
                    {st.value}
                  </div>
                  <div className="text-xs sm:text-sm text-ink-700 mt-0.5">{st.label}</div>
                </div>
                <span className="w-9 h-9 rounded-full border border-black/15 bg-white flex items-center justify-center text-obsidian-950 group-hover:bg-obsidian-950 group-hover:text-white transition-colors shrink-0">
                  <ArrowRight className="w-4 h-4" />
                </span>
              </a>
            ))}
          </div>
        </section>

        {/* STAGE 2: SOFT PORCELAIN SHOWROOM CARDS (100% Polarity Match with Light-UI App Screenshots) */}
        <section id="features" className="bg-white pt-10 sm:pt-16 pb-8 px-4 sm:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
              <div className="text-[11px] tracking-[0.24em] uppercase text-ink-500 font-medium mb-2">
                {t.bento.eyebrow}
              </div>
              <h2 className="text-3xl sm:text-5xl font-medium text-obsidian-950 tracking-tight">
                {t.bento.title}
              </h2>
            </div>

            {/* 2-Column Soft Porcelain Gallery Cards (Zero Harsh Black Boxes) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
              {t.bento.items.map((item) => (
                <article
                  key={item.id}
                  onClick={() =>
                    handleSelectShowroomCard(item.id, item.screenshotSrc, item.screenshotAlt)
                  }
                  className="group relative rounded-3xl overflow-hidden bg-stone-50 hover:bg-stone-100/90 border border-black/[0.06] p-6 sm:p-8 transition-colors cursor-pointer flex flex-col justify-between"
                >
                  {/* Top-Center Refined Nameplate */}
                  <div className="text-center">
                    <span className="text-xs tracking-[0.26em] uppercase font-semibold text-ink-700">
                      {item.badge}
                    </span>
                  </div>

                  {/* Center Floating Daylight App Window */}
                  <div className="my-6 rounded-2xl overflow-hidden border border-black/[0.08] shadow-elevated bg-white aspect-[1080/960] max-h-[260px] mx-auto w-full">
                    <img
                      src={item.screenshotSrc}
                      alt={item.screenshotAlt}
                      loading="lazy"
                      className="w-full h-full object-cover object-top group-hover:scale-[1.025] transition-transform duration-500"
                    />
                  </div>

                  {/* Bottom Bar: Translucent White Glass Pills + 1 Crisp Line + Circular Arrow */}
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {item.metrics.map((m) => (
                          <span
                            key={m}
                            className="glass-pill-light px-2.5 py-1 rounded-full text-[11px] font-medium text-obsidian-950"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-obsidian-950 leading-snug">
                        {item.title}
                      </h3>
                    </div>

                    <span className="w-10 h-10 rounded-full border border-black/15 bg-white flex items-center justify-center text-obsidian-950 group-hover:bg-obsidian-950 group-hover:text-white transition-all shrink-0 shadow-sm">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* STAGE 3: HARMONIOUS PORCELAIN 5-VIDEO STUDIO + GALLERY BEFORE/AFTER SLIDER */}
        <InteractiveWalkthrough
          lang={lang}
          copy={t.walkthroughSection}
          externalJump={walkthroughJump}
        />

        <BeforeAfterSlider copy={t.beforeAfter} />

        {/* STAGE 4: SEAMLESS DAYLIGHT ROI, PRICING, TESTIMONIALS & FAQ (Unified Light Theme All the Way Down) */}
        <div className="bg-white pt-6 pb-20">
          <RoiCalculator lang={lang} copy={t.roi} />

          {/* Early Access Full-Feature Onboarding Section (Zero Pricing Table) */}
          <section id="early-access" className="max-w-7xl mx-auto px-4 sm:px-8 pb-16 sm:pb-20">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
              <div>
                <div className="text-[11px] tracking-[0.24em] uppercase text-ink-500 font-medium">
                  {t.earlyAccess.eyebrow}
                </div>
                <h2 className="mt-1.5 text-3xl sm:text-4xl font-medium text-obsidian-950 tracking-tight">
                  {t.earlyAccess.title}
                </h2>
                <p className="mt-1.5 text-sm text-ink-700 max-w-2xl">{t.earlyAccess.subtitle}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={SITE_CONFIG.webAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="pricing-launch-web-cta"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-obsidian-950 hover:bg-obsidian-850 text-white text-xs font-semibold transition-colors shadow-sm"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.earlyAccess.webSaasBtn}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
                </a>
                <a
                  href={SITE_CONFIG.installers.exe.href}
                  download={SITE_CONFIG.installers.exe.filename}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-stone-50 hover:bg-stone-100 border border-black/10 text-xs font-medium text-obsidian-950 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.earlyAccess.downloadExeBtn}</span>
                </a>
                <a
                  href={SITE_CONFIG.installers.msi.href}
                  download={SITE_CONFIG.installers.msi.filename}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-stone-50 hover:bg-stone-100 border border-black/10 text-xs font-medium text-obsidian-950 transition-colors"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>{t.earlyAccess.downloadMsiBtn}</span>
                </a>
              </div>
            </div>

            {/* 3-Step Zalo Activation Flow */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {t.earlyAccess.steps.map((step) => (
                <div
                  key={step.stepNum}
                  className={`rounded-3xl p-7 sm:p-8 flex flex-col justify-between transition-all ${
                    step.highlighted
                      ? 'bg-white border-2 border-obsidian-950 shadow-elevated'
                      : 'bg-stone-50 border border-black/[0.06]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold tracking-widest uppercase text-ink-500">
                        {step.stepNum}
                      </span>
                      {step.badge && (
                        <span className="px-2.5 py-1 rounded-full bg-obsidian-950 text-white text-[10px] font-mono font-bold uppercase">
                          {step.badge}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-3 text-xl font-semibold text-obsidian-950">{step.title}</h3>
                    <p className="mt-2 text-xs sm:text-sm text-ink-700 leading-relaxed">
                      {step.description}
                    </p>

                    <ul className="mt-5 space-y-2.5">
                      {step.bullets.map((b) => (
                        <li key={b} className="flex items-start gap-2.5 text-sm text-obsidian-950">
                          <Check className="w-4 h-4 text-obsidian-950 shrink-0 mt-0.5" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8">
                    {step.ctaType === 'web' ? (
                      <a
                        href={SITE_CONFIG.webAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-3.5 px-5 rounded-full font-semibold text-sm inline-flex items-center justify-center gap-2 bg-obsidian-950 text-white hover:bg-obsidian-850 transition-colors"
                      >
                        <Globe className="w-4 h-4" />
                        <span>{step.ctaLabel}</span>
                        <ArrowUpRight className="w-4 h-4 opacity-80" />
                      </a>
                    ) : step.ctaType === 'download' ? (
                      <button
                        type="button"
                        onClick={() => setDownloadModalOpen(true)}
                        className="w-full py-3.5 px-5 rounded-full font-semibold text-sm inline-flex items-center justify-center gap-2 bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        <span>{step.ctaLabel}</span>
                      </button>
                    ) : (
                      <a
                        href={SITE_CONFIG.zaloUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-3.5 px-5 rounded-full font-semibold text-sm inline-flex items-center justify-center gap-2 bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{step.ctaLabel}</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* 3-Tile Soft Porcelain Offline Sovereignty Row */}
            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              {t.security.cards.map((card) => (
                <div
                  key={card.tag}
                  className="px-5 py-4 rounded-2xl bg-stone-50 border border-black/[0.06] flex items-center gap-3"
                >
                  <ShieldCheck className="w-4 h-4 text-obsidian-950 shrink-0" />
                  <div>
                    <div className="font-mono text-[10px] tracking-wider text-ink-500 uppercase">
                      {card.tag}
                    </div>
                    <div className="text-xs sm:text-sm font-medium text-obsidian-950">
                      {card.title}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Porcelain Quote Cards + Collapsed 5-Item FAQ + Zalo QR */}
          <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-8">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-14">
              {t.testimonials.items.map((item) => (
                <blockquote
                  key={item.author}
                  className="rounded-2xl bg-stone-50 border border-black/[0.06] p-6 flex flex-col justify-between"
                >
                  <div>
                    <span className="inline-block bg-white border border-black/[0.07] px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium text-obsidian-950 mb-3">
                      {item.metricBadge}
                    </span>
                    <p className="text-sm text-obsidian-950 leading-relaxed">“{item.quote}”</p>
                  </div>
                  <footer className="mt-4 pt-3 border-t border-black/[0.06] text-xs text-ink-500">
                    <strong className="text-obsidian-950 font-semibold">{item.author}</strong> ·{' '}
                    {item.workshop}
                  </footer>
                </blockquote>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7">
                <h2 className="text-2xl sm:text-3xl font-medium text-obsidian-950 tracking-tight mb-4">
                  {t.faq.title}
                </h2>

                <div className="divide-y divide-black/10 border-y border-black/10">
                  {t.faq.items.map((item, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          className="w-full py-4 text-left flex items-center justify-between gap-4 text-obsidian-950 hover:text-ink-700 transition-colors"
                        >
                          <span className="text-sm sm:text-base font-medium">{item.q}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-ink-500 shrink-0 transition-transform ${
                              isOpen ? 'rotate-180 text-obsidian-950' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="pb-4 text-xs sm:text-sm text-ink-700 leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Soft Porcelain Zalo QR Card */}
              <div className="lg:col-span-5 rounded-3xl bg-stone-50 border border-black/[0.06] p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div>
                  <div className="text-[11px] tracking-[0.22em] uppercase text-ink-500 font-medium">
                    {t.contact.eyebrow}
                  </div>
                  <h3 className="mt-1 text-xl sm:text-2xl font-medium text-obsidian-950">
                    {t.contact.title}
                  </h3>
                  <p className="mt-1.5 text-xs sm:text-sm text-ink-700 leading-relaxed">
                    {t.contact.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-5">
                  <div className="p-2.5 bg-white rounded-2xl border border-black/[0.07] shadow-panel shrink-0">
                    <ZaloQrSvg className="w-24 h-24" />
                  </div>
                  <div className="space-y-2">
                    <div className="text-sm font-semibold text-obsidian-950">
                      {t.contact.qrTitle}
                    </div>
                    <a
                      href={SITE_CONFIG.zaloUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-obsidian-950 hover:underline"
                    >
                      <span>{t.contact.zaloButton}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a
                        href={SITE_CONFIG.webAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="contact-launch-web-cta"
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-obsidian-950 hover:bg-obsidian-850 text-white text-xs font-semibold transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Web App</span>
                      </a>
                      <a
                        href={SITE_CONFIG.installers.exe.href}
                        download={SITE_CONFIG.installers.exe.filename}
                        className="px-3.5 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 text-xs font-semibold transition-colors"
                      >
                        .EXE
                      </a>
                      <a
                        href={SITE_CONFIG.installers.msi.href}
                        download={SITE_CONFIG.installers.msi.filename}
                        className="px-3.5 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-black/15 text-obsidian-950 text-xs font-medium transition-colors"
                      >
                        .MSI
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* STAGE 5 (ONLY 10% OF PAGE): PORSCHE-STYLE OBSIDIAN CLOSING ANCHOR FOOTER */}
      <footer className="bg-obsidian-950 text-white pt-12 pb-14 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex justify-center mb-10">
            <a
              href="#top"
              className="group inline-flex flex-col items-center gap-2 text-xs text-white/70 hover:text-white transition-colors"
            >
              <span className="w-10 h-10 rounded-full border border-white/25 flex items-center justify-center group-hover:bg-white group-hover:text-obsidian-950 transition-colors">
                <ArrowUp className="w-4 h-4" />
              </span>
              <span>{lang === 'vi' ? 'Cuộn lên đầu trang' : 'Scroll up'}</span>
            </a>
          </div>

          <div className="border-t border-white/10 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/50">
            <div>{t.contact.copyright}</div>
            <div className="flex items-center gap-5 font-mono">
              <a
                href={SITE_CONFIG.zaloUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/75 hover:text-white"
              >
                zalo.me/{SITE_CONFIG.zaloPhone}
              </a>
              <a href={SITE_CONFIG.telUrl} className="text-white/75 hover:text-white">
                {SITE_CONFIG.zaloPhoneFormatted}
              </a>
            </div>
          </div>

          <div className="mt-10 text-center porsche-wordmark text-sm sm:text-xl text-white/90">
            KAMIRAINDUSTRIES
          </div>
        </div>
      </footer>

      {/* Mobile-Only Frosted Glass Sticky Conversion Bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 glass-header px-3 py-2 flex items-center gap-2">
        <a
          href={SITE_CONFIG.webAppUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="mobile-launch-web-cta"
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-full bg-obsidian-950 text-white text-xs font-semibold"
        >
          <Globe className="w-3.5 h-3.5 shrink-0" />
          <span>{t.nav.launchWeb}</span>
        </a>
        <button
          type="button"
          onClick={() => setDownloadModalOpen(true)}
          className="inline-flex items-center justify-center gap-1 py-2.5 px-3 rounded-full bg-white border border-black/15 text-obsidian-950 text-xs font-semibold shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>.EXE</span>
        </button>
        <a
          href={SITE_CONFIG.zaloUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1 py-2.5 px-3 rounded-full bg-stone-100 border border-black/10 text-obsidian-950 text-xs font-semibold shrink-0"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Zalo</span>
        </a>
      </div>

      {/* Modals */}
      <DownloadModal
        open={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        copy={t.modals}
      />
      <ZaloModal open={zaloModalOpen} onClose={() => setZaloModalOpen(false)} copy={t.modals} />
      <LightboxModal
        src={lightbox.src}
        alt={lightbox.alt}
        onClose={() => setLightbox({ src: null, alt: '' })}
      />
    </div>
  );
};

export default App;
