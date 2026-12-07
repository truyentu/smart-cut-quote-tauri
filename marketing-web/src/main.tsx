import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App';
import type { Lang } from './data/siteConfig';
import './styles.css';

function detectInitialLang(): Lang {
  if (typeof window !== 'undefined') {
    if (window.location.pathname.startsWith('/en')) return 'en';
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q === 'en') return 'en';
  }
  if (typeof document !== 'undefined' && document.documentElement.lang === 'en') {
    return 'en';
  }
  return 'vi';
}

const container = document.getElementById('root');
if (container) {
  const initialLang = detectInitialLang();
  const element = (
    <React.StrictMode>
      <App initialLang={initialLang} />
    </React.StrictMode>
  );

  const prerenderedLang =
    document.documentElement.lang === 'en' ? 'en' : 'vi';
  const hasPrerenderedMarkup =
    container.children.length > 0 && !container.innerHTML.includes('<!--app-html-->');

  if (hasPrerenderedMarkup && prerenderedLang === initialLang) {
    hydrateRoot(container, element);
  } else {
    if (hasPrerenderedMarkup) {
      container.innerHTML = '';
    }
    createRoot(container).render(element);
  }
}
