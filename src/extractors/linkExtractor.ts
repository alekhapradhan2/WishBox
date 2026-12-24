import * as cheerio from 'cheerio';
import dns from 'node:dns';
import type { ExtractedProduct, WhatsAppLinkPreview } from '../types.js';

dns.setDefaultResultOrder('ipv4first');
import {
  extractDomain,
  inferStoreName,
  parseShoppingUrlSlug,
  resolveImageUrl
} from '../utils/url.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BOT_BLOCK_TITLES = [
  'robot check',
  'access denied',
  'just a moment',
  'attention required',
  'pardon our interruption',
  'captcha',
  '403 forbidden',
  'are you a human',
  'site maintenance',
  'please contact your administrator'
];

// Sites known to block cloud/Microlink IPs with 403 or Site Maintenance
const SKIP_MICROLINK_DOMAINS = ['meesho.com', 'ajio.com', 'myntra.com'];

export interface ExtractProductOptions {
  enableMicrolinkFallback?: boolean;
  scraperApiKey?: string;
  whatsappPreview?: WhatsAppLinkPreview;
  whatsappMessageText?: string;
}

export async function extractProductFromUrl(
  rawUrl: string,
  options: ExtractProductOptions = {}
): Promise<ExtractedProduct> {
  const enableMicrolink = options.enableMicrolinkFallback !== false;
  const scraperApiKey = (options.scraperApiKey || '').trim();
  const preview = options.whatsappPreview;

  let resolvedUrl = preview?.canonicalUrl || rawUrl;
  let html = '';

  try {
    const response = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Upgrade-Insecure-Requests': '1'
      },
      signal: AbortSignal.timeout(7000)
    });

    if (response.url) {
      resolvedUrl = response.url;
    }

    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('text/html')) {
      html = await response.text();
    }
  } catch {
    // Network / timeout handled by fallback strategies below
  }

  const unwrappedDeepLink = unwrapEmbeddedProductUrl(resolvedUrl);
  if (unwrappedDeepLink.url) {
    resolvedUrl = unwrappedDeepLink.url;
  }
  const domain = extractDomain(resolvedUrl);
  const storeName = inferStoreName(resolvedUrl);
  const slugInfo = parseShoppingUrlSlug(resolvedUrl);

  let title = '';
  let description = '';
  let brand = '';
  let price = '';
  let imageUrl = unwrappedDeepLink.directImageUrl || '';
  let rawCategoryHint = slugInfo.categoryHint || '';
  let scrapeSource: ExtractedProduct['scrapeSource'] = imageUrl ? 'url-slug' : 'fallback';

  if (html) {
    const parsed = parseHtmlMetadata(html, resolvedUrl);
    if (!looksLikeBotBlock(parsed.title)) {
      title = parsed.title;
      description = parsed.description;
      brand = parsed.brand;
      price = parsed.price;
      if (parsed.imageUrl) {
        imageUrl = parsed.imageUrl;
      }
      if (parsed.rawCategoryHint) {
        rawCategoryHint = parsed.rawCategoryHint;
      }
      if (title || imageUrl) {
        scrapeSource = 'html';
      }
    }
  }

  // Optional ScraperAPI fallback when cloud IPs (like AWS Lightsail) are blocked
  const isGenericAjioWrapper =
    domain.includes('ajio.com') && !resolvedUrl.includes('/p/');
  if (
    scraperApiKey &&
    (!title || !imageUrl) &&
    !resolvedUrl.includes('onelink_id=') &&
    !isGenericAjioWrapper
  ) {
    const proxyHtml = await fetchViaScraperApi(resolvedUrl, scraperApiKey);
    if (proxyHtml) {
      const parsed = parseHtmlMetadata(proxyHtml, resolvedUrl);
      if (!looksLikeBotBlock(parsed.title)) {
        if (!title && parsed.title) title = parsed.title;
        if (!description && parsed.description) description = parsed.description;
        if (!brand && parsed.brand) brand = parsed.brand;
        if (!price && parsed.price) price = parsed.price;
        if (!imageUrl && parsed.imageUrl) imageUrl = parsed.imageUrl;
        if (!rawCategoryHint && parsed.rawCategoryHint) {
          rawCategoryHint = parsed.rawCategoryHint;
        }
        if (title || imageUrl) {
          scrapeSource = 'html';
        }
      }
    }
  }

  // Try Microlink only if direct HTML lacked title/image AND domain isn't strict Akamai 403
  const shouldTryMicrolink =
    enableMicrolink &&
    (!title || !imageUrl) &&
    !SKIP_MICROLINK_DOMAINS.some((d) => domain.includes(d));

  if (shouldTryMicrolink) {
    const micro = await fetchMicrolinkMetadata(resolvedUrl);
    if (micro) {
      if (!title && micro.title && !looksLikeBotBlock(micro.title)) {
        title = micro.title;
      }
      if (!description && micro.description) {
        description = micro.description;
      }
      if (!imageUrl && micro.imageUrl) {
        imageUrl = micro.imageUrl;
      }
      if (scrapeSource === 'fallback' && (title || imageUrl)) {
        scrapeSource = 'microlink';
      }
    }
  }

  // Apply WhatsApp's own link preview metadata (crucial for Meesho & Ajio!)
  if (preview) {
    const previewTitle = cleanWhatsAppPreviewTitle(preview.title || '', storeName);
    const previewDesc = cleanText(preview.description || '');
    if (!title && previewTitle && !looksLikeBotBlock(previewTitle)) {
      title = previewTitle;
      if (scrapeSource === 'fallback') scrapeSource = 'whatsapp-preview';
    }
    if (!description && previewDesc) {
      description = previewDesc;
    }
    if (!price) {
      price = extractPriceFromText(`${previewTitle} ${previewDesc}`);
    }
  }

  // URL slug fallback (Myntra/Ajio/Meesho descriptive URLs)
  if (!title && slugInfo.title) {
    title = slugInfo.title;
    if (scrapeSource === 'fallback') scrapeSource = 'url-slug';
  }
  if (!brand && slugInfo.brand) {
    brand = slugInfo.brand;
  }

  // Price & Brand fallback from message caption (e.g. "Check out Shein on AJIO! @ ₹271")
  if (!price && options.whatsappMessageText) {
    price = extractPriceFromText(options.whatsappMessageText);
  }
  if (!brand && options.whatsappMessageText) {
    const ajioMatch = options.whatsappMessageText.match(
      /check out\s+(.+?)\s+on\s+ajio!?/i
    );
    if (ajioMatch && ajioMatch[1]) {
      brand = ajioMatch[1].trim();
    }
  }

  if (!title) {
    const cleanNote = stripUrlAndShareBoilerplate(
      options.whatsappMessageText || '',
      rawUrl
    );
    title = cleanNote || `${storeName} Product`;
  }

  return {
    originalUrl: rawUrl,
    resolvedUrl,
    domain,
    storeName,
    title: cleanText(title),
    description: cleanText(description),
    brand: cleanBrandName(brand, storeName),
    price: cleanText(price),
    imageUrl: normalizeSheetsImageUrl(imageUrl),
    rawCategoryHint: cleanText(rawCategoryHint),
    scrapeSource
  };
}

function normalizeSheetsImageUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  // Google Sheets =IMAGE() supports JPG/PNG/GIF/WEBP cleanly, not AVIF; Meesho CDN serves JPEG at .jpg
  if (/^https:\/\/images\.meesho\.com\/.+\.avif(\?.*)?$/i.test(trimmed)) {
    return trimmed.replace(/\.avif(\?.*)?$/i, '.jpg$1');
  }
  return trimmed;
}

function parseHtmlMetadata(
  html: string,
  baseUrl: string
): {
  title: string;
  description: string;
  brand: string;
  price: string;
  imageUrl: string;
  rawCategoryHint: string;
} {
  const $ = cheerio.load(html);

  const jsonLd = extractJsonLdProduct($, baseUrl);
  const ogTitle =
    $('meta[property="og:title"]').attr('content') ||
    $('meta[name="twitter:title"]').attr('content') ||
    '';
  const ogDesc =
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    '';
  const ogImage =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[property="og:image:secure_url"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';

  const amazonTitle = $('#productTitle').text().trim();
  const amazonImage =
    $('#landingImage').attr('data-old-hires') ||
    $('#landingImage').attr('src') ||
    '';
  const amazonPrice =
    $('.a-price .a-offscreen').first().text().trim() ||
    $('#priceblock_ourprice').text().trim() ||
    '';
  const amazonBrandRaw = $('#bylineInfo').text().trim();
  const amazonBrand = amazonBrandRaw
    .replace(/^visit the\s+/i, '')
    .replace(/\s+store$/i, '')
    .replace(/^brand:\s*/i, '')
    .trim();

  const flipkartTitle = $('span.VU-ZEz').first().text().trim();
  const flipkartPrice = $('div.Nx9bqj').first().text().trim();

  const metaPriceAmount =
    $('meta[property="product:price:amount"]').attr('content') ||
    $('meta[property="og:price:amount"]').attr('content') ||
    '';
  const metaPriceCurrency =
    $('meta[property="product:price:currency"]').attr('content') ||
    $('meta[property="og:price:currency"]').attr('content') ||
    '';
  const metaPrice = metaPriceAmount
    ? formatCurrencyAmount(metaPriceCurrency, metaPriceAmount)
    : '';

  const metaBrand =
    $('meta[property="product:brand"]').attr('content') ||
    $('meta[property="og:brand"]').attr('content') ||
    $('meta[name="brand"]').attr('content') ||
    '';
  const metaCategory =
    $('meta[property="product:category"]').attr('content') || '';

  const pageTitle = $('title').first().text().trim();
  const h1Text = $('h1').first().text().trim();

  const title =
    jsonLd.name ||
    amazonTitle ||
    flipkartTitle ||
    ogTitle ||
    h1Text ||
    pageTitle;

  const rawImage =
    jsonLd.image || amazonImage || resolveImageUrl(ogImage, baseUrl);

  const price =
    jsonLd.price ||
    amazonPrice ||
    flipkartPrice ||
    metaPrice ||
    extractPriceFromText(`${ogTitle} ${ogDesc}`);
  const brand = jsonLd.brand || metaBrand || amazonBrand;

  return {
    title,
    description: ogDesc || jsonLd.description,
    brand,
    price,
    imageUrl: rawImage ? resolveImageUrl(rawImage, baseUrl) : '',
    rawCategoryHint: jsonLd.category || metaCategory
  };
}

function extractJsonLdProduct(
  $: cheerio.CheerioAPI,
  baseUrl: string
): {
  name: string;
  description: string;
  image: string;
  brand: string;
  price: string;
  category: string;
} {
  const empty = {
    name: '',
    description: '',
    image: '',
    brand: '',
    price: '',
    category: ''
  };

  const scripts = $('script[type="application/ld+json"]').toArray();
  for (const el of scripts) {
    const raw = $(el).html();
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw) as unknown;
      const productNode = findProductNode(parsed);
      if (!productNode) continue;

      const name = asString(productNode.name);
      const description = asString(productNode.description);
      const category = asString(productNode.category);
      const image = extractImageFromJsonLd(productNode.image, baseUrl);
      const brand = extractBrandFromJsonLd(productNode.brand);
      const price = extractPriceFromOffers(productNode.offers);

      if (name || image || price) {
        return { name, description, image, brand, price, category };
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  return empty;
}

function findProductNode(node: unknown): Record<string, unknown> | null {
  if (!node) return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProductNode(item);
      if (found) return found;
    }
    return null;
  }

  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const rawType = obj['@type'];
    const types = Array.isArray(rawType) ? rawType : [rawType];
    if (
      types.some(
        (t) => typeof t === 'string' && t.toLowerCase().includes('product')
      )
    ) {
      return obj;
    }
    if (obj['@graph']) {
      return findProductNode(obj['@graph']);
    }
  }

  return null;
}

