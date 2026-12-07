import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const ssrEntryPath = path.join(rootDir, 'dist-ssr', 'entry-server.js');

const templateHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
const { renderPage } = await import(pathToFileURL(ssrEntryPath).href);

function escapeAttr(str) {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function injectPage(template, lang) {
  const { appHtml, meta, faqJsonLd } = renderPage(lang);
  const siteOrigin = (process.env.SITE_ORIGIN || 'https://baogianhanh.pages.dev').replace(/\/$/, '');
  const canonicalUrl = lang === 'en' ? `${siteOrigin}/en/` : `${siteOrigin}/`;
  const ogLocale = lang === 'en' ? 'en_US' : 'vi_VN';
  const ogAltLocale = lang === 'en' ? 'vi_VN' : 'en_US';

  let html = template
    .replace('<html lang="vi"', `<html lang="${lang}"`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeAttr(meta.title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      `<meta name="description" content="${escapeAttr(meta.description)}" />`
    )
    .replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/,
      `<link rel="canonical" href="${canonicalUrl}" />`
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:url" content="${canonicalUrl}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:title" content="${escapeAttr(meta.title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:description" content="${escapeAttr(meta.description)}" />`
    )
    .replace(
      /<meta\s+property="og:locale"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:locale" content="${ogLocale}" />`
    )
    .replace(
      /<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:locale:alternate" content="${ogAltLocale}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/>/,
      `<meta name="twitter:title" content="${escapeAttr(meta.title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/>/,
      `<meta name="twitter:description" content="${escapeAttr(meta.description)}" />`
    )
    .replace('<!--app-html-->', appHtml);

  const safeJsonLd = JSON.stringify(faqJsonLd).replace(/</g, '\\u003c');
  const faqScript = `\n    <script type="application/ld+json" id="smartcut-faq-jsonld">${safeJsonLd}</script>\n  </head>`;
  html = html.replace('</head>', faqScript);
  return html;
}

// 1. Pre-render Vietnamese root page (/index.html)
const viHtml = injectPage(templateHtml, 'vi');
fs.writeFileSync(path.join(distDir, 'index.html'), viHtml, 'utf8');

// 2. Pre-render English route (/en/index.html)
const enDir = path.join(distDir, 'en');
fs.mkdirSync(enDir, { recursive: true });
const enHtml = injectPage(templateHtml, 'en');
fs.writeFileSync(path.join(enDir, 'index.html'), enHtml, 'utf8');

console.log('[prerender] Generated SEO pre-rendered dist/index.html (vi) & dist/en/index.html (en)');
