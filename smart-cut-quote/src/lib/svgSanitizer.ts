import DOMPurify, { type UponSanitizeAttributeHook } from 'dompurify';

const INTERNAL_SVG_FRAGMENT_RE = /^#[A-Za-z0-9_.:-]+$/;
const EXTERNAL_CSS_URL_RE = /url\s*\(\s*['"]?\s*(?!#[A-Za-z0-9_.:-]+\s*['"]?\s*\))|@import/i;

/**
 * Sanitize Nesting SVG output (both single-sheet jagua-rs `<use href="#item_...">`
 * and multi-sheet `<polygon>` layouts) while neutralizing script/event/external-URL XSS vectors.
 */
export function sanitizeNestingSvg(rawSvg: string): string {
  const attrHook: UponSanitizeAttributeHook = (currentNode, hookEvent) => {
    const attr = hookEvent.attrName.toLowerCase();
    if (attr === 'href' || attr === 'xlink:href') {
      const tag = currentNode.tagName?.toLowerCase();
      const isSafeInternalUse =
        tag === 'use' && INTERNAL_SVG_FRAGMENT_RE.test(hookEvent.attrValue);
      if (!isSafeInternalUse) {
        hookEvent.keepAttr = false;
      }
      return;
    }
    if (attr === 'style' && EXTERNAL_CSS_URL_RE.test(hookEvent.attrValue)) {
      hookEvent.keepAttr = false;
    }
  };

  DOMPurify.addHook('uponSanitizeAttribute', attrHook);
  try {
    return DOMPurify.sanitize(rawSvg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['use'],
      ADD_ATTR: ['href', 'xlink:href'],
      FORBID_TAGS: [
        'script',
        'style',
        'foreignObject',
        'iframe',
        'object',
        'embed',
        'a',
        'image',
        'feImage',
        'animate',
        'animateMotion',
        'animateTransform',
        'mpath',
        'discard',
        'set',
      ],
      FORBID_ATTR: [
        'onload',
        'onerror',
        'onclick',
        'onmouseover',
        'onfocus',
        'onmouseenter',
      ],
    });
  } finally {
    DOMPurify.removeHook('uponSanitizeAttribute', attrHook);
  }
}
