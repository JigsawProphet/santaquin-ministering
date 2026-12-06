/**
 * Ministering list updater
 * ------------------------
 * Lives in the PRIVATE spreadsheet. You paste the LCR ministering
 * companionships page into the "LCR Paste" tab, then run
 * Ministering → Update public list.
 *
 * The script:
 *   1. Reads the paste: district headings, presidency members and
 *      companionship names. Household columns are never read.
 *   2. Splits each companionship into people ("Last, First" → "First Last").
 *   3. Attaches the Calendar ID for each district's presidency member.
 *   4. Writes a check list to the "Review" tab.
 *   5. Writes names + Calendar ID only to the "Public" tab of the
 *      separate PUBLIC spreadsheet that the website reads.
 *
 * See apps-script/SETUP.md for setup steps.
 */

const TAB_PASTE = 'LCR Paste';
const TAB_CALENDARS = 'Calendars';
const TAB_FIXES = 'Name Fixes';
const TAB_REVIEW = 'Review';
const TAB_SETTINGS = 'Settings';
const PUBLIC_TAB = 'Public';

const PUBLIC_HEADERS = ['Companion 1', 'Companion 2', 'Companion 3', 'Calendar ID', 'District'];
const MAX_PEOPLE = 3;

// Lowercase words that start a multi-word last name ("Van Wagoner", "De La Cruz").
const SURNAME_PARTICLES = ['van', 'von', 'de', 'del', 'della', 'der', 'den', 'da', 'di', 'du', 'la', 'le', 'st', 'st.', 'ten', 'ter', 'dos', 'das', 'do', 'mac', 'mc', 'bin', 'al', 'el'];

// ═══════════════════════════════════════════
//  Menu
// ═══════════════════════════════════════════

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ministering')
    .addItem('Update public list', 'updatePublicList')
    .addItem('Check paste only (no publishing)', 'checkPasteOnly')
    .addSeparator()
    .addItem('Clear paste tab', 'clearPaste')
    .addItem('Set up tabs', 'setUpTabs')
    .addToUi();
}

function setUpTabs() {
  const ss = SpreadsheetApp.getActive();
  ensureTab_(ss, TAB_PASTE, null);
  ensureTab_(ss, TAB_CALENDARS, [['Presidency Member (as shown in LCR)', 'Button Name', 'Calendar ID']]);
  ensureTab_(ss, TAB_FIXES, [['Pasted text (copy from Review tab)', 'Person 1 (First Last)', 'Person 2 (First Last)', 'Person 3 (First Last)']]);
  ensureTab_(ss, TAB_REVIEW, null);
  const settings = ensureTab_(ss, TAB_SETTINGS, [
    ['Public spreadsheet ID', ''],
    ['Last updated', ''],
    ['Companionships published', '']
  ]);
  settings.setColumnWidth(1, 220);
  settings.setColumnWidth(2, 420);
  SpreadsheetApp.getUi().alert('Tabs are ready. Next: fill in the Calendars tab and the Public spreadsheet ID on the Settings tab.');
}

function clearPaste() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_PASTE);
  if (sheet) sheet.clear();
}

function checkPasteOnly() {
  run_(false);
}

function updatePublicList() {
  run_(true);
}

// ═══════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════

function run_(publish) {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActive();

  const pasteSheet = ss.getSheetByName(TAB_PASTE);
  if (!pasteSheet) { ui.alert('Run Ministering → Set up tabs first.'); return; }
  const grid = pasteSheet.getDataRange().getDisplayValues();

  const calendars = readCalendars_(ss);
  const fixes = readFixes_(ss);
  const result = buildCompanionships(grid, calendars, fixes);

  writeReview_(ss, result);

  if (!result.companionships.length) {
    ui.alert('No companionships were found in the "' + TAB_PASTE + '" tab. Paste the LCR page starting at cell A1 and try again.');
    return;
  }

  const blocking = result.problems.filter(p => p.blocking);
  const notes = result.problems.filter(p => !p.blocking);
  const summary = result.companionships.length + ' companionships, ' + result.peopleCount + ' people found.';

  if (!publish || blocking.length) {
    const lines = [summary];
    if (blocking.length) lines.push('', 'Must fix before publishing:', ...blocking.map(p => '• ' + p.message));
    if (notes.length) lines.push('', 'Please check:', ...notes.map(p => '• ' + p.message));
    if (!blocking.length && !notes.length) lines.push('', 'No problems found.');
    if (publish) lines.push('', 'Nothing was published. See the Review tab.');
    ui.alert(lines.join('\n'));
    return;
  }

  const publicId = readSetting_(ss, 'Public spreadsheet ID');
  if (!publicId) { ui.alert('Add the Public spreadsheet ID on the Settings tab first.'); return; }
  let publicSs;
  try {
    publicSs = SpreadsheetApp.openById(publicId.trim());
  } catch (e) {
    ui.alert('Could not open the public spreadsheet. Check the ID on the Settings tab.\n\n' + e.message);
    return;
  }
  if (publicSs.getId() === ss.getId()) {
    ui.alert('The Public spreadsheet ID points to this private spreadsheet. It must be a separate file.');
    return;
  }

  const rows = result.companionships.map(c => {
    const names = c.people.map(p => p.display);
    while (names.length < MAX_PEOPLE) names.push('');
    return [...names, c.calendarId, c.buttonName];
  });

  let publicSheet = publicSs.getSheetByName(PUBLIC_TAB);
  if (!publicSheet) publicSheet = publicSs.insertSheet(PUBLIC_TAB);
  publicSheet.clearContents();
  publicSheet.getRange(1, 1, 1, PUBLIC_HEADERS.length).setValues([PUBLIC_HEADERS]);
  publicSheet.getRange(2, 1, rows.length, PUBLIC_HEADERS.length).setValues(rows);

  writeSetting_(ss, 'Last updated', new Date());
  writeSetting_(ss, 'Companionships published', rows.length);

  const lines = ['Published. ' + summary];
  if (notes.length) lines.push('', 'Please check:', ...notes.map(p => '• ' + p.message));
  lines.push('', 'The website can take up to 5 minutes to show the change.');
  ui.alert(lines.join('\n'));
}

