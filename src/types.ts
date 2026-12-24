export interface CategoryDefinition {
  name: string;
  description: string;
  keywords: string[];
  storeHints?: string[];
}

export interface WhatsAppLinkPreview {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  thumbnailBase64?: string;
}

export interface ExtractedProduct {
  originalUrl: string;
  resolvedUrl: string;
  domain: string;
  storeName: string;
  title: string;
  description: string;
  brand: string;
  price: string;
  imageUrl: string;
  rawCategoryHint: string;
  scrapeSource: 'html' | 'microlink' | 'whatsapp-preview' | 'url-slug' | 'fallback';
}

export interface ClassificationResult {
  productName: string;
  productType: string;
  brand: string;
  store: string;
  price: string;
  category: string;
  imageUrl: string;
  detectionMethod: 'gemini-ai' | 'keyword-rules';
}

export interface ShoppingLinkRecord {
  id: string;
  date: string;
  time: string;
  sharedBy: string;
  chatJid: string;
  chatName: string;
  url: string;
  productName: string;
  productType: string;
  brand: string;
  store: string;
  price: string;
  category: string;
  imageUrl: string;
  thumbnailBase64?: string;
  note: string;
  detectionMethod: string;
  createdAtIso: string;
}

export interface SheetAppendResult {
  ok: boolean;
  categorySheet?: string;
  categoryRow?: number;
  duplicateSkipped?: boolean;
  masterSheet?: string | null;
  masterRow?: number | null;
  inserted?: number;
  skipped?: number;
  error?: string;
}

export interface StagedHistoricalLink {
  url: string;
  chatJid: string;
  chatName: string;
  senderName: string;
  timestampMs: number;
  messageText: string;
  whatsappPreview?: WhatsAppLinkPreview;
}
