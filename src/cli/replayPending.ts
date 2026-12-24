import { loadConfig } from '../config/env.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';
import {
  overwritePendingRecords,
  readPendingRecords
} from '../storage/localLog.js';
import type { ShoppingLinkRecord } from '../types.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const sheetsClient = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  if (!sheetsClient.isConfigured()) {
    console.error('GOOGLE_APPS_SCRIPT_URL is empty in .env. Add it first.');
    process.exit(1);
  }

  const pending = await readPendingRecords();
  if (pending.length === 0) {
    console.log('No pending links to replay.');
    return;
  }

  console.log(`Replaying ${pending.length} pending link(s) to Google Sheets...`);
  const stillFailed: ShoppingLinkRecord[] = [];
  let succeeded = 0;

  for (const item of pending) {
    const res = await sheetsClient.appendShoppingLink(item);
    if (res.ok) {
      succeeded += 1;
      console.log(
        `✅ Synced "${item.productName}" -> ${res.categorySheet} (row ${res.categoryRow})`
      );
    } else {
      stillFailed.push(item);
      console.warn(`❌ Failed "${item.productName}": ${res.error}`);
    }
  }

  await overwritePendingRecords(stillFailed);
  console.log(
    `\nDone. Synced: ${succeeded}, Remaining pending: ${stillFailed.length}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
