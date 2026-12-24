/**
 * WhatsApp Shopping Links -> Categorized Google Sheets Webhook
 *
 * Setup / Update:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Replace Code.gs with this entire file and save.
 * 3. Click Deploy -> Manage deployments -> Edit (pencil icon) -> Version: New version -> Deploy.
 *    (Or Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone)
 */

const SHARED_SECRET = ''; // Optional: must match GOOGLE_APPS_SCRIPT_SECRET in .env
const IMAGE_ROW_HEIGHT = 96;
const IMAGE_COL_WIDTH = 130;

const HEADERS = [
  'Date',
  'Time',
  'Shared By',
  'Chat',
  'Category',
  'Product Type',
  'Brand',
  'Store',
  'Price',
  'Image Preview',
  'Product Name',
  'Shopping Link',
  'Image URL',
  'Note',
  'Detection Method'
];

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'whatsapp-shopping-sheets',
    columns: HEADERS.length,
    timestamp: new Date().toISOString()
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);

    if (SHARED_SECRET && payload.secret !== SHARED_SECRET) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid secret' });
    }

    if (payload.action === 'ping') {
      return jsonResponse({ ok: true, message: 'pong' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (payload.action === 'clearAll') {
      const sheets = ss.getSheets();
      let fresh = ss.getSheetByName('All Shopping Links');
      if (!fresh) {
        fresh = ss.insertSheet('All Shopping Links');
      }
      fresh.clear();
      setupSheetHeaders(fresh, 'All Shopping Links');

      let deletedTabs = 0;
      for (let i = 0; i < sheets.length; i++) {
        const s = sheets[i];
        if (s.getSheetId() !== fresh.getSheetId()) {
          ss.deleteSheet(s);
          deletedTabs += 1;
        }
      }

      return jsonResponse({
        ok: true,
        cleared: true,
        deletedTabs: deletedTabs
      });
    }

    if (payload.action === 'listMissingImages') {
      const sheets = ss.getSheets();
      const missingMap = {};
      for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
        const sheet = sheets[sIdx];
        const lastRow = sheet.getLastRow();
        if (lastRow <= 1) continue;
        const linkCol = findColumnIndex(sheet, 'shopping link', 12);
        const imgUrlCol = findColumnIndex(sheet, 'image url', 13);
        if (linkCol <= 0 || imgUrlCol <= 0) continue;

        const values = sheet
          .getRange(2, 1, lastRow - 1, sheet.getLastColumn())
          .getValues();
        for (let r = 0; r < values.length; r++) {
          const url = String(values[r][linkCol - 1] || '').trim();
          const imgUrl = String(values[r][imgUrlCol - 1] || '').trim();
          if (url && !imgUrl) {
            missingMap[url] = true;
          }
        }
      }
      return jsonResponse({
        ok: true,
        urls: Object.keys(missingMap)
      });
    }

    if (payload.action === 'updateImages') {
      const updates = Array.isArray(payload.updates) ? payload.updates : [];
      const urlToImg = {};
      for (let i = 0; i < updates.length; i++) {
        const u = updates[i];
        if (u && u.url && u.imageUrl) {
          urlToImg[String(u.url).trim()] = String(u.imageUrl).trim();
        }
      }

      let updatedRows = 0;
      const sheets = ss.getSheets();
      for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
        const sheet = sheets[sIdx];
        const lastRow = sheet.getLastRow();
        if (lastRow <= 1) continue;

        const linkCol = findColumnIndex(sheet, 'shopping link', 12);
        const previewCol = findColumnIndex(sheet, 'image preview', 10);
        const imgUrlCol = findColumnIndex(sheet, 'image url', 13);
        if (linkCol <= 0 || previewCol <= 0 || imgUrlCol <= 0) continue;

        const values = sheet
          .getRange(2, 1, lastRow - 1, sheet.getLastColumn())
          .getValues();
        for (let r = 0; r < values.length; r++) {
          const rowUrl = String(values[r][linkCol - 1] || '').trim();
          const existingImg = String(values[r][imgUrlCol - 1] || '').trim();
          const newImg = urlToImg[rowUrl];
          if (rowUrl && !existingImg && newImg) {
            const rowNum = r + 2;
            sheet
              .getRange(rowNum, previewCol)
              .setValue('=IMAGE("' + escapeFormulaString(newImg) + '", 1)');
            sheet.getRange(rowNum, imgUrlCol).setValue(newImg);
            sheet.setRowHeight(rowNum, IMAGE_ROW_HEIGHT);
            updatedRows += 1;
          }
        }
      }

      return jsonResponse({
        ok: true,
        updatedRows: updatedRows
      });
    }

    const masterSheetName = payload.masterSheetName
      ? sanitizeSheetName(payload.masterSheetName)
      : '';
    const skipDuplicateUrls = payload.skipDuplicateUrls !== false;

    if (payload.action === 'appendBatch') {
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (items.length === 0) {
        return jsonResponse({ ok: true, inserted: 0, skipped: 0 });
      }

      const byCategory = {};
      const validItems = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || !item.url) continue;
        validItems.push(item);
        const tabName = sanitizeSheetName(item.category || 'Other Shopping');
        if (!byCategory[tabName]) byCategory[tabName] = [];
        byCategory[tabName].push(item);
      }

      let inserted = 0;
      let skipped = 0;
      const tabNames = Object.keys(byCategory);
      for (let i = 0; i < tabNames.length; i++) {
        const tabName = tabNames[i];
        const res = appendBatchToTab(
          ss,
          tabName,
          byCategory[tabName],
          skipDuplicateUrls
        );
        inserted += res.inserted;
        skipped += res.skipped;
      }

      if (masterSheetName) {
        appendBatchToTab(ss, masterSheetName, validItems, skipDuplicateUrls);
      }

      return jsonResponse({
        ok: true,
        inserted: inserted,
        skipped: skipped
      });
    }

    const item = payload.item;
    if (!item || !item.url) {
      return jsonResponse({ ok: false, error: 'Missing item.url in payload' });
    }

    const categorySheetName = sanitizeSheetName(item.category || 'Other Shopping');
    const categoryResult = appendBatchToTab(
      ss,
      categorySheetName,
      [item],
      skipDuplicateUrls
    );

    let masterResult = null;
    if (masterSheetName && masterSheetName !== categorySheetName) {
      masterResult = appendBatchToTab(
        ss,
        masterSheetName,
        [item],
        skipDuplicateUrls
      );
    }

    return jsonResponse({
      ok: true,
      categorySheet: categorySheetName,
      categoryRow: categoryResult.lastRow,
      duplicateSkipped: categoryResult.skipped > 0,
      masterSheet: masterSheetName || null,
      masterRow: masterResult ? masterResult.lastRow : null
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  } finally {
    lock.releaseLock();
  }
}

