# WhatsApp Shopping Links → Categorized Google Sheets

Automatically capture shopping links shared across your WhatsApp groups (`Myntra`, `Meesho`, `Oyela`, `Order to ve place`, `ajio`), extract the **Brand**, **Store**, **Product Type**, **Price**, and **Product Image**, and organize them into **outfit-type and product-category Google Sheets tabs**.

---

## Sheet Columns & Segregated Tabs

Every sheet tab includes:
`Date` | `Time` | `Shared By` | `Chat` | `Category` | `Product Type` | `Brand` | `Store` | `Price` | `Image Preview` (`=IMAGE(...)`) | `Product Name` | `Shopping Link` | `Image URL` | `Note` | `Detection Method`

Links are automatically routed into dedicated tabs:
- **Ethnic & Outfit Sub-categories:** `Kurtas & Suits`, `Lehengas`, `Sarees`, `Dresses & Gowns`, `Tops, Tees & Shirts`, `Jeans, Trousers & Skirts`
- **Lifestyle & More:** `Footwear`, `Jewelry & Accessories`, `Skincare & Beauty`, `Bags & Wallets`, `Home & Decor`, `Electronics & Gadgets`, `Gifts & Flowers`, `Books & Stationery`, `Other Shopping`
- **Master Tab:** `All Shopping Links`

---

## Updating Google Apps Script (`Code.gs`)

Whenever `google-apps-script/Code.gs` is updated:
1. Open your Google Sheet → **Extensions → Apps Script**.
2. Paste the full contents of [`google-apps-script/Code.gs`](./google-apps-script/Code.gs) and save.
3. Click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**.

---

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Listen for live WhatsApp shopping links and save automatically |
| `npm run chats` | List discovered WhatsApp group names and JIDs |
| `npm run test:link -- "<url>" --dry-run` | Preview extraction + Brand/Category classification for a link |
| `npm run history:scan` | Scan historical messages in your allowed groups and stage them locally in `data/historical-links-staged.json` (**does NOT write to Google Sheets**) |
| `npm run history:push -- --preview --limit=10` | Preview classification on the first 10 staged historical links |
| `npm run history:push` | Push staged historical links in batches of 25 after confirmation |
| `npm run replay` | Push any failed/queued live links from `data/pending-sync.jsonl` |
| `npm run build && npm run test:unit` | Compile TypeScript and run unit tests |

---

## Backfilling Thousands of Existing Group Links (Safe 2-Step Workflow)

1. **Stage locally first (safe, zero writes to Google Sheets):**
   ```powershell
   npm run history:scan
   ```
   *(If you previously paired WhatsApp without full history sync, delete `auth_info_baileys/` once before scanning so WhatsApp sends older history.)*
2. **Preview a sample before pushing:**
   ```powershell
   npm run history:push -- --preview --limit=10
   ```
3. **Push to Google Sheets once approved:**
   ```powershell
   npm run history:push
   ```
   Progress is checkpointed in `data/historical-pushed-keys.json`, so if interrupted it resumes cleanly without re-pushing already synced batches.