function extractImageFromJsonLd(imageField: unknown, baseUrl: string): string {
  if (typeof imageField === 'string') {
    return resolveImageUrl(imageField, baseUrl);
  }
  if (Array.isArray(imageField) && imageField.length > 0) {
    return extractImageFromJsonLd(imageField[0], baseUrl);
  }
  if (imageField && typeof imageField === 'object') {
    const obj = imageField as Record<string, unknown>;
    const url = asString(obj.url) || asString(obj.contentUrl);
    return url ? resolveImageUrl(url, baseUrl) : '';
  }
  return '';
}

function extractBrandFromJsonLd(brandField: unknown): string {
  if (typeof brandField === 'string') return brandField;
  if (brandField && typeof brandField === 'object') {
    return asString((brandField as Record<string, unknown>).name);
  }
  return '';
}

function extractPriceFromOffers(offersField: unknown): string {
  const offer = Array.isArray(offersField) ? offersField[0] : offersField;
  if (!offer || typeof offer !== 'object') return '';

  const obj = offer as Record<string, unknown>;
  const rawPrice =
    asString(obj.price) || asString(obj.lowPrice) || asString(obj.highPrice);
  const currency = asString(obj.priceCurrency);
  if (!rawPrice) return '';
  return formatCurrencyAmount(currency, rawPrice);
}

