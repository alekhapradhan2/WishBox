import { SHOPPING_CATEGORIES } from '../config/categories.js';
import type { ClassificationResult, ExtractedProduct } from '../types.js';

export interface ClassifyOptions {
  geminiApiKey?: string;
  geminiModel?: string;
  whatsappMessageText?: string;
  chatName?: string;
  waitOnRateLimit?: boolean;
}

export interface BatchClassifyInput {
  product: ExtractedProduct;
  whatsappMessageText?: string;
  chatName?: string;
}

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash'
];

// Tracks per-model cooldown expiry timestamps when a model hits HTTP 429
const modelCooldownUntil = new Map<string, number>();

const KNOWN_FASHION_BRANDS = [
  'Libas',
  'Biba',
  'W for Woman',
  'Aurelia',
  'Fabindia',
  'Global Desi',
  'Indya',
  'Kalini',
  'Indo Era',
  'Anouk',
  'Sangria',
  'Here&Now',
  'Sassafras',
  'Tokyo Talkies',
  'Athena',
  'Kassually',
  'Berrylush',
  'Rareism',
  'Only',
  'Vero Moda',
  'Zara',
  'H&M',
  'Mango',
  'Savana',
  'Urbanic',
  'Snitch',
  'Westside',
  'Avaasa',
  'Dnx',
  'Fashor',
  'Janasya',
  'Varanga',
  'Manyavar',
  'Mohey',
  'GIVA',
  'Kushals',
  'Nykaa',
  'Kay Beauty',
  'Maybelline',
  'Lakme',
  'Dot & Key',
  'Minimalist',
  'Plum',
  'Miraggio',
  'Zouk',
  'Lavie',
  'Metro',
  'Mochi',
  'Inc.5',
  'Bata',
  'Nike',
  'Adidas',
  'Puma',
  'Aldo',
  'Charles & Keith'
];

export async function classifyProduct(
  product: ExtractedProduct,
  options: ClassifyOptions = {}
): Promise<ClassificationResult> {
  const results = await classifyProductsBatch(
    [
      {
        product,
        whatsappMessageText: options.whatsappMessageText,
        chatName: options.chatName
      }
    ],
    options
  );
  return results[0];
}

export async function classifyProductsBatch(
  inputs: BatchClassifyInput[],
  options: ClassifyOptions = {}
): Promise<ClassificationResult[]> {
  if (inputs.length === 0) return [];

  const ruleFallbacks = inputs.map((item) =>
    classifyWithRules(item.product, item.whatsappMessageText || '')
  );

  if (!options.geminiApiKey) {
    return ruleFallbacks;
  }

  try {
    const aiMap = await callGeminiBatch(
      inputs,
      options.geminiApiKey,
      options.geminiModel || 'gemini-3.5-flash-lite',
      Boolean(options.waitOnRateLimit)
    );

    return inputs.map((item, idx) => {
      const ai = aiMap.get(idx);
      if (!ai) return ruleFallbacks[idx];

      const matchedCategory = findAllowedCategory(ai.category || '');
      const store = (ai.store || '').trim() || item.product.storeName;
      const cleanName = cleanProductTitle(
        ai.productName || item.product.title,
        store
      );
      const rawBrand = (ai.brand || '').trim() || item.product.brand;
      const brand =
        rawBrand.toLowerCase() === store.toLowerCase() ? '' : rawBrand;

      return {
        productName: cleanName || item.product.title || 'Untitled Product',
        productType:
          (ai.productType || '').trim() ||
          inferGenericTypeFromCategory(matchedCategory),
        brand,
        store,
        price: (ai.price || '').trim() || item.product.price,
        category: matchedCategory,
        imageUrl: item.product.imageUrl,
        detectionMethod: 'gemini-ai'
      };
    });
  } catch (err) {
    console.warn(
      `[Classifier] Gemini unavailable (${
        err instanceof Error ? err.message : String(err)
      }); using keyword rules.`
    );
    return ruleFallbacks;
  }
}

