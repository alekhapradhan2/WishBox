import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.js';
import { extractProductFromUrl } from '../extractors/linkExtractor.js';
import { classifyProduct } from '../categorizer/productClassifier.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';
import {
  appendHistoryRecord,
  appendPendingRecord
} from '../storage/localLog.js';
import type {
  SheetAppendResult,
  ShoppingLinkRecord,
  WhatsAppLinkPreview
} from '../types.js';
import { formatDateTimeInZone } from '../utils/time.js';

export interface IncomingLinkContext {
  messageText: string;
  senderName: string;
  chatJid: string;
  chatName: string;
  timestampMs: number;
  whatsappPreview?: WhatsAppLinkPreview;
}

export interface ProcessedLinkOutcome {
  record: ShoppingLinkRecord;
  sheetResult: SheetAppendResult;
  queuedPending: boolean;
}

export async function buildShoppingRecord(
  url: string,
  context: IncomingLinkContext,
  config: AppConfig,
  note: string
): Promise<ShoppingLinkRecord> {
  const { date, time, iso } = formatDateTimeInZone(
    context.timestampMs,
    config.appTimezone
  );

  const extracted = await extractProductFromUrl(url, {
    enableMicrolinkFallback: config.enableMicrolinkFallback,
    scraperApiKey: config.scraperApiKey,
    zenRowsApiKey: config.zenRowsApiKey,
    scrapingAntApiKey: config.scrapingAntApiKey,
    whatsappPreview: context.whatsappPreview,
    whatsappMessageText: note || context.messageText
  });

  const classified = await classifyProduct(extracted, {
    geminiApiKey: config.geminiApiKey,
    geminiModel: config.geminiModel,
    whatsappMessageText: note || context.messageText,
    chatName: context.chatName
  });

  return {
    id: crypto.randomUUID(),
    date,
    time,
    sharedBy: context.senderName || 'Unknown',
    chatJid: context.chatJid,
    chatName: context.chatName || context.chatJid,
    url: extracted.resolvedUrl || url,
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
      context.whatsappPreview?.thumbnailBase64
        ? context.whatsappPreview.thumbnailBase64
        : undefined,
    note,
    detectionMethod: `${classified.detectionMethod} (${extracted.scrapeSource})`,
    createdAtIso: iso
  };
}

export async function processShoppingUrls(
  urls: string[],
  context: IncomingLinkContext,
  config: AppConfig,
  sheetsClient: AppsScriptClient
): Promise<ProcessedLinkOutcome[]> {
  const outcomes: ProcessedLinkOutcome[] = [];

  let note = context.messageText || '';
  for (const url of urls) {
    note = note.replace(url, '');
  }
  note = note.replace(/\s+/g, ' ').trim();

  for (const url of urls) {
    const record = await buildShoppingRecord(url, context, config, note);

    const { thumbnailBase64: _omitThumb, ...historyRecord } = record;
    await appendHistoryRecord(historyRecord);

    let sheetResult: SheetAppendResult;
    let queuedPending = false;

    if (!sheetsClient.isConfigured()) {
      sheetResult = {
        ok: false,
        error:
          'GOOGLE_APPS_SCRIPT_URL is empty; saved locally in data/pending-sync.jsonl'
      };
      await appendPendingRecord(record);
      queuedPending = true;
    } else {
      sheetResult = await sheetsClient.appendShoppingLink(record);
      if (!sheetResult.ok) {
        await appendPendingRecord(record);
        queuedPending = true;
      }
    }

    outcomes.push({ record, sheetResult, queuedPending });
  }

  return outcomes;
}
