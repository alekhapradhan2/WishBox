import fs from 'node:fs/promises';
import path from 'node:path';
import type { ExtractedProduct } from '../types.js';

const CACHE_FILE = path.resolve(process.cwd(), 'data', 'scrape-cache.json');
const MAX_CACHE_ENTRIES = 2000;

let loaded = false;
let cacheMap = new Map<string, ExtractedProduct>();

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, ExtractedProduct>;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.resolvedUrl) {
        cacheMap.set(k, v);
      }
    }
  } catch {
    // Cache file does not exist yet
  }
}

export async function getCachedProduct(
  url: string
): Promise<ExtractedProduct | null> {
  await ensureLoaded();
  const hit = cacheMap.get(url.trim());
  if (!hit || !hit.imageUrl) return null;
  return hit;
}

export async function saveCachedProduct(
  url: string,
  product: ExtractedProduct
): Promise<void> {
  if (!product.imageUrl) return;
  await ensureLoaded();
  const key = url.trim();
  cacheMap.set(key, product);
  if (product.resolvedUrl && product.resolvedUrl !== key) {
    cacheMap.set(product.resolvedUrl, product);
  }

  // Keep cache bounded
  if (cacheMap.size > MAX_CACHE_ENTRIES) {
    const entries = Array.from(cacheMap.entries()).slice(-MAX_CACHE_ENTRIES);
    cacheMap = new Map(entries);
  }

  try {
    await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await fs.writeFile(
      CACHE_FILE,
      JSON.stringify(Object.fromEntries(cacheMap), null, 2),
      'utf8'
    );
  } catch {
    // Ignore non-fatal cache write errors
  }
}
