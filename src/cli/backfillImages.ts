import { loadConfig } from '../config/env.js';
import { extractProductFromUrl } from '../extractors/linkExtractor.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';

const CONCURRENCY = 4;
const BATCH_SIZE = 20;
const WATCH_INTERVAL_MS = 2 * 60 * 1000;

async function runOnce(): Promise<void> {
  const config = loadConfig();
  const client = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  if (!client.isConfigured()) {
    console.error('GOOGLE_APPS_SCRIPT_URL is not set in .env.');
    process.exit(1);
  }

  console.log('🔍 Fetching existing rows with missing images from Google Sheet...');
  const listRes = await client.listMissingImages();
  if (!listRes.ok || !Array.isArray(listRes.urls)) {
    console.error(
      '❌ Could not list missing images:',
      listRes.error ||
        'Make sure updated google-apps-script/Code.gs (New version) is deployed.'
    );
    return;
  }

  const urls = listRes.urls;
  console.log(`Found ${urls.length} unique URL(s) missing an Image URL.`);
  if (urls.length === 0) {
    console.log('✅ All rows already have images!');
    return;
  }

  const foundUpdates: Array<{ url: string; imageUrl: string }> = [];
  let checked = 0;

  for (let i = 0; i < urls.length; i += CONCURRENCY) {
    const slice = urls.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      slice.map(async (url) => {
        const extracted = await extractProductFromUrl(url, {
          enableMicrolinkFallback: config.enableMicrolinkFallback,
          scraperApiKey: config.scraperApiKey,
          zenRowsApiKey: config.zenRowsApiKey,
          scrapingAntApiKey: config.scrapingAntApiKey
        });
        return { url, imageUrl: extracted.imageUrl, store: extracted.storeName };
      })
    );

    for (const r of results) {
      checked += 1;
      if (r.imageUrl) {
        foundUpdates.push({ url: r.url, imageUrl: r.imageUrl });
        console.log(
          `[${checked}/${urls.length}] ✅ ${r.store}: found image -> ${r.imageUrl.slice(0, 75)}...`
        );
      } else {
        console.log(
          `[${checked}/${urls.length}] ⚠️ ${r.store}: no scrapable image (${r.url.slice(0, 60)})`
        );
      }
    }
  }

  console.log(
    `\nExtracted images for ${foundUpdates.length} out of ${urls.length} URL(s).`
  );
  if (foundUpdates.length === 0) {
    console.log('No new images could be scraped directly from these URLs.');
    return;
  }

  let totalRowsUpdated = 0;
  for (let i = 0; i < foundUpdates.length; i += BATCH_SIZE) {
    const batch = foundUpdates.slice(i, i + BATCH_SIZE);
    const updateRes = await client.updateImages(batch);
    if (!updateRes.ok) {
      console.error('❌ Failed updating batch in Google Sheets:', updateRes.error);
      return;
    }
    const count = updateRes.updatedRows ?? 0;
    totalRowsUpdated += count;
    console.log(
      `📤 Updated batch (${batch.length} URL(s) -> ${count} sheet cell(s) filled across all tabs)`
    );
  }

  console.log(
    `\n✅ Image backfill complete! Updated ${totalRowsUpdated} row(s) across your Google Sheet tabs.`
  );
}

async function main(): Promise<void> {
  const watchMode = process.argv.includes('--watch');
  await runOnce();

  if (!watchMode) return;

  console.log(
    `\n👀 Watch mode enabled — checking for new missing images every ${
      WATCH_INTERVAL_MS / 60000
    } minute(s) from this PC...`
  );
  setInterval(() => {
    void runOnce();
  }, WATCH_INTERVAL_MS);
}

main().catch((err) => {
  console.error('Image backfill failed:', err);
  process.exit(1);
});
