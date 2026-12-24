import type { SheetAppendResult, ShoppingLinkRecord } from '../types.js';

export interface AppsScriptClientOptions {
  webhookUrl: string;
  secret?: string;
  masterSheetName?: string;
  skipDuplicateUrls?: boolean;
}

export class AppsScriptClient {
  private readonly webhookUrl: string;
  private readonly secret: string;
  private readonly masterSheetName: string;
  private readonly skipDuplicateUrls: boolean;

  constructor(options: AppsScriptClientOptions) {
    this.webhookUrl = options.webhookUrl.trim();
    this.secret = (options.secret || '').trim();
    this.masterSheetName = (options.masterSheetName || '').trim();
    this.skipDuplicateUrls = options.skipDuplicateUrls !== false;
  }

  public isConfigured(): boolean {
    return Boolean(this.webhookUrl);
  }

  public async ping(): Promise<{ ok: boolean; error?: string }> {
    if (!this.webhookUrl) {
      return { ok: false, error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env' };
    }

    try {
      const res = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify({
          action: 'ping',
          secret: this.secret || undefined
        }),
        signal: AbortSignal.timeout(15000)
      });

      const text = await res.text();
      const parsed = safeJsonParse<SheetAppendResult>(text);
      if (parsed && parsed.ok) {
        return { ok: true };
      }
      return {
        ok: false,
        error:
          parsed?.error ||
          `Unexpected response (${res.status}): ${text.slice(0, 200)}`
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  public async appendShoppingLink(
    record: ShoppingLinkRecord
  ): Promise<SheetAppendResult> {
    if (!this.webhookUrl) {
      return {
        ok: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env'
      };
    }

    return this.postJson({
      action: 'append',
      secret: this.secret || undefined,
      masterSheetName: this.masterSheetName || undefined,
      skipDuplicateUrls: this.skipDuplicateUrls,
      item: record
    });
  }

  public async appendBatch(
    records: ShoppingLinkRecord[]
  ): Promise<SheetAppendResult> {
    if (!this.webhookUrl) {
      return {
        ok: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env'
      };
    }

    if (records.length === 0) {
      return { ok: true, inserted: 0, skipped: 0 };
    }

    return this.postJson({
      action: 'appendBatch',
      secret: this.secret || undefined,
      masterSheetName: this.masterSheetName || undefined,
      skipDuplicateUrls: this.skipDuplicateUrls,
      items: records
    });
  }

  public async clearAllSheets(): Promise<SheetAppendResult & { cleared?: boolean; deletedTabs?: number }> {
    if (!this.webhookUrl) {
      return {
        ok: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env'
      };
    }

    return this.postJson({
      action: 'clearAll',
      secret: this.secret || undefined
    });
  }

  public async listMissingImages(): Promise<
    SheetAppendResult & { urls?: string[] }
  > {
    if (!this.webhookUrl) {
      return {
        ok: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env'
      };
    }

    return this.postJson({
      action: 'listMissingImages',
      secret: this.secret || undefined
    });
  }

  public async updateImages(
    updates: Array<{ url: string; imageUrl: string }>
  ): Promise<SheetAppendResult & { updatedRows?: number }> {
    if (!this.webhookUrl) {
      return {
        ok: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not set in .env'
      };
    }

    if (updates.length === 0) {
      return { ok: true, updatedRows: 0 };
    }

    return this.postJson({
      action: 'updateImages',
      secret: this.secret || undefined,
      updates
    });
  }

  private async postJson(body: Record<string, unknown>): Promise<SheetAppendResult> {
    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        redirect: 'follow',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(35000)
      });

      const text = await response.text();
      const parsed = safeJsonParse<SheetAppendResult>(text);

      if (!response.ok && !parsed) {
        return {
          ok: false,
          error: `HTTP ${response.status}: ${text.slice(0, 250)}`
        };
      }

      if (parsed) {
        return parsed;
      }

      return {
        ok: false,
        error: `Could not parse Apps Script JSON response: ${text.slice(0, 250)}`
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }
}

function safeJsonParse<T>(input: string): T | null {
  try {
    return JSON.parse(input) as T;
  } catch {
    return null;
  }
}
