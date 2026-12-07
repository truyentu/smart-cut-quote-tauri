import React from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';
import type { Lang } from './data/siteConfig';
import { TRANSLATIONS } from './data/translations';

export function renderPage(lang: Lang) {
  const appHtml = renderToString(
    <React.StrictMode>
      <App initialLang={lang} />
    </React.StrictMode>
  );

  const t = TRANSLATIONS[lang];
  const faqEntities = t.faq.items.map((item) => ({
    '@type': 'Question',
    name: item.q,
    acceptedAnswer: {
      '@type': 'Answer',
      text: item.a,
    },
  }));

  return {
    appHtml,
    meta: t.meta,
    faqJsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqEntities,
    },
  };
}