export function classifyWithRules(
  product: ExtractedProduct,
  whatsappMessageText = ''
): ClassificationResult {
  const haystack = [
    product.title,
    product.description,
    product.rawCategoryHint,
    product.resolvedUrl,
    whatsappMessageText
  ]
    .join(' ')
    .toLowerCase();

  const domain = product.domain.toLowerCase();

  let bestCategory = 'Other Shopping';
  let bestScore = 0;
  let bestMatchedKeyword = '';

  for (const cat of SHOPPING_CATEGORIES) {
    if (cat.name === 'Other Shopping') continue;

    let score = 0;
    let topKw = '';
    let topKwWeight = 0;

    for (const kw of cat.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (regex.test(haystack)) {
        const weight = kw.includes(' ') ? 3 : 2;
        score += weight;
        if (weight > topKwWeight) {
          topKwWeight = weight;
          topKw = kw;
        }
      }
    }

    if (cat.storeHints) {
      for (const hint of cat.storeHints) {
        if (domain.includes(hint)) {
          score += 2;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat.name;
      bestMatchedKeyword = topKw;
    }
  }

  const cleanedTitle = cleanProductTitle(product.title, product.storeName);
  const brand =
    product.brand ||
    detectBrandInText(`${cleanedTitle} ${whatsappMessageText}`, product.storeName);

  const productType = bestMatchedKeyword
    ? toTitleCase(bestMatchedKeyword)
    : inferGenericTypeFromCategory(bestCategory);

  return {
    productName: cleanedTitle || product.title || 'Untitled Product',
    productType,
    brand,
    store: product.storeName,
    price: product.price,
    category: bestCategory,
    imageUrl: product.imageUrl,
    detectionMethod: 'keyword-rules'
  };
}

interface RawGeminiItem {
  index?: number;
  category?: string;
  productType?: string;
  brand?: string;
  store?: string;
  productName?: string;
  price?: string;
}

async function callGeminiBatch(
  inputs: BatchClassifyInput[],
  apiKey: string,
  primaryModel: string,
  waitOnRateLimit: boolean
): Promise<Map<number, RawGeminiItem>> {
  const categoryList = SHOPPING_CATEGORIES.map(
    (c) => `- "${c.name}": ${c.description}`
  ).join('\n');

  const itemsText = inputs
    .map((item, idx) => {
      const p = item.product;
      return [
        `Item #${idx}:`,
        `  Store Hint: ${p.storeName}`,
        `  WhatsApp Group: ${item.chatName || ''}`,
        `  URL: ${p.resolvedUrl}`,
        `  Title: ${p.title}`,
        `  Brand Hint: ${p.brand}`,
        `  Price Hint: ${p.price}`,
        `  Category Hint: ${p.rawCategoryHint}`,
        `  Description: ${p.description.slice(0, 220)}`,
        `  Message Note: ${(item.whatsappMessageText || '').slice(0, 220)}`
      ].join('\n');
    })
    .join('\n\n');

  const prompt = [
    'You categorize shopping links shared in WhatsApp into exact Google Sheet tabs.',
    'Segregate Indian & Western outfit types strictly so Kurtas/Suits, Lehengas, Sarees, Dresses/Gowns, Tops/Shirts, and Jeans/Skirts go to their own tabs.',
    '',
    'Allowed categories (pick EXACT string):',
    categoryList,
    '',
    'For EACH item below, return an object with:',
    '- index (number matching Item #)',
    '- category (exact string from Allowed categories)',
    '- productType (concise garment/product type e.g. "Anarkali Kurta Set", "Bridal Lehenga", "Silk Saree", "Midi Dress", "Crop Top", "Block Heels", "Jhumka Earrings")',
    '- brand (actual clothing/product brand e.g. "Libas", "Biba", "Indya", "Zara", "Sassafras", "GIVA", "Nykaa"; "" if unknown — never put marketplace store names like Myntra/Meesho/Ajio unless own-brand)',
    '- store (platform/store e.g. "Myntra", "Meesho", "Ajio", "Oyela", "Amazon", "Flipkart", "Nykaa")',
    '- productName (clean human-readable title without SEO spam)',
    '- price (formatted price if found, else "")',
    '',
    'Return ONLY a JSON array of objects, one per input item.',
    '',
    itemsText
  ].join('\n');

  const candidates = Array.from(
    new Set([primaryModel, ...FALLBACK_GEMINI_MODELS].filter(Boolean))
  );

  const rawJson = await requestWithModelFallback(
    candidates,
    apiKey,
    prompt,
    waitOnRateLimit
  );

  const parsed = JSON.parse(rawJson) as RawGeminiItem[] | { items?: RawGeminiItem[] };
  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.items)
      ? parsed.items
      : [];

  const result = new Map<number, RawGeminiItem>();
  arr.forEach((entry, fallbackIdx) => {
    const idx =
      typeof entry.index === 'number' && entry.index >= 0 && entry.index < inputs.length
        ? entry.index
        : fallbackIdx;
    result.set(idx, entry);
  });
  return result;
}

async function requestWithModelFallback(
  candidates: string[],
  apiKey: string,
  prompt: string,
  waitOnRateLimit: boolean
): Promise<string> {
  const payloadBody = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json'
    }
  });

  let lastReason = 'All Gemini models are currently rate-limited';

  for (let pass = 0; pass < (waitOnRateLimit ? 2 : 1); pass++) {
    const now = Date.now();
    let earliestReady = Infinity;

    for (const model of candidates) {
      const blockedUntil = modelCooldownUntil.get(model) || 0;
      if (blockedUntil > now) {
        earliestReady = Math.min(earliestReady, blockedUntil);
        continue;
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payloadBody,
        signal: AbortSignal.timeout(25000)
      });

      if (response.ok) {
        const data = (await response.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
        lastReason = `${model} returned empty response`;
        continue;
      }

      const errText = await response.text();
      if (response.status === 429 || response.status === 503) {
        const delayMs = parseRetryDelayMs(errText);
        modelCooldownUntil.set(model, Date.now() + delayMs);
        earliestReady = Math.min(earliestReady, Date.now() + delayMs);
        lastReason = `${model} HTTP ${response.status} (cooldown ${Math.ceil(
          delayMs / 1000
        )}s)`;
        continue;
      }

      if (response.status === 404) {
        modelCooldownUntil.set(model, Date.now() + 24 * 60 * 60 * 1000);
        lastReason = `${model} unavailable (404)`;
        continue;
      }

      throw new Error(`${model} HTTP ${response.status}`);
    }

    if (waitOnRateLimit && pass === 0 && earliestReady < Infinity) {
      const waitMs = Math.min(Math.max(earliestReady - Date.now(), 2000), 45000);
      console.log(
        `⏳ All Gemini models cooling down; waiting ${Math.ceil(
          waitMs / 1000
        )}s before retry...`
      );
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    break;
  }

  throw new Error(lastReason);
}