// ═══════════════════════════════════════════
//  Parsing (no Google APIs below this line until "Sheet helpers")
// ═══════════════════════════════════════════

/**
 * grid: 2-D array of cell text from the paste.
 * calendars: [{ leader, buttonName, calendarId }]
 * fixes: { normalizedPastedText: [displayName, ...] }
 */
function buildCompanionships(grid, calendars, fixes) {
  const parsed = parsePaste(grid);
  const problems = parsed.problems.slice();
  const missingLeaders = {};
  let peopleCount = 0;

  parsed.companionships.forEach(c => {
    const fix = fixes[normalizeSpaces_(c.raw)];
    if (fix) {
      c.people = fix.map(display => ({ display, ambiguous: false }));
      c.status = 'Fixed by Name Fixes tab';
    } else {
      const split = splitPeople(c.raw);
      c.people = split.people;
      c.status = split.ambiguous ? 'CHECK: name split was a guess' : (split.error ? 'ERROR: ' + split.error : 'OK');
      if (split.error) problems.push({ blocking: true, message: 'Could not read "' + c.raw + '" (' + split.error + '). Add it to the Name Fixes tab.' });
      else if (split.ambiguous) problems.push({ blocking: false, message: 'Guessed the split of "' + c.raw + '" as ' + c.people.map(p => p.display).join(' / ') + '. If wrong, add it to the Name Fixes tab.' });
    }
    if (c.people.length > MAX_PEOPLE) {
      problems.push({ blocking: true, message: '"' + c.raw + '" has more than ' + MAX_PEOPLE + ' people.' });
    }
    peopleCount += c.people.length;

    const cal = findCalendar_(calendars, c.leader);
    if (cal) {
      c.calendarId = cal.calendarId;
      c.buttonName = cal.buttonName;
    } else {
      c.calendarId = '';
      c.buttonName = '';
      c.status = 'ERROR: no calendar for ' + (c.leader || c.district || 'this district');
      missingLeaders[c.leader || c.district || '(no presidency member found)'] = true;
    }
  });

  Object.keys(missingLeaders).forEach(l => {
    problems.push({ blocking: true, message: 'No Calendar ID for presidency member "' + l + '". Add them to the Calendars tab.' });
  });

  return { companionships: parsed.companionships, problems, peopleCount };
}

/**
 * Reads the LCR ministering page as pasted into a sheet.
 * Returns { companionships: [{ district, leader, raw }], problems: [] }.
 */
