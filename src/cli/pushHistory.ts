import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { classifyProductsBatch } from '../categorizer/productClassifier.js';
import { loadConfig } from '../config/env.js';
import { extractProductFromUrl } from '../extractors/linkExtractor.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';
import { appendHistoryRecord } from '../storage/localLog.js';
import type { ShoppingLinkRecord, StagedHistoricalLink } from '../types.js';
import { formatDateTimeInZone } from '../utils/time.js';
import { buildLinkDedupKey } from '../utils/url.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STAGED_FILE = path.join(DATA_DIR, 'historical-links-staged.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'historical-pushed-keys.json');
const GEMINI_BATCH_SIZE = 15;
const SHEET_BATCH_SIZE = 25;
const SCRAPE_CONCURRENCY = 4;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const previewOnly = args.includes('--preview');
  const autoApprove = args.includes('--approve');
  const clearFirst = args.includes('--clear-first');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 0) : 0;

  let staged: StagedHistoricalLink[] = [];
  try {
    const raw = await fs.readFile(STAGED_FILE, 'utf8');
    staged = JSON.parse(raw) as StagedHistoricalLink[];
  } catch {
    console.error(
      `No staged file found at ${STAGED_FILE}. Run "npm run history:scan" first.`
    );
    process.exit(1);
  }

  if (staged.length === 0) {
    console.log('No staged historical links found.');
    return;
  }

  let pushedKeys = clearFirst ? new Set<string>() : await loadPushedKeys();
  const remainingAll = staged.filter(
    (item) =>
      !pushedKeys.has(
        buildLinkDedupKey(item.chatJid, item.url, item.messageText)
      )
  );

  const toProcess = limit > 0 ? remainingAll.slice(0, limit) : remainingAll;

  console.log(`\nStaged links total     : ${staged.length}`);
  console.log(
    `Already pushed before  : ${clearFirst ? 0 : staged.length - remainingAll.length}`
  );
  console.log(`Queued for this run    : ${toProcess.length}`);

  if (toProcess.length === 0) {
    console.log('All staged historical links have already been pushed!');
    return;
  }

  const config = loadConfig();
  const sheetsClient = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  if (!previewOnly && !sheetsClient.isConfigured()) {
    console.error('GOOGLE_APPS_SCRIPT_URL is missing in .env.');
    process.exit(1);
  }

  if (!previewOnly && !autoApprove) {
    const rl = readline.createInterface({ input, output });
    const promptMsg = clearFirst
      ? `\nType YES to CLEAR existing Google Sheet data and push ${toProcess.length} staged link(s): `
      : `\nType YES to extract & push ${toProcess.length} staged link(s) to Google Sheets: `;
    const answer = await rl.question(promptMsg);
    rl.close();
    if (answer.trim() !== 'YES') {
      console.log('Cancelled. Nothing was modified or pushed.');
      return;
    }
  }

  if (!previewOnly && clearFirst) {
    console.log('\n🧹 Clearing existing data from Google Sheet first...');
    const clearRes = await sheetsClient.clearAllSheets();
    if (!clearRes.ok || !clearRes.cleared) {
      console.error(
        '❌ Could not clear Google Sheet:',
        clearRes.error ||
          'Apps Script did not confirm cleared=true. Re-deploy updated google-apps-script/Code.gs (New version) first!'
      );
      process.exit(1);
    }
    pushedKeys = new Set<string>();
    await savePushedKeys(pushedKeys);
    console.log(
      `✅ Sheet cleared (removed ${clearRes.deletedTabs ?? 0} extra tab(s)).`
    );
  }

  console.log(
    previewOnly
      ? `\n🧪 Previewing ${toProcess.length} link(s) (NOT writing to Google Sheets)...\n`
      : `\n🚀 Processing ${toProcess.length} link(s) (15 items per Gemini call, 25 rows per Sheet batch)...\n`
  );

  const pendingSheetRecords: Array<{
    record: ShoppingLinkRecord;
    dedupKey: string;
  }> = [];
  let processedCount = 0;

  for (let start = 0; start < toProcess.length; start += GEMINI_BATCH_SIZE) {
    const chunk = toProcess.slice(start, start + GEMINI_BATCH_SIZE);

    const extractedItems: Array<{
      item: StagedHistoricalLink;
      note: string;
      extracted: Awaited<ReturnType<typeof extractProductFromUrl>>;
    }> = [];

    for (let j = 0; j < chunk.length; j += SCRAPE_CONCURRENCY) {
      const sub = chunk.slice(j, j + SCRAPE_CONCURRENCY);
      const subRes = await Promise.all(
        sub.map(async (item) => {
          const note = (item.messageText || '')
            .replace(item.url, '')
            .replace(/\s+/g, ' ')
            .trim();
          const extracted = await extractProductFromUrl(item.url, {
            enableMicrolinkFallback: config.enableMicrolinkFallback,
            scraperApiKey: config.scraperApiKey,
            zenRowsApiKey: config.zenRowsApiKey,
            scrapingAntApiKey: config.scrapingAntApiKey,
            whatsappPreview: item.whatsappPreview,
            whatsappMessageText: note || item.messageText
          });
          return { item, note, extracted };
        })
      );
      extractedItems.push(...subRes);
    }

    const classifiedList = await classifyProductsBatch(
      extractedItems.map((entry) => ({
        product: entry.extracted,
        whatsappMessageText: entry.note || entry.item.messageText,
        chatName: entry.item.chatName
      })),
      {
        geminiApiKey: config.geminiApiKey,
        geminiModel: config.geminiModel,
        waitOnRateLimit: !previewOnly
      }
    );

    for (let idx = 0; idx < extractedItems.length; idx++) {
      const { item, note, extracted } = extractedItems[idx];
      const classified = classifiedList[idx];
      const { date, time, iso } = formatDateTimeInZone(
        item.timestampMs,
        config.appTimezone
      );

      const record: ShoppingLinkRecord = {
        id: crypto.randomUUID(),
        date,
        time,
        sharedBy: item.senderName || 'Unknown',
        chatJid: item.chatJid,
        chatName: item.chatName || item.chatJid,
        url: extracted.resolvedUrl || item.url,
        productName: classified.productName,
        productType: classified.productType,
        brand: classified.brand,
        store: classified.store,
        price: classified.price,
        category: classified.category,
        imageUrl: classified.imageUrl,
        thumbnailBase64:
          config.enableWhatsAppThumbnailFallback &&
          !classified.imageUrl &&
          item.whatsappPreview?.thumbnailBase64
            ? item.whatsappPreview.thumbnailBase64
            : undefined,
        note,
        detectionMethod: `${classified.detectionMethod} (${extracted.scrapeSource})`,
        createdAtIso: iso
      };

      processedCount += 1;
      console.log(
        `[${processedCount}/${toProcess.length}] [${record.category}] ${record.productName} | Type: ${
          record.productType || '-'
        } | Brand: ${record.brand || '-'} | Store: ${record.store}${
          record.price ? ` · ${record.price}` : ''
        } (${record.detectionMethod})`
      );

      if (!previewOnly) {
        pendingSheetRecords.push({
          record,
          dedupKey: buildLinkDedupKey(item.chatJid, item.url, item.messageText)
        });
        if (pendingSheetRecords.length >= SHEET_BATCH_SIZE) {
          await flushBatch(
            pendingSheetRecords.splice(0, pendingSheetRecords.length),
            pushedKeys,
            sheetsClient
          );
        }
      }
    }
  }

  if (!previewOnly && pendingSheetRecords.length > 0) {
    await flushBatch(
      pendingSheetRecords.splice(0, pendingSheetRecords.length),
      pushedKeys,
      sheetsClient
    );
  }

  console.log(
    previewOnly
      ? '\n✅ Preview complete. When ready to write to Google Sheets, run: npm run history:push -- --clear-first'
      : '\n✅ Historical push complete!'
  );
}