function parseRetryDelayMs(errText: string): number {
  const match = errText.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (match) {
    return (Number(match[1]) + 2) * 1000;
  }
  const msgMatch = errText.match(/retry in\s+([\d.]+)s/i);
  if (msgMatch) {
    return Math.ceil(Number(msgMatch[1]) + 2) * 1000;
  }
  return 35000;
}

function detectBrandInText(text: string, storeName: string): string {
  const lowerStore = storeName.toLowerCase();
  for (const brand of KNOWN_FASHION_BRANDS) {
    if (brand.toLowerCase() === lowerStore) continue;
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(text)) {
      return brand;
    }
  }
  return '';
}

function findAllowedCategory(candidate: string): string {
  const normalized = candidate.trim().toLowerCase();
  const exact = SHOPPING_CATEGORIES.find(
    (c) => c.name.toLowerCase() === normalized
  );
  if (exact) return exact.name;

  const partial = SHOPPING_CATEGORIES.find(
    (c) =>
      c.name.toLowerCase().includes(normalized) ||
      normalized.includes(c.name.toLowerCase())
  );
  return partial ? partial.name : 'Other Shopping';
}

function inferGenericTypeFromCategory(category: string): string {
  switch (category) {
    case 'Lehengas':
      return 'Lehenga';
    case 'Sarees':
      return 'Saree';
    case 'Kurtas & Suits':
      return 'Kurta / Suit';
    case 'Dresses & Gowns':
      return 'Dress';
    case 'Tops, Tees & Shirts':
      return 'Top / Shirt';
    case 'Jeans, Trousers & Skirts':
      return 'Bottomwear';
    default:
      return '';
  }
}

function cleanProductTitle(title: string, storeName: string): string {
  if (!title) return '';
  let out = title
    .replace(/^buy\s+/i, '')
    .replace(
      /\s*\|\s*(amazon\.in|amazon\.com|flipkart\.com|myntra|ajio|nykaa|meesho|oyela).*$/i,
      ''
    )
    .replace(/\s*[-–|:]\s*buy online.*$/i, '')
    .replace(/\s*online at best price.*$/i, '')
    .replace(/\s*:\s*amazon\.in.*$/i, '')
    .trim();

  if (storeName) {
    const escapedStore = storeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\s*[|\\-–:]\\s*${escapedStore}$`, 'i'), '').trim();
  }

  return out.slice(0, 180);
}

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ');
}
