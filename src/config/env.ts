import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export type WatchMode = 'allowlist' | 'all' | 'self';

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export interface AppConfig {
  googleAppsScriptUrl: string;
  googleAppsScriptSecret: string;
  geminiApiKey: string;
  geminiModel: string;
  watchMode: WatchMode;
  allowedChatJids: string[];
  allowedChatNames: string[];
  includeMyMessages: boolean;
  ignoreHistorySync: boolean;
  sendConfirmationReaction: boolean;
  confirmationEmoji: string;
  sendConfirmationReply: boolean;
  masterSheetName: string;
  appTimezone: string;
  enableMicrolinkFallback: boolean;
  enableWhatsAppThumbnailFallback: boolean;
  scraperApiKey: string;
  scrapingAntApiKey: string;
  zenRowsApiKey: string;
  logLevel: string;
}

export function loadConfig(): AppConfig {
  const rawMode = (process.env.WATCH_MODE || 'allowlist').trim().toLowerCase();
  const watchMode: WatchMode =
    rawMode === 'all' || rawMode === 'self' ? rawMode : 'allowlist';

  return {
    googleAppsScriptUrl: (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim(),
    googleAppsScriptSecret: (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim(),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    watchMode,
    allowedChatJids: parseCsv(process.env.ALLOWED_CHAT_JIDS),
    allowedChatNames: parseCsv(process.env.ALLOWED_CHAT_NAMES).map((n) =>
      n.toLowerCase()
    ),
    includeMyMessages: parseBool(process.env.INCLUDE_MY_MESSAGES, true),
    ignoreHistorySync: parseBool(process.env.IGNORE_HISTORY_SYNC, true),
    sendConfirmationReaction: parseBool(
      process.env.SEND_CONFIRMATION_REACTION,
      true
    ),
    confirmationEmoji: (process.env.CONFIRMATION_EMOJI || '🛍️').trim(),
    sendConfirmationReply: parseBool(process.env.SEND_CONFIRMATION_REPLY, false),
    masterSheetName: (process.env.MASTER_SHEET_NAME ?? 'All Shopping Links').trim(),
    appTimezone: (process.env.APP_TIMEZONE || 'Asia/Kolkata').trim(),
    enableMicrolinkFallback: parseBool(process.env.ENABLE_MICROLINK_FALLBACK, true),
    enableWhatsAppThumbnailFallback: parseBool(
      process.env.ENABLE_WHATSAPP_THUMBNAIL_FALLBACK,
      false
    ),
    scraperApiKey: (process.env.SCRAPER_API_KEY || '').trim(),
    scrapingAntApiKey: (process.env.SCRAPINGANT_API_KEY || '').trim(),
    zenRowsApiKey: (process.env.ZENROWS_API_KEY || '').trim(),
    logLevel: (process.env.LOG_LEVEL || 'info').trim()
  };
}
