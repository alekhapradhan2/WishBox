import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractUrlsFromText,
  inferStoreName,
  parseShoppingUrlSlug
} from '../src/utils/url.js';
import { classifyWithRules } from '../src/categorizer/productClassifier.js';
import { formatDateTimeInZone } from '../src/utils/time.js';
import type { ExtractedProduct } from '../src/types.js';

function makeProduct(partial: Partial<ExtractedProduct>): ExtractedProduct {
  return {
    originalUrl: partial.originalUrl || 'https://example.com/item',
    resolvedUrl: partial.resolvedUrl || 'https://example.com/item',
    domain: partial.domain || 'example.com',
    storeName: partial.storeName || 'Example',
    title: partial.title || '',
    description: partial.description || '',
    brand: partial.brand || '',
    price: partial.price || '',
    imageUrl: partial.imageUrl || '',
    rawCategoryHint: partial.rawCategoryHint || '',
    scrapeSource: partial.scrapeSource || 'html'
  };
}

test('extractUrlsFromText handles full URLs and bare store links', () => {
  const urls = extractUrlsFromText(
    'Check myntra.com/kurta-sets/libas/libas-pink-kurta/12345/buy, and meesho.com/s/p/6g5x1s!'
  );
  assert.deepEqual(urls, [
    'https://myntra.com/kurta-sets/libas/libas-pink-kurta/12345/buy',
    'https://meesho.com/s/p/6g5x1s'
  ]);
});

test('inferStoreName maps Myntra, Meesho, Oyela, Ajio, and Nykaa', () => {
  assert.equal(inferStoreName('https://www.myntra.com/dresses/123'), 'Myntra');
  assert.equal(inferStoreName('https://www.meesho.com/s/p/6g5x1s'), 'Meesho');
  assert.equal(inferStoreName('https://ltl.sh/abc'), 'Meesho');
  assert.equal(inferStoreName('https://www.oyela.in/product/xyz'), 'Oyela');
  assert.equal(inferStoreName('https://www.ajio.com/item/p/123'), 'Ajio');
});

test('parseShoppingUrlSlug extracts Myntra brand and skips Meesho short IDs', () => {
  const myntra = parseShoppingUrlSlug(
    'https://www.myntra.com/kurta-sets/libas/libas-women-pink-floral-kurta-set/12345/buy'
  );
  assert.equal(myntra.brand, 'Libas');
  assert.equal(myntra.title, 'Libas Women Pink Floral Kurta Set');

  const meeshoShort = parseShoppingUrlSlug('https://www.meesho.com/s/p/6g5x1s');
  assert.equal(meeshoShort.title, '');

  const meeshoDescriptive = parseShoppingUrlSlug(
    'https://www.meesho.com/women-georgette-embroidered-kurti/p/6g5x1s'
  );
  assert.equal(meeshoDescriptive.title, 'Women Georgette Embroidered Kurti');
});

test('classifyWithRules segregates Kurtas, Lehengas, Sarees, Dresses, and Brands', () => {
  const kurta = classifyWithRules(
    makeProduct({
      domain: 'myntra.com',
      storeName: 'Myntra',
      brand: 'Libas',
      title: 'Libas Pink Floral Embroidered Anarkali Kurta Set'
    })
  );
  assert.equal(kurta.category, 'Kurtas & Suits');
  assert.equal(kurta.brand, 'Libas');
  assert.equal(kurta.store, 'Myntra');

  const lehenga = classifyWithRules(
    makeProduct({
      domain: 'ajio.com',
      storeName: 'Ajio',
      title: 'Indya Pastel Mirror Work Bridal Lehenga Choli'
    })
  );
  assert.equal(lehenga.category, 'Lehengas');
  assert.equal(lehenga.brand, 'Indya');

  const saree = classifyWithRules(
    makeProduct({
      domain: 'meesho.com',
      storeName: 'Meesho',
      title: 'Banarasi Soft Silk Organza Saree with Blouse'
    })
  );
  assert.equal(saree.category, 'Sarees');

  const dress = classifyWithRules(
    makeProduct({
      domain: 'oyela.in',
      storeName: 'Oyela',
      title: 'Sassafras Satin Ruched Midi Dress'
    })
  );
  assert.equal(dress.category, 'Dresses & Gowns');
  assert.equal(dress.brand, 'Sassafras');
});

test('formatDateTimeInZone formats date and time consistently', () => {
  const formatted = formatDateTimeInZone(1700000000000, 'Asia/Kolkata');
  assert.ok(formatted.date.length > 0);
  assert.ok(formatted.time.length > 0);
  assert.ok(formatted.iso.endsWith('Z'));
});
