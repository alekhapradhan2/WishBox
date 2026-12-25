import dns from 'node:dns';
import { loadConfig } from './config/env.js';
import { AppsScriptClient } from './sheets/appsScriptClient.js';
import { startWhatsAppBot } from './whatsapp/bot.js';

dns.setDefaultResultOrder('ipv4first');

async function main(): Promise<void> {
  const config = loadConfig();
  const sheetsClient = new AppsScriptClient({
    webhookUrl: config.googleAppsScriptUrl,
    secret: config.googleAppsScriptSecret,
    masterSheetName: config.masterSheetName
  });

  console.log('===============================================');
  console.log(' WhatsApp Shopping Links -> Google Sheets Bot  ');
  console.log('===============================================');
  console.log(
    `AI Categorizer : ${
      config.geminiApiKey ? `Gemini (${config.geminiModel}) + Keyword Fallback` : 'Keyword & Store Rules'
    }`
  );
  const providers = [
    config.scraperApiKey ? 'ScraperAPI' : '',
    config.zenRowsApiKey ? 'ZenRows' : '',
    config.scrapingAntApiKey ? 'ScrapingAnt' : ''
  ].filter(Boolean);
  console.log(
    `Scraping APIs  : ${providers.length ? providers.join(' -> ') : 'Direct HTTP only'}`
  );
  console.log(`Timezone       : ${config.appTimezone}`);

  if (sheetsClient.isConfigured()) {
    const ping = await sheetsClient.ping();
    if (ping.ok) {
      console.log('Google Sheet   : Connected (Apps Script ping OK)');
    } else {
      console.warn(
        `Google Sheet   : Webhook ping warning (${ping.error}) — links will be backed up locally until fixed.`
      );
    }
  } else {
    console.warn(
      'Google Sheet   : GOOGLE_APPS_SCRIPT_URL not set yet — links will be saved to data/pending-sync.jsonl.'
    );
  }

  await startWhatsAppBot(config, sheetsClient);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
