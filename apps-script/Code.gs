/**
 * Trading journal: saves and reads entries in this Google Sheet.
 *
 * Every request must carry a Google sign-in pass (ID token). The script asks
 * Google whether the pass is real and stops unless it belongs to ALLOWED_EMAIL.
 *
 * Script properties (Project Settings > Script properties):
 *   ALLOWED_EMAIL  the only account that may use the journal (setup fills it in)
 *   CLIENT_ID      the sign-in ID from Google Cloud Console
 */

var TIME_ZONE = 'Asia/Kolkata';
var DAYS_TO_LOAD = 120;
var RESULTS = ['Good profit', 'Good loss', 'Bad profit', 'Bad loss'];

var TABS = {
  TradeLog: [
    'Entry ID', 'Saved at', 'Trade date', 'Trade time', 'Result',
    'Before: feeling', 'Before: went well', 'Before: went wrong',
    'In trade: feeling', 'In trade: went well', 'In trade: went wrong',
    'After: feeling', 'After: went well', 'After: went wrong',
    'Strength', 'What I said', 'Speak or Log'
  ],
  DayLog: ['Date', 'Day profit or loss', 'Saved at'],
  Rules: ['Week starting', 'My rule', 'Saved at']
};

/** Run this once from the editor. It is safe to run again: it never clears data. */
function setup() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (name) {
    var headers = TABS[name];
    var sheet = book.getSheetByName(name) || book.insertSheet(name);
    var range = sheet.getRange(1, 1, 1, headers.length);
    var current = range.getDisplayValues()[0];
    if (current.join('') === '') {
      range.setValues([headers]);
    } else if (current.join('|') !== headers.join('|')) {
      throw new Error('The headings in the "' + name + '" tab are different from what the journal expects. Nothing was changed.');
    }
    range.setFontWeight('bold').setBackground('#243042').setFontColor('#FFFFFF').setWrap(true);
    sheet.setFrozenRows(1);
    if (name === 'TradeLog') {
      sheet.setColumnWidths(6, 9, 170);
      sheet.setColumnWidth(16, 360);
    } else {
      sheet.setColumnWidth(2, name === 'Rules' ? 420 : 160);
    }
  });

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ALLOWED_EMAIL')) {
    props.setProperty('ALLOWED_EMAIL', Session.getEffectiveUser().getEmail());
  }
  console.log('Tabs are ready. Only this account can sign in: ' + props.getProperty('ALLOWED_EMAIL'));
  console.log(props.getProperty('CLIENT_ID') ? 'CLIENT_ID is set.' : 'CLIENT_ID is not set yet. Add it in Project Settings > Script properties.');
}

/** Opening the web app link shows only this line. It never shows journal data. */
function doGet() {
  return reply_({ ok: true, message: 'Trading journal script is running.' });
}

function doPost(e) {
  try {
    var request = JSON.parse(e.postData.contents);
    checkOwner_(request.token);
    if (request.action === 'load') return reply_(load_());
    if (request.action === 'save') return reply_(saveEntry_(request.entry));
    if (request.action === 'rule') return reply_(saveRule_(request.rule));
    throw problem_('bad_request', 'Unknown request.');
  } catch (err) {
    if (!err.code) console.error(err);
    return reply_({ ok: false, code: err.code || 'error', message: err.code ? err.message : 'The script hit an error. Open Apps Script > Executions to see it.' });
  }
}

/* ---------- Sign-in check ---------- */

function checkOwner_(token) {
  if (typeof token !== 'string' || !token || token.length > 5000) throw problem_('signin', 'Please sign in again.');
  var props = PropertiesService.getScriptProperties();
  var clientId = (props.getProperty('CLIENT_ID') || '').trim();
  var allowed = (props.getProperty('ALLOWED_EMAIL') || '').trim().toLowerCase();
  if (!clientId || !allowed) throw problem_('setup', 'The script is missing CLIENT_ID or ALLOWED_EMAIL in its script properties.');

  // Remember a checked pass for a few minutes, so Google is not asked on every request.
  var cache = CacheService.getScriptCache();
  var key = 'pass_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token + '|' + clientId + '|' + allowed));
  var now = Math.floor(Date.now() / 1000);
  if (Number(cache.get(key)) > now) return;

  var response = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', {
    method: 'post', payload: { id_token: token }, muteHttpExceptions: true
  });
  var status = response.getResponseCode();
  if (status >= 500 || status === 429) throw problem_('busy', 'Google could not check the sign-in just now. Try again in a minute.');
  if (status !== 200) throw problem_('signin', 'Please sign in again.');

  var pass = JSON.parse(response.getContentText());
  var fromGoogle = pass.iss === 'https://accounts.google.com' || pass.iss === 'accounts.google.com';
  if (!fromGoogle || pass.aud !== clientId || !(Number(pass.exp) > now)) throw problem_('signin', 'Please sign in again.');
  if (String(pass.email_verified) !== 'true' || String(pass.email).toLowerCase() !== allowed) {
    throw problem_('not_allowed', 'This account cannot open this journal.');
  }
  cache.put(key, String(pass.exp), Math.max(1, Math.min(600, Number(pass.exp) - now)));
}