function appendBatchToTab(ss, sheetName, items, skipDuplicateUrls) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    setupSheetHeaders(sheet, sheetName);
  } else if (sheet.getLastRow() === 0) {
    setupSheetHeaders(sheet, sheetName);
  }

  const existingKeySet = {};
  let existingLastRow = sheet.getLastRow();
  const linkColIndex = findColumnIndex(sheet, 'shopping link', 12);
  const nameColIndex = findColumnIndex(sheet, 'product name', 11);
  const noteColIndex = findColumnIndex(sheet, 'note', 14);

  if (skipDuplicateUrls && existingLastRow > 1 && linkColIndex > 0) {
    const existingData = sheet
      .getRange(2, 1, existingLastRow - 1, sheet.getLastColumn())
      .getValues();
    for (let i = 0; i < existingData.length; i++) {
      const row = existingData[i];
      const existingUrl = String(row[linkColIndex - 1] || '').trim();
      const existingName = nameColIndex > 0 ? String(row[nameColIndex - 1] || '').trim() : '';
      const existingNote = noteColIndex > 0 ? String(row[noteColIndex - 1] || '').trim() : '';
      if (existingUrl) {
        const key = buildDedupKey(existingUrl, existingName, existingNote);
        existingKeySet[key] = i + 2;
      }
    }
  }

  const rowsToWrite = [];
  const rowHasImage = [];
  let skipped = 0;
  let duplicateRowRef = existingLastRow;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const cleanUrl = String(item.url || '').trim();
    if (!cleanUrl) continue;

    const dedupKey = buildDedupKey(
      cleanUrl,
      item.productName || 'Untitled Product',
      item.note || ''
    );

    if (skipDuplicateUrls && existingKeySet[dedupKey]) {
      skipped += 1;
      duplicateRowRef = existingKeySet[dedupKey];
      continue;
    }

    if (skipDuplicateUrls) {
      existingKeySet[dedupKey] = existingLastRow + rowsToWrite.length + 1;
    }

    item.imageUrl = resolveItemImageUrl(item);

    const imageFormula = item.imageUrl
      ? '=IMAGE("' + escapeFormulaString(item.imageUrl) + '", 1)'
      : '';

    rowsToWrite.push([
      item.date || '',
      item.time || '',
      item.sharedBy || '',
      item.chatName || '',
      item.category || 'Other Shopping',
      item.productType || '',
      item.brand || '',
      item.store || item.storeOrBrand || '',
      item.price || '',
      imageFormula,
      item.productName || 'Untitled Product',
      cleanUrl,
      item.imageUrl || '',
      item.note || '',
      item.detectionMethod || ''
    ]);
    rowHasImage.push(Boolean(item.imageUrl));
  }

  if (rowsToWrite.length === 0) {
    return { inserted: 0, skipped: skipped, lastRow: duplicateRowRef };
  }

  const startRow = existingLastRow + 1;
  const range = sheet.getRange(startRow, 1, rowsToWrite.length, HEADERS.length);
  range.setValues(rowsToWrite);
  range.setVerticalAlignment('middle');
  range.setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);

  const backgrounds = [];
  for (let i = 0; i < rowsToWrite.length; i++) {
    const rNum = startRow + i;
    const bg = rNum % 2 === 0 ? '#fdf8fa' : '#ffffff';
    const rowBgs = [];
    for (let c = 0; c < HEADERS.length; c++) {
      rowBgs.push(bg);
    }
    backgrounds.push(rowBgs);

    if (rowHasImage[i]) {
      sheet.setRowHeight(rNum, IMAGE_ROW_HEIGHT);
    } else {
      sheet.setRowHeight(rNum, 38);
    }
  }
  range.setBackgrounds(backgrounds);

  return {
    inserted: rowsToWrite.length,
    skipped: skipped,
    lastRow: startRow + rowsToWrite.length - 1
  };
}

