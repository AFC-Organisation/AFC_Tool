const HTML_TAG_RE =
  /<\/?(?:p|br|div|h[1-6]|ul|ol|li|strong|b|em|i|u|s|a|blockquote|hr)\b[^>]*>/i;

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
]);

const STRIP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'noscript',
  'svg',
]);

const ALIGN_TAGS = new Set(['p', 'h2', 'h3']);
const ALLOWED_ALIGNS = new Set(['left', 'center', 'right', 'justify']);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function looksLikeHtml(value: string): boolean {
  return HTML_TAG_RE.test(value);
}

/**
 * Converteert opgeslagen platte tekst (met alinea's / regeleindes) naar HTML
 * zodat bestaande teksten hun opmaak behouden in de WYSIWYG-editor en op publieke pagina's.
 */
export function toEditorHtml(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  if (looksLikeHtml(raw)) return raw;
  return raw
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Controleert of een (HTML-)string visueel leeg is (bv. enkel `<p></p>` of spaties). */
export function isEmptyRichHtml(value: string | null | undefined): boolean {
  if (!value) return true;
  const plain = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return plain.length === 0;
}

function sanitizeNode(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent ?? '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (STRIP_CONTENT_TAGS.has(tag)) return null;

  // Niet-toegestane tags: kinderen wel behouden (bv. <span> of <div>)
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = outDoc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const clean = sanitizeNode(child, outDoc);
      if (clean) frag.appendChild(clean);
    }
    return frag;
  }

  const cleanEl = outDoc.createElement(tag);

  if (tag === 'a') {
    const href = (el.getAttribute('href') ?? '').trim();
    if (/^(https?:|mailto:)/i.test(href)) {
      cleanEl.setAttribute('href', href);
      if (/^https?:/i.test(href)) {
        cleanEl.setAttribute('target', '_blank');
        cleanEl.setAttribute('rel', 'noopener noreferrer');
      }
    }
  }

  if (ALIGN_TAGS.has(tag)) {
    const align = el.style.textAlign?.toLowerCase();
    if (align && ALLOWED_ALIGNS.has(align)) {
      cleanEl.style.textAlign = align;
    }
  }

  for (const child of Array.from(el.childNodes)) {
    const clean = sanitizeNode(child, outDoc);
    if (clean) cleanEl.appendChild(clean);
  }

  return cleanEl;
}

/** Schoont TipTap-HTML op voor veilige publieke weergave. */
export function sanitizeRichHtml(value: string | null | undefined): string {
  const html = toEditorHtml(value);
  if (!html) return '';
  if (typeof DOMParser === 'undefined') return '';

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const outDoc = document.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');

  for (const child of Array.from(parsed.body.childNodes)) {
    const clean = sanitizeNode(child, outDoc);
    if (clean) container.appendChild(clean);
  }

  return container.innerHTML;
}
