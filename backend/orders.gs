/**
 * BADH Orders — receives website orders and saves them to Google Sheets + Drive.
 * Belal Abouzeina Design House. Full setup notes: backend/README.md
 *
 * LIVE: Apps Script project "BADH Orders", one active deployment of type "Web app"
 * (currently untitled), Execute as: Me, Who has access: Anyone. Its URL is the orderEndpoint
 * in design/assets/contact.js. (An archived "Library" deployment named "BADH orders" is unused.)
 *
 * TO UPDATE THIS CODE (the website URL must never change):
 *   1. Replace all of Code.gs with this file and Save.
 *   2. If Google asks for a new permission, run "setup" once and approve it (safe to re-run).
 *   3. Deploy → Manage deployments → select the active WEB APP deployment (not the archived
 *      Library one) → pencil (Edit) → Version: New version → Deploy.
 *   Never use "New deployment": it creates a different URL and the website would stop sending orders.
 *
 * FIRST-TIME SETUP (already done; only for a brand-new account):
 *   setup → Deploy → New deployment → Web app (Me / Anyone) → put the URL in contact.js;
 *   setupAdmin once → back-office key; Services (+) → "Google Analytics Data API" → Add.
 *
 * BACK-OFFICE KEY: stored in Project Settings → Script Properties → ADMIN_KEY (40 characters).
 *   To copy it: Project Settings → Script Properties → "Edit script properties" → select the value.
 *   Running setupAdmin again creates a NEW key and disconnects every device until it is re-entered.
 */

const GA4_PROPERTY_ID = '566314798';

// Prices are re-checked against the website's own price list. Only these sites are trusted.
const SITES = ['https://belalabouzeina.pages.dev', 'https://polish.belalabouzeina.pages.dev'];
const TZ = 'Africa/Cairo';
const MAX_ORDERS_PER_HOUR = 30, MAX_ORDERS_PER_DAY = 150;

const SHEET_NAME = 'BADH Orders';
const FOLDER_NAME = 'BADH Orders — files';
const STATUSES = ['New', 'Payment confirmed', 'In progress', 'Delivered', 'Balance paid', 'Cancelled'];
const HEADERS = ['Received', 'Order no.', 'Type', 'Item', 'Area / measurement', 'Total (EGP)', 'Paid now (EGP)',
  'Balance (EGP)', 'Name', 'Phone', 'Location', 'Design order ref', 'Notes', 'Payment screenshot', 'Plans / photos',
  'Status', 'Language', 'Price check', 'Email'];
const BRAND = 'Belal Abouzeina Design House';
const WHATSAPP = '201039220222', INSTAPAY = '01159337911';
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

/** Run once to create (or replace) the back-office key. Copy it from the log. */
function setupAdmin() {
  const key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEY', key);
  Logger.log('Back-office key (keep it private): ' + key);
}

function isAdmin(k) {
  const key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  return !!key && typeof k === 'string' && k.length === key.length && k === key;
}

/** Back-office requests: {action, key, ...} sent as text/plain POST. */
function admin(d) {
  if (!isAdmin(d.key)) return json({ ok: false, error: 'key' });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SHEET_ID')) setup();
  const sh = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheets()[0];
  if (d.action === 'orders') {
    const values = sh.getDataRange().getValues();
    const head = values.shift() || [];
    const orders = values.map(function (r, i) {
      const o = { row: i + 2 };
      head.forEach(function (h, j) { o[h] = r[j] instanceof Date ? r[j].toISOString() : r[j]; });
      return o;
    });
    return json({ ok: true, orders: orders, sheetUrl: SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl() });
  }
  if (d.action === 'status') {
    if (STATUSES.indexOf(d.status) < 0) return json({ ok: false, error: 'status' });
    const row = Number(d.row);
    const col = HEADERS.indexOf('Status') + 1;
    if (!(row >= 2 && row <= sh.getLastRow())) return json({ ok: false, error: 'row' });
    if (String(sh.getRange(row, 2).getValue()) !== String(d.id)) return json({ ok: false, error: 'changed' });
    sh.getRange(row, col).setValue(d.status);
    return json({ ok: true });
  }
  if (d.action === 'stats') return json(stats(Number(d.days) || 30));
  return json({ ok: false, error: 'action' });
}

