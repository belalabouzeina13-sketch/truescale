/**
 * BADH Orders — receives website orders and saves them to Google Sheets + Drive.
 * Belal Abouzeina Design House
 *
 * SETUP (once, about 5 minutes):
 *   1. Open https://script.google.com  →  New project.
 *   2. Delete the sample code, paste this whole file, click Save.
 *   3. In the function list at the top choose "setup", click Run, and allow the permissions.
 *      This creates the "BADH Orders" sheet and Drive folder in your account.
 *   4. Deploy → New deployment → type "Web app".
 *        Execute as: Me      Who has access: Anyone
 *      Click Deploy and copy the "Web app URL" (ends with /exec).
 *   5. Send that URL to be added to the website (design/assets/contact.js → orderEndpoint).
 *
 * After any change to this code: Deploy → Manage deployments → Edit → Version: New version → Deploy
 * (the URL stays the same).
 */

const SHEET_NAME = 'BADH Orders';
const FOLDER_NAME = 'BADH Orders — files';
const STATUSES = ['New', 'Payment confirmed', 'In progress', 'Delivered', 'Balance paid', 'Cancelled'];
const HEADERS = ['Received', 'Order no.', 'Type', 'Item', 'Area / measurement', 'Total (EGP)', 'Paid now (EGP)',
  'Balance (EGP)', 'Name', 'Phone', 'Location', 'Design order ref', 'Notes', 'Payment screenshot', 'Plans / photos',
  'Status', 'Language'];
const MAX_FILES = 5;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;

/** Run once from the editor to create the sheet and folder and grant permissions. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = props.getProperty('SHEET_ID') && SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  if (!ss) {
    ss = SpreadsheetApp.create(SHEET_NAME);
    props.setProperty('SHEET_ID', ss.getId());
  }
  const sh = ss.getSheets()[0];
  sh.setName('Orders');
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#efeae1');
    sh.setColumnWidths(1, HEADERS.length, 140);
  }
  if (!props.getProperty('FOLDER_ID')) {
    props.setProperty('FOLDER_ID', DriveApp.createFolder(FOLDER_NAME).getId());
  }
  MailApp.getRemainingDailyQuota(); // asks for the email permission now
  Logger.log('Sheet: ' + ss.getUrl());
  Logger.log('Folder: ' + DriveApp.getFolderById(props.getProperty('FOLDER_ID')).getUrl());
}

function doGet() {
  return json({ ok: true, service: 'BADH Orders' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.website) return json({ ok: true }); // spam trap: humans never fill this hidden field
    const err = validate(d);
    if (err) return json({ ok: false, error: err });

    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty('SHEET_ID')) setup();
    const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
    const root = DriveApp.getFolderById(props.getProperty('FOLDER_ID'));

    const id = clean(d.id, 20);
    const files = d.files || [];
    let shotUrl = '', planUrls = [];
    if (files.length) {
      const folder = root.createFolder(id + ' · ' + clean(d.name, 40));
      files.forEach(function (f, i) {
        const bytes = Utilities.base64Decode(f.data);
        const name = (f.role === 'payment' ? 'payment-' : 'plan-' + i + '-') + clean(f.name, 60).replace(/[\\/]/g, '_');
        const file = folder.createFile(Utilities.newBlob(bytes, f.type, name));
        if (f.role === 'payment') shotUrl = file.getUrl(); else planUrls.push(file.getUrl());
      });
    }

    lock.waitLock(20000);
    const sh = ss.getSheets()[0];
    const row = [new Date(), id, clean(d.type, 20), clean(d.item, 80), clean(d.area, 80), num(d.total), num(d.due),
      num(d.total) - num(d.due), clean(d.name, 80), clean(d.phone, 30), clean(d.location, 120), clean(d.ref, 30),
      clean(d.notes, 1000), shotUrl, planUrls.join('\n'), 'New', clean(d.lang, 5)];
    sh.appendRow(row.map(safe));
    const r = sh.getLastRow();
    sh.getRange(r, HEADERS.indexOf('Status') + 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
    lock.releaseLock();

    notify(d, id, shotUrl, planUrls, ss.getUrl());
    return json({ ok: true, id: id });
  } catch (x) {
    return json({ ok: false, error: 'server' });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function validate(d) {
  if (!/^BADH-[A-Z0-9]{4,10}$/.test(d.id || '')) return 'id';
  if (['design', 'area', 'execution'].indexOf(d.type) < 0) return 'type';
  if (!clean(d.name, 80) || String(d.phone || '').replace(/\D/g, '').length < 8) return 'contact';
  const files = d.files || [];
  if (!Array.isArray(files) || files.length > MAX_FILES) return 'files';
  let total = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f || !ALLOWED_TYPES.test(f.type || '') || typeof f.data !== 'string') return 'file-type';
    const bytes = Math.floor(f.data.length * 3 / 4);
    if (bytes > MAX_FILE_BYTES) return 'file-size';
    total += bytes;
  }
  if (total > MAX_TOTAL_BYTES) return 'file-size';
  if (d.type !== 'execution' && !files.some(function (f) { return f.role === 'payment'; })) return 'payment';
  return '';
}

function notify(d, id, shotUrl, planUrls, sheetUrl) {
  const lines = [
    'New ' + (d.type === 'execution' ? 'execution request' : 'order') + ': ' + id,
    'Item: ' + clean(d.item, 80),
    d.area ? 'Area / measurement: ' + clean(d.area, 80) : '',
    d.type !== 'execution' ? 'Total: ' + num(d.total) + ' EGP · Paid now: ' + num(d.due) + ' EGP' : '',
    'Name: ' + clean(d.name, 80),
    'Phone: ' + clean(d.phone, 30),
    d.location ? 'Location: ' + clean(d.location, 120) : '',
    d.ref ? 'Design order: ' + clean(d.ref, 30) : '',
    d.notes ? 'Notes: ' + clean(d.notes, 1000) : '',
    shotUrl ? 'Payment screenshot: ' + shotUrl : '',
    planUrls.length ? 'Plans / photos:\n' + planUrls.join('\n') : '',
    '',
    'All orders: ' + sheetUrl
  ].filter(String);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
    'BADH ' + (d.type === 'execution' ? 'request ' : 'order ') + id + ' · ' + clean(d.item, 60), lines.join('\n'));
}

function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function num(v) { const n = Number(v); return isFinite(n) && n >= 0 ? Math.round(n) : 0; }
/** Stop text that starts with = + - @ from being run as a spreadsheet formula. */
function safe(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