/* ---------- Reading ---------- */

function load_() {
  var since = Utilities.formatDate(new Date(Date.now() - DAYS_TO_LOAD * 86400000), TIME_ZONE, 'yyyy-MM-dd');
  var entries = rows_('TradeLog').filter(function (r) { return r[0] && r[2] >= since; }).map(function (r) {
    return {
      id: r[0], date: r[2], time: r[3], result: r[4],
      picks: [0, 1, 2].map(function (i) {
        return { feel: split_(r[5 + i * 3]), good: split_(r[6 + i * 3]), slip: split_(r[7 + i * 3]) };
      }),
      strength: Number(r[14]) || 0, said: r[15], mode: r[16]
    };
  });
  var days = {}, rules = {};
  rows_('DayLog').forEach(function (r) {
    var amount = Number(String(r[1]).replace(/[^0-9.\-]/g, ''));
    if (r[0] >= since && r[1] !== '' && !isNaN(amount)) days[r[0]] = amount;
  });
  rows_('Rules').forEach(function (r) { if (r[0] >= since) rules[r[0]] = r[1]; });
  return { ok: true, entries: entries, days: days, rules: rules };
}

function rows_(name) {
  var sheet = tab_(name), last = sheet.getLastRow();
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, TABS[name].length).getDisplayValues();
}

function split_(cell) {
  return String(cell).split(',').map(function (s) { return s.trim(); }).filter(String);
}

/* ---------- Saving ---------- */

function saveEntry_(entry) {
  if (!entry || !/^[A-Za-z0-9\-]{8,64}$/.test(entry.id || '')) throw problem_('bad_request', 'The entry has no ID.');
  if (RESULTS.indexOf(entry.result) < 0) throw problem_('bad_request', 'Pick how the trade ended.');
  needDate_(entry.date);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time || '')) throw problem_('bad_request', 'The trade time is not valid.');
  var strength = Number(entry.strength) || 0;
  if ([0, 1, 2, 3, 4, 5].indexOf(strength) < 0) throw problem_('bad_request', 'The strength must be 1 to 5.');
  var hasDay = entry.day !== null && entry.day !== undefined;
  if (hasDay && (typeof entry.day !== 'number' || !isFinite(entry.day))) throw problem_('bad_request', 'The day amount is not a number.');

  var picks = [];
  for (var i = 0; i < 3; i++) {
    var stage = (entry.picks && entry.picks[i]) || {};
    picks.push(join_(stage.feel), join_(stage.good), join_(stage.slip));
  }

  return locked_(function () {
    var sheet = tab_('TradeLog');
    // A retry after a lost connection carries the same ID, so it is saved only once.
    var last = sheet.getLastRow();
    var repeat = last > 1 && sheet.getRange(2, 1, last - 1, 1).createTextFinder(entry.id).matchEntireCell(true).findNext();
    if (!repeat) {
      write_(sheet, last + 1, [entry.id, now_(), entry.date, entry.time, entry.result]
        .concat(picks, [strength || '', text_(entry.said, 5000), entry.mode === 'Log' ? 'Log' : 'Speak']), { 15: '0' });
    }
    if (hasDay) upsert_('DayLog', entry.date, entry.day, { 2: '#,##0.00' });
    return { ok: true };
  });
}

function saveRule_(rule) {
  needDate_(rule && rule.week);
  return locked_(function () {
    upsert_('Rules', rule.week, text_(rule.text, 300), {});
    return { ok: true };
  });
}

function upsert_(name, key, value, numberFormats) {
  var sheet = tab_(name), keys = rows_(name).map(function (r) { return r[0]; });
  var at = keys.lastIndexOf(key);
  write_(sheet, at < 0 ? sheet.getLastRow() + 1 : at + 2, [key, value, now_()], numberFormats);
}

/** Writes one row. Everything is plain text except the listed number columns. */
function write_(sheet, row, values, numberFormats) {
  if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
  var formats = values.map(function (v, i) { return numberFormats[i + 1] || '@'; });
  sheet.getRange(row, 1, 1, values.length).setNumberFormats([formats]).setValues([values]);
}

/* ---------- Small helpers ---------- */

function tab_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw problem_('setup', 'The "' + name + '" tab is missing. Run setup once in Apps Script.');
  return sheet;
}

function locked_(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw problem_('busy', 'The journal is busy. Try again.');
  try {
    var result = work();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** Stops text that starts like a formula from running as one in the Sheet. */
function text_(value, max) {
  var s = String(value === null || value === undefined ? '' : value).trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function join_(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map(function (v) {
    return text_(String(v).replace(/,/g, ' '), 60);
  }).filter(String).join(', ');
}

function needDate_(value) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value || '')) throw problem_('bad_request', 'The date is not valid.');
}

function now_() { return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm'); }

function problem_(code, message) { var e = new Error(message); e.code = code; return e; }

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