/** Google Analytics numbers for the back office (cached 10 minutes). */
function stats(days) {
  days = Math.min(Math.max(days, 1), 365);
  if (!GA4_PROPERTY_ID) return { ok: true, connected: false };
  if (typeof AnalyticsData === 'undefined') return { ok: true, connected: false, error: 'service' };
  const cache = CacheService.getScriptCache(), ck = 'stats' + days;
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const prop = 'properties/' + GA4_PROPERTY_ID;
  const range = [{ startDate: days + 'daysAgo', endDate: 'today' }];
  function run(dims, mets, limit, orderBys) {
    const r = AnalyticsData.Properties.runReport({ dateRanges: range, dimensions: dims.map(function (n) { return { name: n }; }),
      metrics: mets.map(function (n) { return { name: n }; }), limit: limit || 50, orderBys: orderBys || [] }, prop);
    return (r.rows || []).map(function (x) {
      return (x.dimensionValues || []).map(function (v) { return v.value; })
        .concat((x.metricValues || []).map(function (v) { return Number(v.value); }));
    });
  }
  const byMetric = function (m) { return [{ metric: { metricName: m }, desc: true }]; };
  let live = 0;
  try { const rt = AnalyticsData.Properties.runRealtimeReport({ metrics: [{ name: 'activeUsers' }] }, prop);
    live = rt.rows && rt.rows[0] ? Number(rt.rows[0].metricValues[0].value) : 0; } catch (_) {}
  const out = { ok: true, connected: true, days: days, live: live,
    totals: run([], ['activeUsers', 'newUsers', 'sessions', 'screenPageViews', 'averageSessionDuration', 'engagementRate'])[0] || [],
    byDay: run(['date'], ['activeUsers', 'sessions'], 400, [{ dimension: { dimensionName: 'date' } }]),
    byHour: run(['hour'], ['activeUsers'], 24, [{ dimension: { dimensionName: 'hour' } }]),
    bySource: run(['sessionSource'], ['sessions'], 10, byMetric('sessions')),
    byCity: run(['country', 'city'], ['activeUsers'], 12, byMetric('activeUsers')),
    byDevice: run(['deviceCategory'], ['activeUsers'], 5, byMetric('activeUsers')),
    events: run(['eventName'], ['eventCount'], 50, byMetric('eventCount')) };
  cache.put(ck, JSON.stringify(out), 600);
  return out;
}