async function fetchViaScraperApi(
  targetUrl: string,
  apiKey: string
): Promise<string> {
  try {
    const endpoint = `https://api.scraperapi.com/?api_key=${encodeURIComponent(
      apiKey
    )}&url=${encodeURIComponent(targetUrl)}&country_code=in`;
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) return '';
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/html')) return '';
    return await res.text();
  } catch {
    return '';
  }
}

function unwrapEmbeddedProductUrl(rawUrl: string): {
  url: string;
  directImageUrl: string;
} {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();

    if (host.includes('google.') && parsed.pathname.includes('/imgres')) {
      const img = parsed.searchParams.get('imgurl') || '';
      const refUrl = parsed.searchParams.get('imgrefurl') || '';
      return {
        url: refUrl.startsWith('http') ? refUrl : '',
        directImageUrl: img.startsWith('http') ? img : ''
      };
    }

    const deepLink = parsed.searchParams.get('deep_link_value') || '';
    if (deepLink.startsWith('http')) {
      return { url: deepLink, directImageUrl: '' };
    }
  } catch {
    // Ignore malformed URL
  }
  return { url: '', directImageUrl: '' };
}

async function fetchMicrolinkMetadata(
  url: string
): Promise<{ title: string; description: string; imageUrl: string } | null> {
  try {
    const endpoint = `https://api.microlink.io/?url=${encodeURIComponent(url)}`;
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      status?: string;
      data?: {
        title?: string;
        description?: string;
        image?: { url?: string };
      };
    };

    if (json.status !== 'success' || !json.data) return null;
    return {
      title: json.data.title || '',
      description: json.data.description || '',
      imageUrl: json.data.image?.url || ''
    };
  } catch {
    return null;
  }
}

function cleanWhatsAppPreviewTitle(title: string, storeName: string): string {
  const trimmed = cleanText(title);
  if (!trimmed) return '';
  if (trimmed.toLowerCase() === storeName.toLowerCase()) return '';
  if (/^shop now on meesho!?$/i.test(trimmed)) return '';
  return trimmed;
}

function stripUrlAndShareBoilerplate(text: string, url: string): string {
  return cleanText(
    text
      .replace(url, '')
      .replace(/shop now on meesho!?/gi, '')
      .replace(/check out this product on meesho!?/gi, '')
      .replace(/hey,?\s*check out this product.*?:/gi, '')
  ).slice(0, 140);
}

function extractPriceFromText(text: string): string {
  const match = (text || '').match(
    /(?:₹|Rs\.?|INR|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?/i
  );
  return match ? match[0].replace(/\s+/g, '') : '';
}

function cleanBrandName(brand: string, storeName: string): string {
  const cleaned = cleanText(brand);
  if (!cleaned) return '';
  if (cleaned.toLowerCase() === storeName.toLowerCase()) return '';
  return cleaned;
}

function looksLikeBotBlock(title: string): boolean {
  const lower = (title || '').toLowerCase().trim();
  if (!lower) return false;
  return BOT_BLOCK_TITLES.some((marker) => lower.includes(marker));
}

function formatCurrencyAmount(currency: string, amount: string): string {
  const c = currency.toUpperCase().trim();
  const a = amount.trim();
  if (!a) return '';
  if (/[₹$€£]/.test(a)) return a;
  if (c === 'INR') return `₹${a}`;
  if (c === 'USD') return `$${a}`;
  if (c === 'EUR') return `€${a}`;
  if (c === 'GBP') return `£${a}`;
  return c ? `${c} ${a}` : a;
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}