function parsePaste(grid) {
  const companionships = [];
  const problems = [];
  const counts = []; // { district, expected, found }
  let district = '';
  let leader = '';
  let districtStart = 0;

  function closeDistrict() {
    if (!district) return;
    const found = companionships.length - districtStart;
    const last = counts[counts.length - 1];
    if (last && last.district === district) last.found = found;
  }

  grid.forEach(row => {
    const cells = row.map(v => String(v == null ? '' : v).trim());
    let takenCompanionship = false;

    cells.forEach(cell => {
      if (!cell) return;
      let m;
      if ((m = cell.match(/^District\b[^-–—]*[-–—]\s*(.+)$/i))) {
        closeDistrict();
        district = m[1].trim();
        leader = '';
        districtStart = companionships.length;
        counts.push({ district, expected: null, found: 0 });
        return;
      }
      if ((m = cell.match(/^Presidency Member\s*:?\s*(.+)$/i))) {
        leader = m[1].trim();
        return;
      }
      if ((m = cell.match(/^Count:\s*(\d+)/i))) {
        if (counts.length) counts[counts.length - 1].expected = parseInt(m[1], 10);
        return;
      }
      if (isNoise_(cell)) return;
      // Household cells come after the companionship cell in the same row
      // and are never read.
      if (takenCompanionship) return;
      if (looksLikeNames_(cell)) {
        companionships.push({ district, leader, raw: cell });
        takenCompanionship = true;
      }
    });
  });
  closeDistrict();

  counts.forEach(c => {
    if (c.expected !== null && c.expected !== c.found) {
      problems.push({ blocking: false, message: 'District "' + c.district + '" shows Count: ' + c.expected + ' but ' + c.found + ' companionships were read. Check the paste is complete.' });
    }
  });
  if (!counts.length && companionships.length) {
    problems.push({ blocking: true, message: 'No "District N - Name" headings were found, so districts and calendars cannot be matched.' });
  }

  return { companionships, problems };
}

function isNoise_(cell) {
  return /^(Move to|Add Companionship|Total Companionships|Companionships Interviewed|Unassigned|Edit|Print)/i.test(cell)
    || /^\d+%/.test(cell)
    || /^[A-Za-z]+\s*[-–—]\s*[A-Za-z]+\s+\d{4}$/.test(cell); // "July - September 2026"
}

function looksLikeNames_(cell) {
  return cell.includes(',') && !cell.includes('&') && /\p{L}/u.test(cell) && !/\d/.test(cell);
}

/**
 * Splits one companionship cell into people.
 *
 * Accepts either one person per line:
 *     "Smith, John\nDoe, Bob"
 * or names run together on one line (how LCR text often pastes):
 *     "Smith, John Doe, Bob"  →  [L1] [F1 L2] [F2]
 *
 * Returns { people: [{ first, last, display }], ambiguous, error }.
 */
function splitPeople(raw) {
  const text = String(raw || '').trim();
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

  if (lines.length > 1) {
    const people = [];
    for (const line of lines) {
      const parts = line.split(',').map(s => s.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1]) return { people: [], ambiguous: false, error: 'unexpected line "' + line + '"' };
      people.push(makePerson_(parts[1], parts[0]));
    }
    return { people, ambiguous: false, error: null };
  }

  const segs = normalizeSpaces_(text).split(',').map(s => s.trim());
  if (segs.length < 2 || segs.some(s => !s)) return { people: [], ambiguous: false, error: 'not in "Last, First" form' };

  // segs = [L1, F1 L2, F2 L3, ..., Fk]
  // Each middle segment holds one person's first name(s) and the next
  // person's last name.
  const people = [];
  let ambiguous = false;
  let last = segs[0];
  for (let i = 1; i < segs.length; i++) {
    if (i === segs.length - 1) {
      people.push(makePerson_(segs[i], last));
      break;
    }
    const split = splitMiddle_(segs[i]);
    if (!split) return { people: [], ambiguous: false, error: 'cannot tell where "' + segs[i] + '" splits' };
    if (split.ambiguous) ambiguous = true;
    people.push(makePerson_(split.first, last));
    last = split.last;
  }
  return { people, ambiguous, error: null };
}

// Capitalized prefixes that are part of one last name ("McManus", "DeShawn").
const JOINED_PREFIXES = ['mc', 'mac', 'de', 'di', 'da', 'la', 'le', 'van', 'von', 'du', 'st'];

/**
 * Splits "First(s) Last" where the two names may be run together:
 *   "LucasWray"                 → Lucas | Wray   (LCR paste: no space)
 *   "Maddox William AndrewBingham" → Maddox William Andrew | Bingham
 *   "DrakeMcManus"              → Drake | McManus
 *   "John Doe"                  → John | Doe     (other pastes: a space)
 * Returns { first, last, ambiguous } or null.
 */
