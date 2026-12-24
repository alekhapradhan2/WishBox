import fs from 'node:fs/promises';
import path from 'node:path';

export interface KnownChatEntry {
  jid: string;
  name: string;
  type: 'group' | 'dm' | 'self' | 'other';
  lastSeenIso: string;
}

const KNOWN_CHATS_FILE = path.resolve(process.cwd(), 'data', 'known-chats.json');

export class ChatRegistry {
  private readonly chats = new Map<string, KnownChatEntry>();

  public async load(): Promise<void> {
    try {
      const raw = await fs.readFile(KNOWN_CHATS_FILE, 'utf8');
      const entries = JSON.parse(raw) as KnownChatEntry[];
      for (const entry of entries) {
        if (entry?.jid) {
          this.chats.set(entry.jid, entry);
        }
      }
    } catch {
      // First run; file does not exist yet
    }
  }

  public upsert(
    jid: string,
    name: string,
    type?: KnownChatEntry['type']
  ): void {
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) {
      return;
    }
    const existing = this.chats.get(jid);
    const resolvedType =
      type ||
      existing?.type ||
      (jid.endsWith('@g.us') ? 'group' : 'dm');
    const resolvedName = (name || existing?.name || jid).trim();

    this.chats.set(jid, {
      jid,
      name: resolvedName,
      type: resolvedType,
      lastSeenIso: new Date().toISOString()
    });
  }

  public getName(jid: string): string {
    return this.chats.get(jid)?.name || jid;
  }

  public getAll(): KnownChatEntry[] {
    return Array.from(this.chats.values()).sort((a, b) =>
      b.lastSeenIso.localeCompare(a.lastSeenIso)
    );
  }

  public async save(): Promise<void> {
    await fs.mkdir(path.dirname(KNOWN_CHATS_FILE), { recursive: true });
    await fs.writeFile(
      KNOWN_CHATS_FILE,
      JSON.stringify(this.getAll(), null, 2),
      'utf8'
    );
  }
}
