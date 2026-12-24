import { ChatRegistry } from '../whatsapp/chatDiscovery.js';

async function main(): Promise<void> {
  const registry = new ChatRegistry();
  await registry.load();
  const chats = registry.getAll();

  if (chats.length === 0) {
    console.log(
      'No chats indexed yet. Run "npm run dev", scan the QR code, and let WhatsApp sync or send a message in your target chat first.'
    );
    return;
  }

  console.log(`\nKnown WhatsApp Chats (${chats.length}):\n`);
  for (const chat of chats) {
    console.log(`- [${chat.type.toUpperCase()}] ${chat.name}`);
    console.log(`  JID: ${chat.jid}`);
  }
  console.log(
    '\nCopy the JID or chat name into ALLOWED_CHAT_JIDS or ALLOWED_CHAT_NAMES in .env.'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