function buildDedupKey(url, productName, note) {
  const cleanUrl = String(url || '').trim();
  const isGenericOneLink = cleanUrl.indexOf('onelink_id=') !== -1;
  if (isGenericOneLink) {
    return cleanUrl + '|' + String(productName || '').trim() + '|' + String(note || '').trim();
  }
  return cleanUrl + '|' + String(note || '').trim();
}

function findColumnIndex(sheet, targetHeaderLower, fallbackIndex) {
  const lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return fallbackIndex;
  const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (let i = 0; i < headerRow.length; i++) {
    if (String(headerRow[i] || '').trim().toLowerCase() === targetHeaderLower) {
      return i + 1;
    }
  }
  return -1;
}

function setupSheetHeaders(sheet, sheetName) {
  const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange.setFontWeight('bold');
  headerRange.setFontColor('#ffffff');
  headerRange.setBackground(
    sheetName === 'All Shopping Links' ? '#2c1e2e' : '#6b2146'
  );
  headerRange.setVerticalAlignment('middle');
  headerRange.setHorizontalAlignment('left');
  sheet.setRowHeight(1, 36);
  sheet.setFrozenRows(1);

  const widths = [
    105, // Date
    90,  // Time
    130, // Shared By
    145, // Chat
    165, // Category
    140, // Product Type
    130, // Brand
    115, // Store
    95,  // Price
    IMAGE_COL_WIDTH, // Image Preview
    260, // Product Name
    280, // Shopping Link
    220, // Image URL
    200, // Note
    155  // Detection Method
  ];

  for (let i = 0; i < widths.length; i++) {
    sheet.setColumnWidth(i + 1, widths[i]);
  }
}

function sanitizeSheetName(name) {
  const cleaned = String(name || 'Other Shopping')
    .replace(/[:\\/?*\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Other Shopping').slice(0, 95);
}

function resolveItemImageUrl(item) {
  if (item.imageUrl) {
    return item.imageUrl;
  }
  if (!item.thumbnailBase64) {
    return '';
  }

  try {
    const folderName = 'WishBox Product Thumbnails';
    const folders = DriveApp.getFoldersByName(folderName);
    const folder = folders.hasNext()
      ? folders.next()
      : DriveApp.createFolder(folderName);

    const bytes = Utilities.base64Decode(item.thumbnailBase64);
    const safeTitle = String(item.productName || 'product')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const fileName = safeTitle + '_' + new Date().getTime() + '.jpg';
    const blob = Utilities.newBlob(bytes, 'image/jpeg', fileName);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return 'https://lh3.googleusercontent.com/d/' + file.getId();
  } catch (e) {
    return '';
  }
}

function escapeFormulaString(value) {
  return String(value).replace(/"/g, '""');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