function doGet() {
  return json({ ok: true, service: 'BADH Orders' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.action) return admin(d);
    if (d.website) return json({ ok: true }); // spam trap: humans never fill this hidden field
    const err = validate(d);
    if (err) return json({ ok: false, error: err });
    if (!underLimit()) return json({ ok: false, error: 'busy' });

    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty('SHEET_ID')) setup();
    const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
    const root = DriveApp.getFolderById(props.getProperty('FOLDER_ID'));
    const check = priceCheck(d);

    // Decode every file first, so a bad file never leaves an empty folder behind.
    const blobs = (d.files || []).map(function (f, i) {
      const name = (f.role === 'payment' ? 'payment-' : 'plan-' + i + '-') + clean(f.name, 60).replace(/[\\/]/g, '_');
      return { role: f.role, blob: Utilities.newBlob(Utilities.base64Decode(f.data), f.type, name) };
    });

    lock.waitLock(20000);
    const sh = ss.getSheets()[0];
    ensureHeaders(sh);
    let id = clean(d.id, 20);
    if (sh.createTextFinder(id).matchEntireCell(true).findNext()) id = id + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    let shotUrl = '', planUrls = [];
    if (blobs.length) {
      const folder = root.createFolder(id + ' · ' + clean(d.name, 40));
      blobs.forEach(function (b) { const url = folder.createFile(b.blob).getUrl(); if (b.role === 'payment') shotUrl = url; else planUrls.push(url); });
    }
    const row = [new Date(), id, clean(d.type, 20), clean(d.item, 80), clean(d.area, 80), num(d.total), num(d.due),
      num(d.total) - num(d.due), clean(d.name, 80), clean(d.phone, 30), clean(d.location, 120), clean(d.ref, 30),
      clean(d.notes, 1000), shotUrl, planUrls.join('\n'), 'New', clean(d.lang, 5), check, clean(d.email, 120).toLowerCase()];
    sh.appendRow(row.map(safe));
    const r = sh.getLastRow();
    sh.getRange(r, HEADERS.indexOf('Status') + 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
    lock.releaseLock();

    try { confirmToCustomer(d, id); } catch (_) {}                    // automatic confirmation to the customer
    try { notify(d, id, shotUrl, planUrls, ss.getUrl(), check); } catch (_) {} // a full email quota must never fail the order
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
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(String(d.email || '').trim()) || String(d.email).length > 120) return 'email';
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
  if (files.some(function (f) { return f.role !== 'payment' && f.role !== 'plan'; })) return 'files';
  if (num(d.due) > num(d.total)) return 'amount';
  return '';
}

function notify(d, id, shotUrl, planUrls, sheetUrl, check) {
  const lines = [
    /^OK/.test(check || 'OK') ? '' : '⚠️ ' + check,
    'New ' + (d.type === 'execution' ? 'execution request' : 'order') + ': ' + id,
    'Item: ' + clean(d.item, 80),
    d.area ? 'Area / measurement: ' + clean(d.area, 80) : '',
    d.type !== 'execution' ? 'Total: ' + num(d.total) + ' EGP · Paid now: ' + num(d.due) + ' EGP' : '',
    'Name: ' + clean(d.name, 80),
    'Phone: ' + clean(d.phone, 30),
    'Email: ' + clean(d.email, 120),
    d.location ? 'Location: ' + clean(d.location, 120) : '',
    d.ref ? 'Design order: ' + clean(d.ref, 30) : '',
    d.notes ? 'Notes: ' + clean(d.notes, 1000) : '',
    shotUrl ? 'Payment screenshot: ' + shotUrl : '',
    planUrls.length ? 'Plans / photos:\n' + planUrls.join('\n') : '',
    '',
    'All orders: ' + sheetUrl
  ].filter(String);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
    (/^OK/.test(check || 'OK') ? '' : '⚠️ CHECK PRICE · ') + 'BADH ' + (d.type === 'execution' ? 'request ' : 'order ') + id + ' · ' + clean(d.item, 60), lines.join('\n'));
}

/** Automatic order confirmation to the customer, in their language. Only trusted text is used
 *  (no customer notes), so the form can't be abused to send someone else a message from your Gmail. */
