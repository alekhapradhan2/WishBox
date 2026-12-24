import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  makeWASocket,
  type proto,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import fs from 'node:fs/promises';
import path from 'node:path';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { loadConfig } from '../config/env.js';
import type { StagedHistoricalLink } from '../types.js';
import { buildLinkDedupKey, extractUrlsFromText } from '../utils/url.js';
import {
  extractLinkPreview,
  extractMessageText,
  isChatAllowed
} from '../whatsapp/bot.js';
import { ChatRegistry } from '../whatsapp/chatDiscovery.js';

const AUTH_DIR = path.resolve(process.cwd(), 'auth_info_baileys');
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STAGED_FILE = path.join(DATA_DIR, 'historical-links-staged.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'historical-pushed-keys.json');

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const freshSync = args.includes('--fresh');

  if (freshSync) {
    console.log('🧹 --fresh flag set: resetting WhatsApp auth session & staged history cache for full history sync...');
    await fs.rm(AUTH_DIR, { recursive: true, force: true });
    await fs.rm(STAGED_FILE, { force: true });
    await fs.rm(PROGRESS_FILE, { force: true });
  }

  const config = loadConfig();
  const logger = pino({ level: 'silent' });
  const chatRegistry = new ChatRegistry();
  await chatRegistry.load();

  const stagedByKey = new Map<string, StagedHistoricalLink>();
  if (!freshSync) {
    try {
      const existingRaw = await fs.readFile(STAGED_FILE, 'utf8');
      const existing = JSON.parse(existingRaw) as StagedHistoricalLink[];
      for (const item of existing) {
        stagedByKey.set(
          buildLinkDedupKey(item.chatJid, item.url, item.messageText),
          item
        );
      }
    } catch {
      // First scan
    }
  }

  let totalHistoryMessagesSeen = 0;
  let totalBatches = 0;
  let finishTimer: NodeJS.Timeout | null = null;
  let selfJid = '';
  let activeSock: ReturnType<typeof makeWASocket> | null = null;
  let isShuttingDown = false;

  const saveStaged = async (): Promise<void> => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const sorted = Array.from(stagedByKey.values()).sort(
      (a, b) => a.timestampMs - b.timestampMs
    );
    await fs.writeFile(STAGED_FILE, JSON.stringify(sorted, null, 2), 'utf8');
  };

  const printSummaryAndExit = async (
    sock: ReturnType<typeof makeWASocket> | null
  ) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    if (finishTimer) clearTimeout(finishTimer);

    await saveStaged();
    const byChat = new Map<string, number>();
    for (const item of stagedByKey.values()) {
      byChat.set(item.chatName, (byChat.get(item.chatName) || 0) + 1);
    }

    console.log('\n=================================================');
    console.log(' HISTORICAL SCAN COMPLETE (STAGED LOCALLY ONLY)  ');
    console.log('=================================================');
    console.log(`History messages scanned : ${totalHistoryMessagesSeen}`);
    console.log(`Total shopping links     : ${stagedByKey.size}`);
    for (const [chat, count] of byChat.entries()) {
      console.log(`  • ${chat}: ${count} link(s)`);
    }
    console.log(`\nSaved to: ${STAGED_FILE}`);
    console.log('NOTHING was written to Google Sheets yet.');
    console.log('\nNext step (pushes all staged links to your cleared Sheet):');
    console.log('  npm run history:push');

    try {
      sock?.end(undefined);
    } catch {
      // Ignore socket close warning
    }
    process.exit(0);
  };

  process.once('SIGINT', () => {
    console.log('\nStopping scan and saving staged links...');
    void printSummaryAndExit(activeSock);
  });

  const connect = async (): Promise<void> => {
    if (isShuttingDown) return;
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      markOnlineOnConnect: false,
      syncFullHistory: true
    });
    activeSock = sock;

    const resetQuietTimer = () => {
      if (finishTimer) clearTimeout(finishTimer);
      finishTimer = setTimeout(() => {
        void printSummaryAndExit(sock);
      }, 20000);
    };

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log('\n📱 Scan this QR code with WhatsApp -> Linked Devices:\n');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
        console.log(`\n✅ Connected as ${selfJid}. Listening for WhatsApp history sync...`);
        console.log(
          `👀 Watching groups: ${config.allowedChatNames.join(', ') || '(all)'}`
        );
        console.log(
          '⏳ Waiting up to 20s after the last history chunk (press Ctrl+C anytime to finish with what arrived)...\n'
        );

        try {
          const groups = await sock.groupFetchAllParticipating();
          for (const [jid, meta] of Object.entries(groups)) {
            chatRegistry.upsert(jid, meta.subject || jid, 'group');
          }
          await chatRegistry.save();
        } catch {
          // Non-fatal
        }

        resetQuietTimer();
      }

      if (connection === 'close') {
        if (isShuttingDown) return;
        const statusCode = (
          lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
        )?.output?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          console.error('❌ Session logged out. Re-run with --fresh to scan a new QR code.');
          process.exit(1);
        }
        console.warn(
          `⚠️ Connection closed (code=${statusCode ?? 'unknown'}). Reconnecting in 3s...`
        );
        setTimeout(() => {
          void connect();
        }, 3000);
      }
    });

    const ingestMessages = async (messages: proto.IWebMessageInfo[]) => {
      for (const msg of messages) {
        totalHistoryMessagesSeen += 1;
        const remoteJid = msg.key?.remoteJid || '';
        if (
          !remoteJid ||
          remoteJid === 'status@broadcast' ||
          remoteJid.endsWith('@newsletter')
        ) {
          continue;
        }

        if (msg.key?.fromMe && !config.includeMyMessages) {
          continue;
        }

        let chatName = chatRegistry.getName(remoteJid);
        if (remoteJid.endsWith('@g.us') && (!chatName || chatName === remoteJid)) {
          try {
            const meta = await sock.groupMetadata(remoteJid);
            if (meta?.subject) {
              chatName = meta.subject;
              chatRegistry.upsert(remoteJid, chatName, 'group');
            }
          } catch {
            // Keep fallback
          }
        }

        if (!isChatAllowed(remoteJid, chatName, selfJid, config)) {
          continue;
        }

        const text = extractMessageText(msg.message);
        if (!text) continue;

        const urls = extractUrlsFromText(text);
        if (urls.length === 0) continue;

        const preview = extractLinkPreview(msg.message);
        const senderName = msg.key?.fromMe
          ? 'Me'
          : msg.pushName || msg.key?.participant || chatName;
        const timestampMs = msg.messageTimestamp
          ? Number(msg.messageTimestamp) * 1000
          : Date.now();

        for (const url of urls) {
          const dedupKey = buildLinkDedupKey(remoteJid, url, text);
          if (!stagedByKey.has(dedupKey)) {
            stagedByKey.set(dedupKey, {
              url,
              chatJid: remoteJid,
              chatName,
              senderName,
              timestampMs,
              messageText: text,
              whatsappPreview: preview
            });
          }
        }
      }
    };

    sock.ev.on('messaging-history.set', async ({ chats, messages, isLatest }) => {
      totalBatches += 1;
      for (const chat of chats) {
        if (chat.id && chat.name) {
          chatRegistry.upsert(chat.id, chat.name);
        }
      }
      await ingestMessages(messages);
      await chatRegistry.save();
      await saveStaged();

      console.log(
        `📦 History batch #${totalBatches}: scanned ${messages.length} msg(s) | Staged shopping links: ${stagedByKey.size}`
      );
      resetQuietTimer();
      if (isLatest) {
        console.log('ℹ️ Latest history marker received; finishing shortly...');
      }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
      const before = stagedByKey.size;
      await ingestMessages(messages);
      if (stagedByKey.size > before) {
        await saveStaged();
        console.log(`📩 Upsert batch added ${stagedByKey.size - before} link(s) | Total staged: ${stagedByKey.size}`);
        resetQuietTimer();
      }
    });
  };

  await connect();
}

main().catch((err) => {
  console.error('History scan error:', err);
  process.exit(1);
});
