import fs from 'node:fs/promises';
import path from 'node:path';
import type { ShoppingLinkRecord } from '../types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const HISTORY_FILE = path.join(DATA_DIR, 'links-history.jsonl');
const PENDING_FILE = path.join(DATA_DIR, 'pending-sync.jsonl');

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function appendHistoryRecord(
  record: ShoppingLinkRecord
): Promise<void> {
  await ensureDataDir();
  await fs.appendFile(HISTORY_FILE, `${JSON.stringify(record)}\n`, 'utf8');
}

export async function appendPendingRecord(
  record: ShoppingLinkRecord
): Promise<void> {
  await ensureDataDir();
  await fs.appendFile(PENDING_FILE, `${JSON.stringify(record)}\n`, 'utf8');
}

export async function readPendingRecords(): Promise<ShoppingLinkRecord[]> {
  try {
    const raw = await fs.readFile(PENDING_FILE, 'utf8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ShoppingLinkRecord);
  } catch {
    return [];
  }
}

export async function overwritePendingRecords(
  records: ShoppingLinkRecord[]
): Promise<void> {
  await ensureDataDir();
  if (records.length === 0) {
    await fs.writeFile(PENDING_FILE, '', 'utf8');
    return;
  }
  const content = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await fs.writeFile(PENDING_FILE, content, 'utf8');
}
