const URL_REGEX =
  /(?:https?:\/\/|www\.|(?:meesho\.com|myntra\.com|ajio\.com|oyela\.in|amzn\.in|amzn\.to|fkrt\.it|myntr\.it|ltl\.sh|nykaa\.com|flipkart\.com|amazon\.in)\/)[^\s<>"{}|\\^`\[\]]+/gi;

const KNOWN_STORES: Record<string, string> = {
  'amazon.in': 'Amazon',
  'amazon.com': 'Amazon',
  'amzn.in': 'Amazon',
  'amzn.to': 'Amazon',
  'a.co': 'Amazon',
  'flipkart.com': 'Flipkart',
  'dl.flipkart.com': 'Flipkart',
  'fkrt.it': 'Flipkart',
  'myntra.com': 'Myntra',
  'myntr.it': 'Myntra',
  'ajio.com': 'Ajio',
  'meesho.com': 'Meesho',
  'ltl.sh': 'Meesho',
  'oyela.in': 'Oyela',
  'nykaa.com': 'Nykaa',
  'nykaafashion.com': 'Nykaa Fashion',
  'zara.com': 'Zara',
  'hm.com': 'H&M',
  'www2.hm.com': 'H&M',
  'savana.com': 'Savana',
  'urbanic.com': 'Urbanic',
  'westside.com': 'Westside',
  'tatacliq.com': 'Tata CLiQ',
  'reliancedigital.in': 'Reliance Digital',
  'croma.com': 'Croma',
  'purplle.com': 'Purplle',
  'tirabeauty.com': 'Tira',
  'giva.co': 'GIVA',
  'fabindia.com': 'Fabindia',
  'biba.in': 'Biba',
  'libas.in': 'Libas',
  'zouk.co.in': 'Zouk',
  'miraggiolife.com': 'Miraggio',
  'ikea.com': 'IKEA',
  'nestasia.in': 'Nestasia',
  'chumbak.com': 'Chumbak',
  'fnp.com': 'Ferns N Petals',
  'igp.com': 'IGP',
  'lenskart.com': 'Lenskart',
  'snitch.co.in': 'Snitch',
  'zudio.com': 'Zudio',
  'shopify.com': 'Shopify Store',
  'instagram.com': 'Instagram',
  'youtube.com': 'YouTube',
  'youtu.be': 'YouTube'
};

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(URL_REGEX) || [];
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of matches) {
    let trimmed = raw.replace(/[),.;!?'"\]}>]+$/g, '').trim();
    if (!trimmed) continue;
    if (!/^https?:\/\//i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const href = parsed.toString();
        if (!seen.has(href)) {
          seen.add(href);
          cleaned.push(href);
        }
      }
    } catch {
      // Skip malformed URLs
    }
  }

  return cleaned;
}

export function extractDomain(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.replace(/^www\./, '').replace(/^m\./, '');
  } catch {
    return '';
  }
}

export function inferStoreName(url: string): string {
  const domain = extractDomain(url);
  if (!domain) return 'Unknown Store';

  if (KNOWN_STORES[domain]) {
    return KNOWN_STORES[domain];
  }

  for (const [knownDomain, store] of Object.entries(KNOWN_STORES)) {
    if (domain.endsWith(`.${knownDomain}`)) {
      return store;
    }
  }

  const parts = domain.split('.').filter(Boolean);
  const base = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  if (!base) return domain;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function resolveImageUrl(candidate: string, baseUrl: string): string {
  const trimmed = (candidate || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) return '';
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return '';
  }
}

export function parseShoppingUrlSlug(rawUrl: string): {
  title: string;
  brand: string;
  categoryHint: string;
} {
  try {
    const u = new URL(rawUrl);
    const domain = extractDomain(rawUrl);
    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);

    // Myntra format: /<category>/<brand>/<product-slug>/<numeric-id>/buy
    if (domain.includes('myntra.com') && segments.length >= 4) {
      const catHint = formatSlugWords(segments[0]);
      const brand = formatSlugWords(segments[1]);
      const productSlug = formatSlugWords(segments[2]);
      return {
        title: productSlug,
        brand,
        categoryHint: catHint
      };
    }

    // Meesho format: /s/p/<id> (no descriptive slug) vs /<product-slug>/p/<id>
    if (domain.includes('meesho.com')) {
      const pIndex = segments.findIndex((s) => s.toLowerCase() === 'p');
      if (pIndex >= 1) {
        const prev = segments[pIndex - 1];
        if (prev.toLowerCase() === 's') {
          return { title: '', brand: '', categoryHint: '' };
        }
        return {
          title: isDescriptiveSlug(prev) ? formatSlugWords(prev) : '',
          brand: '',
          categoryHint: ''
        };
      }
    }

    // Ajio format: /<brand-and-product-slug>/p/<id>
    if (domain.includes('ajio.com')) {
      const pIndex = segments.findIndex((s) => s.toLowerCase() === 'p');
      if (pIndex >= 1) {
        const slug = segments[pIndex - 1];
        return {
          title: isDescriptiveSlug(slug) ? formatSlugWords(slug) : '',
          brand: '',
          categoryHint: ''
        };
      }
    }

    // Generic e-commerce URL fallback
    const ignored = new Set([
      'dp',
      'gp',
      'p',
      's',
      'buy',
      'product',
      'products',
      'itm',
      'item',
      'share',
      'catalogue',
      'collection',
      'collections'
    ]);
    const descriptive = segments
      .filter(
        (s) =>
          !ignored.has(s.toLowerCase()) &&
          isDescriptiveSlug(s)
      )
      .sort((a, b) => b.length - a.length)[0];

    return {
      title: descriptive ? formatSlugWords(descriptive) : '',
      brand: '',
      categoryHint: ''
    };
  } catch {
    return { title: '', brand: '', categoryHint: '' };
  }
}

function isDescriptiveSlug(segment: string): boolean {
  const clean = segment.replace(/\.html?$/i, '').trim();
  if (!clean || clean.length < 4) return false;
  if (/^\d+$/.test(clean)) return false;
  // Ignore short random alphanumeric product IDs like 6g5x1s, B09G9BL5CP, 465123456_pink
  if (!clean.includes('-') && !clean.includes('_')) {
    // Single token without separators must be pure alphabetic words >= 4 chars
    return /^[a-zA-Z]{4,}$/.test(clean);
  }
  return /[a-zA-Z]{3,}/.test(clean) && !/^[A-Z0-9]{8,}$/.test(clean);
}

function formatSlugWords(segment: string): string {
  return segment
    .replace(/\.html?$/i, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function buildLinkDedupKey(
  chatJid: string,
  url: string,
  messageText = ''
): string {
  const cleanUrl = url.trim();
  if (cleanUrl.includes('onelink_id=')) {
    const cleanText = messageText.replace(/\s+/g, ' ').trim();
    return `${chatJid}::${cleanUrl}::${cleanText}`;
  }
  return `${chatJid}::${cleanUrl}`;
}