function confirmToCustomer(d, id) {
  if (MailApp.getRemainingDailyQuota() < 1) return;
  const ar = d.lang === 'ar', ex = d.type === 'execution';
  const name = clean(d.name, 40).replace(/[^\p{L}\p{M} '-]/gu, '').trim();       // letters only: no links in a name
  const egp = function (n) { return num(n).toLocaleString('en-US') + (ar ? ' ج.م' : ' EGP'); };
  let item = clean(d.item, 80);
  if (ar) { try { const code = item.split(' · ')[0], c = catalogFor(d), all = [].concat(c.packages || [], c.perMeter || [], c.execution || []);
    const x = all.filter(function (y) { return y.code === code; })[0]; if (x && x.name && x.name.ar) item = code + ' · ' + x.name.ar + (/\(-\d+%\)$/.test(item) ? ' ' + item.match(/\(-\d+%\)$/)[0] : ''); } catch (_) {} }
  item = item.replace(/[^\p{L}\p{M}\p{N} ·+()%&-]/gu, '').trim(); // no dots, slashes or @: nothing a mail app turns into a link
  const T = ar ? {
    subj: (ex ? 'استلمنا طلب المعاينة ' : 'استلمنا طلبك ') + id + ' · ' + 'بلال أبوزينة ديزاين هاوس',
    hi: 'أهلاً' + (name ? ' ' + name : '') + '،', got: ex ? 'شكراً، استلمنا طلب التنفيذ.' : 'شكراً، استلمنا طلبك.',
    no: 'رقم الطلب', it: 'البند', total: 'الإجمالي', paid: 'المدفوع (العربون)', bal: 'الباقي عند التسليم',
    next: ex ? 'هنكلمك خلال ٢٤ ساعة نحدد ميعاد المعاينة.' : 'هنراجع صورة التحويل ونأكد الدفع على واتساب خلال ٢٤ ساعة. لو عندك مخطط أو صور للمكان ابعتها على واتساب برقم الطلب.',
    q: 'أي سؤال؟ ردّ على الإيميل ده أو كلمنا واتساب:', dir: 'rtl'
  } : {
    subj: (ex ? 'We received your request ' : 'We received your order ') + id + ' · ' + BRAND,
    hi: 'Hello' + (name ? ' ' + name : '') + ',', got: ex ? 'Thank you, we received your execution request.' : 'Thank you, we received your order.',
    no: 'Order no.', it: 'Item', total: 'Total', paid: 'Paid now (deposit)', bal: 'Balance on delivery',
    next: ex ? 'We will call you within 24 hours to book the site visit.' : 'We will check your payment screenshot and confirm on WhatsApp within 24 hours. If you have a floor plan or photos of the space, send them on WhatsApp with your order number.',
    q: 'Questions? Reply to this email or message us on WhatsApp:', dir: 'ltr'
  };
  const rows = [[T.no, id], [T.it, item]].concat(ex ? [] : [[T.total, egp(d.total)], [T.paid, egp(d.due)], [T.bal, egp(num(d.total) - num(d.due))]]);
  const esc = function (x) { return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const html = '<div dir="' + T.dir + '" style="font-family:Arial,Helvetica,sans-serif;color:#191714;max-width:560px;margin:0 auto;border:1.5px solid #191714;padding:24px;background:#efeae1">' +
    '<div style="font-weight:900;letter-spacing:.04em;border:1.5px solid #191714;display:inline-block;padding:2px 6px;font-size:13px">BADH</div>' +
    '<p style="margin:18px 0 4px;font-size:16px">' + esc(T.hi) + '</p><p style="margin:0 0 16px;font-size:18px;font-weight:bold">' + esc(T.got) + '</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:15px">' + rows.map(function (r) {
      return '<tr><td style="padding:8px 0;border-bottom:1px solid #d8d1c4;color:#55504a">' + esc(r[0]) + '</td><td style="padding:8px 0;border-bottom:1px solid #d8d1c4;text-align:' + (ar ? 'left' : 'right') + ';font-weight:bold"><bdi>' + esc(r[1]) + '</bdi></td></tr>';
    }).join('') + '</table>' +
    '<p style="margin:18px 0;font-size:15px;line-height:1.5">' + esc(T.next) + '</p>' +
    '<p style="margin:0;font-size:14px;color:#55504a">' + esc(T.q) + ' <a href="https://wa.me/' + WHATSAPP + '" style="color:#167d43;font-weight:bold" dir="ltr">+' + WHATSAPP + '</a></p>' +
    '<p style="margin:20px 0 0;font-size:12px;color:#55504a">' + esc(BRAND) + ' · <a href="https://belalabouzeina.pages.dev" style="color:#55504a">belalabouzeina.pages.dev</a></p></div>';
  const text = [T.hi, T.got, ''].concat(rows.map(function (r) { return r[0] + ': ' + r[1]; })).concat(['', T.next, '', T.q + ' +' + WHATSAPP, BRAND]).join('\n');
  MailApp.sendEmail({ to: String(d.email).trim(), subject: T.subj, body: text, htmlBody: html, name: BRAND,
    replyTo: Session.getEffectiveUser().getEmail() });
}

function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function num(v) { const n = Number(v); return isFinite(n) && n >= 0 ? Math.round(n) : 0; }
/** Store text exactly as typed: keeps phone numbers' leading 0, stops formulas (= + - @) and
 *  automatic number/date conversion. Web links stay as they are so they remain clickable. */
function safe(v) { return typeof v === 'string' && v !== '' && !/^https:\/\//.test(v) ? "'" + v : v; }

function ensureHeaders(sh) {
  const n = sh.getLastColumn();
  if (n < HEADERS.length) sh.getRange(1, n + 1, 1, HEADERS.length - n).setValues([HEADERS.slice(n)]).setFontWeight('bold').setBackground('#efeae1');
}

/** At most MAX_ORDERS_PER_HOUR / _PER_DAY orders, so a bot cannot flood the sheet, Drive or email. */
function underLimit() {
  const c = CacheService.getScriptCache(), now = new Date();
  const h = 'n-h-' + Utilities.formatDate(now, TZ, 'yyyyMMddHH'), dk = 'n-d-' + Utilities.formatDate(now, TZ, 'yyyyMMdd');
  const nh = Number(c.get(h) || 0), nd = Number(c.get(dk) || 0);
  if (nh >= MAX_ORDERS_PER_HOUR || nd >= MAX_ORDERS_PER_DAY) return false;
  c.put(h, String(nh + 1), 3700); c.put(dk, String(nd + 1), 21600 * 4);
  return true;
}

/** The website's own price list (cached 5 minutes). */
function catalogFor(d) {
  const site = SITES.indexOf(d.site) >= 0 ? d.site : SITES[0];
  const cache = CacheService.getScriptCache(), ck = 'cat:' + site;
  let txt = cache.get(ck);
  if (!txt) { txt = UrlFetchApp.fetch(site + '/data/catalog.json', { muteHttpExceptions: true }).getContentText(); if (txt.length < 90000) cache.put(ck, txt, 300); }
  return JSON.parse(txt);
}

/** Recalculate the price from the website's price list and compare with what the order says. */
function priceCheck(d) {
  if (d.type === 'execution') return 'OK (no payment)';
  try {
    const cat = catalogFor(d), today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    const sale = cat.sale || {}, saleOn = sale.percent > 0 && (!sale.ends || today <= sale.ends);
    const eff = function (x, base) { if (x.offer > 0 && x.offer < base) return x.offer; return saleOn ? Math.round(base * (1 - sale.percent / 100)) : base; };
    const code = String(d.item || '').split(' · ')[0];
    let total;
    if (d.type === 'design') {
      const p = (cat.packages || []).filter(function (x) { return x.code === code; })[0];
      if (!p) return 'CHECK: design ' + code + ' not in price list';
      const size = parseFloat((String(d.area || '').match(/Size ([\d.]+)/) || [])[1]) || 0;
      const over = p.limit && size > p.limit.max ? Math.ceil(size - p.limit.max - 1e-9) : 0;
      total = eff(p, p.price) + over * (p.extraRate || 0) + (/^Site measurement/.test(d.area || '') ? (cat.measureFee || 0) : 0);
    } else {
      const m = (cat.perMeter || []).filter(function (x) { return x.code === code; })[0];
      if (!m) return 'CHECK: service ' + code + ' not in price list';
      const area = Math.max(parseFloat(String(d.area || '').replace(/,/g, '')) || 0, m.min || 0);
      total = Math.round(area * eff(m, m.rate));
    }
    const due = Math.round(total * (cat.deposit || 1));
    if (num(d.total) === total && Math.abs(num(d.due) - due) <= 1) return 'OK';
    return 'CHECK: expected total ' + total + ', deposit ' + due + ' EGP — order says ' + num(d.total) + ' / ' + num(d.due);
  } catch (x) {
    return 'Not checked (price list unavailable)';
  }
}
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
