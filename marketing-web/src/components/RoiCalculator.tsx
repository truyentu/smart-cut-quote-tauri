import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Globe } from 'lucide-react';
import { SITE_CONFIG, type Lang } from '../data/siteConfig';
import type { TranslationDictionary } from '../data/translations';

interface RoiCalculatorProps {
  lang: Lang;
  copy: TranslationDictionary['roi'];
}

function formatVnd(amount: number, lang: Lang): string {
  const rounded = Math.round(amount);
  const formatted = rounded.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
  return lang === 'vi' ? `${formatted}đ` : `${formatted}₫`;
}

export const RoiCalculator: React.FC<RoiCalculatorProps> = ({ lang, copy }) => {
  const [quotesPerDay, setQuotesPerDay] = useState(8);
  const [sheetsPerMonth, setSheetsPerMonth] = useState(40);

  const calc = useMemo(() => {
    const workingDays = 26;
    const minutesSaved = 25;
    const hourlyLaborVnd = 65000;
    const avgSheetPrice = 2800000;
    const conservativeYieldSaveRatio = 0.04;

    const hoursSaved = Math.round(((quotesPerDay * minutesSaved * workingDays) / 60) * 10) / 10;
    const laborSavedVnd = hoursSaved * hourlyLaborVnd;
    const steelSavedVnd = sheetsPerMonth * avgSheetPrice * conservativeYieldSaveRatio;
    const totalMonthlyVnd = laborSavedVnd + steelSavedVnd;
    const totalAnnualVnd = totalMonthlyVnd * 12;

    return {
      hoursSaved,
      steelSavedVnd,
      totalMonthlyVnd,
      totalAnnualVnd,
    };
  }, [quotesPerDay, sheetsPerMonth]);

  return (
    <section id="roi" className="max-w-7xl mx-auto px-4 sm:px-8 pb-14 sm:pb-20">
      {/* Soft Porcelain Card Harmonized with Daylight Gallery */}
      <div className="rounded-3xl bg-stone-50 border border-black/[0.06] p-6 sm:p-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-8">
          <div>
            <div className="text-[11px] tracking-[0.24em] uppercase text-ink-500 font-medium">
              {copy.eyebrow}
            </div>
            <h2 className="mt-1 text-2xl sm:text-3xl font-medium text-obsidian-950 tracking-tight">
              {copy.title}
            </h2>
          </div>
          <span className="text-xs text-ink-500">{copy.disclaimer}</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left: 2 Monochrome Porcelain Sliders */}
          <div className="lg:col-span-6 space-y-6">
            <div>
              <div className="flex justify-between items-baseline mb-2.5">
                <label htmlFor="roi-quotes" className="text-sm font-medium text-obsidian-950">
                  {copy.quotesPerDayLabel}
                </label>
                <span className="font-mono text-xs font-semibold text-obsidian-950 glass-pill-light px-3 py-1 rounded-full">
                  {quotesPerDay} {lang === 'vi' ? 'đơn/ngày' : 'quotes/day'}
                </span>
              </div>
              <input
                id="roi-quotes"
                type="range"
                min={1}
                max={40}
                value={quotesPerDay}
                onChange={(e) => setQuotesPerDay(Number(e.target.value))}
                className="w-full porcelain-range cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between items-baseline mb-2.5">
                <label htmlFor="roi-sheets" className="text-sm font-medium text-obsidian-950">
                  {copy.sheetsPerMonthLabel}
                </label>
                <span className="font-mono text-xs font-semibold text-obsidian-950 glass-pill-light px-3 py-1 rounded-full">
                  {sheetsPerMonth} {lang === 'vi' ? 'tấm/tháng' : 'sheets/mo'}
                </span>
              </div>
              <input
                id="roi-sheets"
                type="range"
                min={5}
                max={300}
                step={5}
                value={sheetsPerMonth}
                onChange={(e) => setSheetsPerMonth(Number(e.target.value))}
                className="w-full porcelain-range cursor-pointer"
              />
            </div>
          </div>

          {/* Right: Crisp White Value Card (No Software Pricing Mentioned) */}
          <div className="lg:col-span-6 rounded-2xl bg-white border border-black/[0.06] shadow-panel p-6 flex flex-col justify-between gap-5">
            <div className="grid grid-cols-2 gap-4 pb-4 border-b border-black/[0.06]">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-500">
                  {copy.estimatedHoursSaved}
                </div>
                <div className="font-mono text-xl font-semibold text-obsidian-950 mt-1">
                  {calc.hoursSaved} {lang === 'vi' ? 'giờ' : 'hrs'}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-500">
                  {copy.estimatedSteelSaved}
                </div>
                <div className="font-mono text-xl font-semibold text-obsidian-950 mt-1">
                  {formatVnd(calc.steelSavedVnd, lang)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-500">
                  {copy.monthlyTotalBenefit}
                </div>
                <div className="font-mono text-3xl sm:text-4xl font-semibold text-obsidian-950 mt-1">
                  {formatVnd(calc.totalMonthlyVnd, lang)}
                </div>
                <div className="text-xs text-ink-500 mt-1">
                  {copy.annualValueLabel}{' '}
                  <strong className="font-mono text-obsidian-950">
                    {formatVnd(calc.totalAnnualVnd, lang)}
                  </strong>
                </div>
              </div>
              <div className="text-right">
                <a
                  href={SITE_CONFIG.webAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-obsidian-950 hover:bg-obsidian-850 text-white text-xs font-semibold transition-colors"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{copy.tryFreeCta}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-80" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
