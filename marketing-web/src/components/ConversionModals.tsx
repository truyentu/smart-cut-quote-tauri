import React, { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  HardDriveDownload,
  MessageCircle,
  X,
} from 'lucide-react';
import { SITE_CONFIG } from '../data/siteConfig';
import type { TranslationDictionary } from '../data/translations';
import { ZaloQrSvg } from './ZaloQrSvg';

interface DownloadModalProps {
  open: boolean;
  onClose: () => void;
  copy: TranslationDictionary['modals'];
}

export const DownloadModal: React.FC<DownloadModalProps> = ({ open, onClose, copy }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-white rounded-3xl p-7 sm:p-9 shadow-2xl text-obsidian-950"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={copy.closeBtn}
          className="absolute top-5 right-5 w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-obsidian-950 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-[11px] tracking-[0.22em] uppercase text-ink-500 font-medium mb-2">
          WEB CLOUD SAAS & WINDOWS 10/11 (64-BIT)
        </div>

        <h3 id="download-modal-title" className="text-2xl font-medium text-obsidian-950 tracking-tight">
          {copy.downloadTitle}
        </h3>
        <p className="mt-1.5 text-sm text-ink-700">{copy.downloadSubtitle}</p>

        <div className="mt-6 space-y-3">
          <a
            href={SITE_CONFIG.webAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="modal-launch-web-cta"
            className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-obsidian-950 hover:bg-obsidian-850 text-white transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Globe className="w-5 h-5 shrink-0" />
              <div>
                <div className="text-sm font-semibold">{copy.webSaasTitle}</div>
                <div className="text-xs text-white/70">{copy.webSaasSubtitle}</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 text-xs font-mono font-semibold shrink-0">
              WEB
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </a>

          <a
            href={SITE_CONFIG.installers.exe.href}
            download={SITE_CONFIG.installers.exe.filename}
            className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-stone-50 hover:bg-stone-100 border border-black/15 text-obsidian-950 transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Download className="w-5 h-5 shrink-0" />
              <div>
                <div className="text-sm font-semibold">
                  {SITE_CONFIG.installers.exe.formatLabel}
                </div>
                <div className="text-xs text-ink-500">
                  {copy.recommendedBadge} · {SITE_CONFIG.installers.exe.sizeApprox}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-obsidian-950 text-white text-xs font-mono font-semibold">
              .EXE
            </span>
          </a>

          <a
            href={SITE_CONFIG.installers.msi.href}
            download={SITE_CONFIG.installers.msi.filename}
            className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-stone-50 hover:bg-stone-100 border border-black/10 text-obsidian-950 transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <HardDriveDownload className="w-5 h-5 shrink-0" />
              <div>
                <div className="text-sm font-semibold">
                  {SITE_CONFIG.installers.msi.formatLabel}
                </div>
                <div className="text-xs text-ink-500">
                  {SITE_CONFIG.installers.msi.osRequirement} · {SITE_CONFIG.installers.msi.sizeApprox}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-stone-200 text-obsidian-950 text-xs font-mono font-semibold">
              .MSI
            </span>
          </a>
        </div>

        <div className="mt-5 rounded-2xl bg-stone-50 p-4">
          <ul className="space-y-1.5 text-xs text-ink-700">
            {copy.systemReqs.map((req, idx) => (
              <li key={idx} className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-obsidian-950 shrink-0" />
                <span>{req}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-ink-500">
          <span>{copy.zaloHelpNote}</span>
          <a
            href={SITE_CONFIG.zaloUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-obsidian-950 font-semibold hover:underline"
          >
            Zalo {SITE_CONFIG.zaloPhoneFormatted}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};

interface ZaloModalProps {
  open: boolean;
  onClose: () => void;
  copy: TranslationDictionary['modals'];
}

export const ZaloModal: React.FC<ZaloModalProps> = ({ open, onClose, copy }) => {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(SITE_CONFIG.zaloPhone);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="zalo-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-sm bg-white rounded-3xl p-7 sm:p-8 shadow-2xl text-center text-obsidian-950"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={copy.closeBtn}
          className="absolute top-5 right-5 w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-obsidian-950 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-[11px] tracking-[0.22em] uppercase text-ink-500 font-medium mb-1">
          ZALO · {SITE_CONFIG.zaloPhoneFormatted}
        </div>

        <h3 id="zalo-modal-title" className="text-xl font-medium text-obsidian-950">
          {copy.zaloModalTitle}
        </h3>
        <p className="mt-1.5 text-xs sm:text-sm text-ink-700">{copy.zaloModalSubtitle}</p>

        <div className="my-6 inline-block p-4 rounded-2xl border border-black/10 bg-white shadow-sm">
          <ZaloQrSvg className="w-40 h-40" />
        </div>

        <div className="space-y-2">
          <a
            href={SITE_CONFIG.zaloUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-obsidian-950 hover:bg-obsidian-850 text-white font-semibold text-sm transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            {copy.openZaloDirect}
          </a>
          <button
            type="button"
            onClick={handleCopy}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-obsidian-950 text-xs font-mono font-semibold transition-colors"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? copy.copiedPhone : `${copy.copyPhone}: ${SITE_CONFIG.zaloPhone}`}
          </button>
        </div>
      </div>
    </div>
  );
};

interface LightboxModalProps {
  src: string | null;
  alt: string;
  onClose: () => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({ src, alt, onClose }) => {
  if (!src) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-black/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div className="relative max-w-6xl w-full" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image preview"
          className="absolute -top-11 right-0 px-3.5 py-1.5 rounded-full bg-white text-obsidian-950 text-xs font-medium inline-flex items-center gap-1.5"
        >
          <X className="w-4 h-4" /> ESC
        </button>
        <img
          src={src}
          alt={alt}
          className="w-full max-h-[85vh] object-contain rounded-2xl bg-white shadow-2xl"
        />
        <p className="mt-3 text-center text-xs sm:text-sm text-white/75">{alt}</p>
      </div>
    </div>
  );
};
