import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  makeWASocket,
  type proto,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import path from 'node:path';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import type { AppConfig } from '../config/env.js';
import { processShoppingUrls } from '../pipeline/processLinks.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';
import { extractUrlsFromText } from '../utils/url.js';
import { ChatRegistry } from './chatDiscovery.js';

const AUTH_DIR = path.resolve(process.cwd(), 'auth_info_baileys');

export async function startWhatsAppBot(
  config: AppConfig,
  sheetsClient: AppsScriptClient
): Promise<void> {
  const logger = pino({ level: 'silent' });
  const chatRegistry = new ChatRegistry();
  await chatRegistry.load();

  const recentUrlCache = new Map<string, number>();

  const connect = async (): Promise<void> => {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log('\n📱 Scan this QR code with WhatsApp -> Linked Devices:\n');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        const selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : 'unknown';
        console.log(`\n✅ WhatsApp connected as ${selfJid}`);
        console.log(`👀 Watch mode: ${config.watchMode}`);
        if (config.watchMode === 'allowlist') {
          console.log(
            `   Allowed JIDs: ${
              config.allowedChatJids.length
                ? config.allowedChatJids.join(', ')
                : '(none yet — send a message in your target chat or run npm run chats to find its JID)'
            }`
          );
          console.log(
            `   Allowed Names: ${
              config.allowedChatNames.length
                ? config.allowedChatNames.join(', ')
                : '(none)'
            }`
          );
        }

        if (selfJid !== 'unknown') {
          chatRegistry.upsert(selfJid, 'Message Yourself (Saved Self Chat)', 'self');
        }

        try {
          const groups = await sock.groupFetchAllParticipating();
          for (const [jid, meta] of Object.entries(groups)) {
            chatRegistry.upsert(jid, meta.subject || jid, 'group');
          }
          await chatRegistry.save();
          console.log(
            `📒 Indexed ${Object.keys(groups).length} group chats (run "npm run chats" anytime to list JIDs & names).`
          );
        } catch {
          // Ignore group fetch error on initial sync
        }
      }

      if (connection === 'close') {
        const statusCode = (
          lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
        )?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        if (loggedOut) {
          console.error(
            '\n❌ WhatsApp session logged out. Delete auth_info_baileys/ and restart to scan a fresh QR code.'
          );
          process.exit(1);
        }

        console.warn(
          `⚠️ WhatsApp connection closed (code=${statusCode ?? 'unknown'}). Reconnecting in 4s...`
        );
        setTimeout(() => {
          void connect();
        }, 4000);
      }
    });

    sock.ev.on('chats.upsert', async (chats) => {
      for (const chat of chats) {
        if (chat.id) {
          chatRegistry.upsert(chat.id, chat.name || chat.id);
        }
      }
      await chatRegistry.save();
    });

    sock.ev.on('contacts.upsert', async (contacts) => {
      for (const contact of contacts) {
        if (contact.id) {
          const label = contact.notify || contact.name || contact.verifiedName;
          if (label) {
            chatRegistry.upsert(contact.id, label, 'dm');
          }
        }
      }
      await chatRegistry.save();
    });

    sock.ev.on('messages.upsert', async (event) => {
      if (config.ignoreHistorySync && event.type !== 'notify') {
        return;
      }

      const selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';

      for (const msg of event.messages) {
        try {
          await handleIncomingMessage({
            msg,
            selfJid,
            sock,
            config,
            sheetsClient,
            chatRegistry,
            recentUrlCache
          });
        } catch (err) {
          console.error(
            '[Bot] Error processing message:',
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    });
  };

  await connect();
}

async function handleIncomingMessage(params: {
  msg: proto.IWebMessageInfo;
  selfJid: string;
  sock: ReturnType<typeof makeWASocket>;
  config: AppConfig;
  sheetsClient: AppsScriptClient;
  chatRegistry: ChatRegistry;
  recentUrlCache: Map<string, number>;
}): Promise<void> {
  const {
    msg,
    selfJid,
    sock,
    config,
    sheetsClient,
    chatRegistry,
    recentUrlCache
  } = params;

  const remoteJid = msg.key?.remoteJid || '';
  if (
    !remoteJid ||
    remoteJid === 'status@broadcast' ||
    remoteJid.endsWith('@newsletter')
  ) {
    return;
  }

  const fromMe = Boolean(msg.key?.fromMe);
  if (fromMe && !config.includeMyMessages) {
    return;
  }

  const text = extractMessageText(msg.message);
  if (!text) return;

  // Update local chat registry for easy allowlist discovery
  const normalizedRemote = jidNormalizedUser(remoteJid);
  if (normalizedRemote === selfJid) {
    chatRegistry.upsert(remoteJid, 'Message Yourself', 'self');
  } else if (remoteJid.endsWith('@g.us')) {
    let groupName = chatRegistry.getName(remoteJid);
    if (!groupName || groupName === remoteJid) {
      try {
        const meta = await sock.groupMetadata(remoteJid);
        if (meta?.subject) {
          groupName = meta.subject;
        }
      } catch {
        // Keep JID fallback if group metadata fetch fails
      }
    }
    chatRegistry.upsert(remoteJid, groupName, 'group');
  } else if (!fromMe && msg.pushName) {
    chatRegistry.upsert(remoteJid, msg.pushName, 'dm');
  } else {
    chatRegistry.upsert(remoteJid, chatRegistry.getName(remoteJid));
  }
  await chatRegistry.save();

  const chatName = chatRegistry.getName(remoteJid);

  if (!isChatAllowed(remoteJid, chatName, selfJid, config)) {
    const urlsInIgnoredChat = extractUrlsFromText(text);
    if (urlsInIgnoredChat.length > 0) {
      console.log(
        `[Ignored chat] "${chatName}" (${remoteJid}) shared ${urlsInIgnoredChat.length} link(s). Add JID or name to ALLOWED_CHAT_NAMES / ALLOWED_CHAT_JIDS in .env to watch it.`
      );
    }
    return;
  }

  const urls = extractUrlsFromText(text);
  if (urls.length === 0) return;

  // Filter out links just processed in the last 10 minutes
  const now = Date.now();
  const freshUrls = urls.filter((url) => {
    const key = `${remoteJid}::${url}`;
    const prev = recentUrlCache.get(key);
    if (prev && now - prev < 10 * 60 * 1000) {
      return false;
    }
    recentUrlCache.set(key, now);
    return true;
  });

  if (freshUrls.length === 0) return;

  const senderName = fromMe
    ? 'Me'
    : msg.pushName || msg.key?.participant || chatName;

  const timestampMs = msg.messageTimestamp
    ? Number(msg.messageTimestamp) * 1000
    : Date.now();

  console.log(
    `\n🔗 Found ${freshUrls.length} link(s) from "${senderName}" in "${chatName}" (${remoteJid})`
  );

  const whatsappPreview = extractLinkPreview(msg.message);

  const outcomes = await processShoppingUrls(
    freshUrls,
    {
      messageText: text,
      senderName,
      chatJid: remoteJid,
      chatName,
      timestampMs,
      whatsappPreview
    },
    config,
    sheetsClient
  );

  let anySavedToSheet = false;
  const replyLines: string[] = [];

  for (const outcome of outcomes) {
    const { record, sheetResult, queuedPending } = outcome;
    console.log(
      `   • [${record.category}] ${record.productName} | Type: ${
        record.productType || '-'
      } | Brand: ${record.brand || '-'} | Store: ${record.store}${
        record.price ? ` · ${record.price}` : ''
      }`
    );
    if (record.imageUrl) {
      console.log(`     🖼️ Image: ${record.imageUrl}`);
    } else if (record.thumbnailBase64) {
      console.log('     🖼️ Image: WhatsApp thumbnail fallback -> Google Drive');
    }

    if (sheetResult.ok) {
      anySavedToSheet = true;
      if (sheetResult.duplicateSkipped) {
        console.log(
          `     ℹ️ Already exists in "${sheetResult.categorySheet}" row ${sheetResult.categoryRow}`
        );
      } else {
        console.log(
          `     ✅ Saved to "${sheetResult.categorySheet}" row ${sheetResult.categoryRow}`
        );
      }
      replyLines.push(
        `Saved *${record.productName}* -> tab *${record.category}*`
      );
    } else {
      console.warn(
        `     ⚠️ Sheet error (${sheetResult.error}). ${
          queuedPending ? 'Queued in data/pending-sync.jsonl.' : ''
        }`
      );
    }
  }

  if (anySavedToSheet && config.sendConfirmationReaction && msg.key) {
    try {
      await sock.sendMessage(remoteJid, {
        react: {
          text: config.confirmationEmoji || '🛍️',
          key: msg.key
        }
      });
    } catch {
      // Reaction failure should not crash pipeline
    }
  }

  if (
    anySavedToSheet &&
    config.sendConfirmationReply &&
    replyLines.length > 0
  ) {
    try {
      await sock.sendMessage(
        remoteJid,
        { text: replyLines.join('\n') },
        { quoted: msg }
      );
    } catch {
      // Reply failure should not crash pipeline
    }
  }
}

export function isChatAllowed(
  remoteJid: string,
  chatName: string,
  selfJid: string,
  config: AppConfig
): boolean {
  const normalizedRemote = jidNormalizedUser(remoteJid);

  if (config.watchMode === 'all') {
    return true;
  }

  if (config.watchMode === 'self') {
    return Boolean(selfJid && normalizedRemote === selfJid);
  }

  // allowlist mode
  if (
    config.allowedChatJids.some(
      (allowed) =>
        allowed === remoteJid ||
        jidNormalizedUser(allowed) === normalizedRemote
    )
  ) {
    return true;
  }

  const lowerName = (chatName || '').toLowerCase();
  if (
    lowerName &&
    config.allowedChatNames.some((allowedName) =>
      lowerName.includes(allowedName)
    )
  ) {
    return true;
  }

  return false;
}

export function extractLinkPreview(
  message: proto.IMessage | null | undefined
):
  | {
      title?: string;
      description?: string;
      canonicalUrl?: string;
      thumbnailBase64?: string;
    }
  | undefined {
  if (!message) return undefined;

  const unwrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.documentWithCaptionMessage?.message ||
    message;

  const ext = unwrapped.extendedTextMessage;
  const imgThumb = unwrapped.imageMessage?.jpegThumbnail;
  const thumbBytes = ext?.jpegThumbnail || imgThumb;
  const thumbnailBase64 =
    thumbBytes && thumbBytes.length > 100
      ? Buffer.from(thumbBytes).toString('base64')
      : undefined;

  const title = ext?.title?.trim() || undefined;
  const description = ext?.description?.trim() || undefined;
  const canonicalUrl = ext?.matchedText?.trim() || undefined;

  if (!title && !description && !canonicalUrl && !thumbnailBase64) {
    return undefined;
  }
  return { title, description, canonicalUrl, thumbnailBase64 };
}

export function extractMessageText(
  message: proto.IMessage | null | undefined
): string {
  if (!message) return '';

  const unwrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.documentWithCaptionMessage?.message ||
    message;

  return (
    unwrapped.conversation ||
    unwrapped.extendedTextMessage?.text ||
    unwrapped.imageMessage?.caption ||
    unwrapped.videoMessage?.caption ||
    unwrapped.documentMessage?.caption ||
    ''
  ).trim();
}