async function flushBatch(
  batch: Array<{ record: ShoppingLinkRecord; dedupKey: string }>,
  pushedKeys: Set<string>,
  sheetsClient: AppsScriptClient
): Promise<void> {
  const res = await sheetsClient.appendBatch(batch.map((b) => b.record));
  if (!res.ok) {
    console.error(`❌ Batch write failed: ${res.error}`);
    console.error(
      'Checkpoint preserved — fix the error and re-run npm run history:push to resume.'
    );
    process.exit(1);
  }

  for (const entry of batch) {
    const { thumbnailBase64: _omitThumb, ...historyRecord } = entry.record;
    await appendHistoryRecord(historyRecord);
    pushedKeys.add(entry.dedupKey);
  }
  await savePushedKeys(pushedKeys);
  console.log(
    `   📤 Synced batch (${batch.length} rows -> inserted: ${res.inserted ?? batch.length}, skipped duplicates: ${res.skipped ?? 0})`
  );
}

async function loadPushedKeys(): Promise<Set<string>> {
  try {
    const raw = await fs.readFile(PROGRESS_FILE, 'utf8');
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

async function savePushedKeys(keys: Set<string>): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(
    PROGRESS_FILE,
    JSON.stringify(Array.from(keys), null, 2),
    'utf8'
  );
}

main().catch((err) => {
  console.error('History push failed:', err);
  process.exit(1);
});