function splitMiddle_(seg) {
  // 1. A lowercase letter directly followed by a capital marks where
  //    the next person's last name starts.
  const boundaries = [];
  const chars = Array.from(seg);
  for (let i = 1; i < chars.length; i++) {
    if (/\p{Ll}/u.test(chars[i - 1]) && /\p{Lu}/u.test(chars[i])) {
      // The capitalized chunk just before the boundary: "Mc" in "DrakeMcManus".
      const chunk = (chars.slice(0, i).join('').match(/\p{Lu}\p{Ll}*$/u) || [''])[0].toLowerCase();
      if (!JOINED_PREFIXES.includes(chunk)) boundaries.push(i);
    }
  }
  if (boundaries.length) {
    const cut = boundaries[0];
    return {
      first: chars.slice(0, cut).join('').trim(),
      last: chars.slice(cut).join('').trim(),
      ambiguous: boundaries.length > 1
    };
  }

  // 2. Names separated by a space.
  const words = seg.split(' ');
  if (words.length < 2) return null;
  if (words.length === 2) return { first: words[0], last: words[1], ambiguous: false };
  const particle = words.findIndex((w, j) => j >= 1 && SURNAME_PARTICLES.includes(w.toLowerCase()));
  if (particle >= 1) {
    return { first: words.slice(0, particle).join(' '), last: words.slice(particle).join(' '), ambiguous: false };
  }
  // e.g. "John Paul Smith": first name "John" or "John Paul"?
  return { first: words[0], last: words.slice(1).join(' '), ambiguous: true };
}

function makePerson_(first, last) {
  first = normalizeSpaces_(first);
  last = normalizeSpaces_(last);
  return { first, last, display: (first + ' ' + last).trim() };
}

function normalizeSpaces_(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// "Cole, Nathan", "Nathan Cole" and "nathan  cole" all match.
function nameKey_(s) {
  return normalizeSpaces_(String(s || '').replace(/,/g, ' ')).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(' ').sort().join(' ');
}

function findCalendar_(calendars, leader) {
  if (!leader) return null;
  const key = nameKey_(leader);
  return calendars.find(c => nameKey_(c.leader) === key && c.calendarId) || null;
}

// ═══════════════════════════════════════════
//  Sheet helpers
// ═══════════════════════════════════════════

function ensureTab_(ss, name, headerRows) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headerRows) {
      sheet.getRange(1, 1, headerRows.length, headerRows[0].length).setValues(headerRows);
      if (headerRows.length === 1) {
        sheet.getRange(1, 1, 1, headerRows[0].length).setFontWeight('bold');
        sheet.setFrozenRows(1);
      } else {
        sheet.getRange(1, 1, headerRows.length, 1).setFontWeight('bold');
      }
    }
  }
  return sheet;
}

function readCalendars_(ss) {
  const sheet = ss.getSheetByName(TAB_CALENDARS);
  if (!sheet) return [];
  return sheet.getDataRange().getDisplayValues().slice(1)
    .filter(r => r[0] && r[2])
    .map(r => ({ leader: r[0].trim(), buttonName: (r[1] || '').trim(), calendarId: r[2].trim() }));
}

function readFixes_(ss) {
  const sheet = ss.getSheetByName(TAB_FIXES);
  const fixes = {};
  if (!sheet) return fixes;
  sheet.getDataRange().getDisplayValues().slice(1).forEach(r => {
    const people = r.slice(1, 1 + MAX_PEOPLE).map(normalizeSpaces_).filter(Boolean);
    if (r[0] && people.length) fixes[normalizeSpaces_(r[0])] = people;
  });
  return fixes;
}

function readSetting_(ss, label) {
  const sheet = ss.getSheetByName(TAB_SETTINGS);
  if (!sheet) return '';
  const row = sheet.getDataRange().getDisplayValues().find(r => r[0] === label);
  return row ? row[1] : '';
}

function writeSetting_(ss, label, value) {
  const sheet = ss.getSheetByName(TAB_SETTINGS);
  if (!sheet) return;
  const values = sheet.getDataRange().getValues();
  const i = values.findIndex(r => r[0] === label);
  if (i >= 0) sheet.getRange(i + 1, 2).setValue(value);
  else sheet.appendRow([label, value]);
}

function writeReview_(ss, result) {
  let sheet = ss.getSheetByName(TAB_REVIEW);
  if (!sheet) sheet = ss.insertSheet(TAB_REVIEW);
  sheet.clear();
  const header = ['Status', 'District', 'Presidency Member', 'Pasted text', 'Companion 1', 'Companion 2', 'Companion 3', 'Calendar ID'];
  const rows = result.companionships.map(c => {
    const names = c.people.map(p => p.display);
    while (names.length < MAX_PEOPLE) names.push('');
    return [c.status, c.district, c.leader, c.raw, ...names.slice(0, MAX_PEOPLE), c.calendarId];
  });
  sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, header.length).setValues(rows);
    rows.forEach((r, i) => {
      const status = r[0];
      if (status.startsWith('ERROR')) sheet.getRange(i + 2, 1).setBackground('#f8d7da');
      else if (status.startsWith('CHECK')) sheet.getRange(i + 2, 1).setBackground('#fff3cd');
    });
  }
}

// Lets the parsing functions be tested outside Google (Node). Ignored by Apps Script.
if (typeof module !== 'undefined') {
  module.exports = { parsePaste, splitPeople, buildCompanionships };
}
