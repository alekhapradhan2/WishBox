import { loadConfig } from '../config/env.js';
import { classifyProduct } from '../categorizer/productClassifier.js';
import { extractProductFromUrl } from '../extractors/linkExtractor.js';
import { processShoppingUrls } from '../pipeline/processLinks.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';
import { extractUrlsFromText } from '../utils/url.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const cleanArgs = args.filter((a) => a !== '--dry-run');

  if (cleanArgs.length === 0) {
    console.log(
      'Usage: npm run test:link -- "https://example.com/product" "optional note" [--dry-run]'
    );
    process.exit(1);
  }

  const inputText = cleanArgs.join(' ');
  const urls = extractUrlsFromText(inputText);
  if (urls.length === 0) {
    console.error('No valid http/https URL found in arguments.');
    process.exit(1);
  }

  const config = loadConfig();

  if (dryRun || !config.googleAppsScriptUrl) {
    console.log(
      dryRun
        ? '🧪 Dry-run mode (will extract & categorize without writing to Google Sheets or pending log):'
        : 'ℹ️ GOOGLE_APPS_SCRIPT_URL not set yet — running extraction & categorization preview:'
    );

    for (const url of urls) {
      const extracted = await extractProductFromUrl(url, {
        enableMicrolinkFallback: config.enableMicrolinkFallback,
        scraperApiKey: config.scraperApiKey,
        zenRowsApiKey: config.zenRowsApiKey,
        scrapingAntApiKey: config.scrapingAntApiKey,
        whatsappMessageText: inputText
      });
      const classified = await classifyProduct(extracted, {
        geminiApiKey: config.geminiApiKey,
        geminiModel: config.geminiModel,
        whatsappMessageText: inputText
      });

      console.log(
        JSON.stringify(
          {
            url: extracted.resolvedUrl,
            category: classified.category,
            productType: classified.productType,
            brand: classified.brand,
            store: classified.store,
            productName: classified.productName,
            price: classified.price,
            imageUrl: classified.imageUrl,
            scrapeSource: extracted.scrapeSource,
            detectionMethod: classified.detectionMethod
          },
          null,
          2
        )
      );
    }
    return;
  }

  const sheetsClient = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  const outcomes = await processShoppingUrls(
    urls,
    {
      messageText: inputText,
      senderName: 'CLI Test',
      chatJid: 'cli-test',
      chatName: 'CLI Test',
      timestampMs: Date.now()
    },
    config,
    sheetsClient
  );

  for (const outcome of outcomes) {
    console.log('\nProcessed Record:');
    console.log(JSON.stringify(outcome.record, null, 2));
    console.log('Google Sheets Result:');
    console.log(JSON.stringify(outcome.sheetResult, null, 2));
  }
}

main().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
