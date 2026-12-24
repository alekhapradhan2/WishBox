import { loadConfig } from '../config/env.js';
import { AppsScriptClient } from '../sheets/appsScriptClient.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  if (!client.isConfigured()) {
    console.error('GOOGLE_APPS_SCRIPT_URL is not set in .env.');
    process.exit(1);
  }

  console.log('Clearing all tabs and data from your Google Sheet...');
  const res = await client.clearAllSheets();
  if (!res.ok) {
    console.error('❌ Failed to clear sheets:', res.error);
    console.error(
      'Make sure you re-deployed the updated google-apps-script/Code.gs (Deploy -> Manage deployments -> Edit -> New version -> Deploy).'
    );
    process.exit(1);
  }

  if (!res.cleared) {
    console.warn(
      '⚠️ Apps Script did not confirm cleared=true (you may still have the older Code.gs deployment live). Redeploy Code.gs as a New version first.'
    );
    process.exit(1);
  }

  console.log(
    `✅ Cleared Google Sheet cleanly (deleted ${res.deletedTabs ?? 0} extra category tabs; reset "${config.masterSheetName || 'All Shopping Links'}").`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
