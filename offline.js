// Excel sheets for when the internet is down: makes them, and reads them back.
// Holds no GFB data. The forms and limits come from the definitions the app already has,
// so the sheets always match the screens. Works without a connection.
{
const pad = n => String(n).padStart(2, '0');
const COLS = 6, FIRST = 4; // six records on each sheet, from column D
const L = (en, bm) => ({ en, bm }), both = o => o.en === o.bm ? o.en : o.en + ' / ' + o.bm;
const YES = L('Yes', 'Ya'), NO = L('No', 'Tidak'), NAV = L('N/A', 'T/B');
const REGS = ['incoming', 'containers', 'incidents', 'complaints'];

/* ---------- what is on each sheet ---------- */
const MDN = { choc: L('Chocolate', 'Coklat'), belgian: L('Belgian chocolate', 'Coklat Belgian'), other: L('Other', 'Lain') };
const rng = ([a, b]) => a === b ? String(a) : a + ' - ' + b;
// The limit in words. The batch is not known yet, so every case is written out.
function limit(Q, f) {
  const o = [];
  if (f.md) o.push(...Object.entries(Q.MD).map(([k, m]) => both(MDN[k]) + ': ' + rng(m[f.md])));
  if (f.mdPiece) o.push(...Object.entries(Q.MD).map(([k, m]) => both(MDN[k]) + ': ' + m[f.mdPiece].toFixed(1) + ' mm'));
  if (f.foil) o.push(...Object.entries(Q.FOILS).map(([k, r]) => k + ': ' + (r ? rng(r) : 'cable tie')));
  if (f.minBy) o.push(...Object.entries(f.minBy).map(([k, v]) => both(Q.ROUTES[k].l) + ': ≥ ' + v));
  if (f.rework) o.push('Same / Sama: < 10%', 'Different / Berbeza: < 3%');
  if (f.same) o.push(both(L('Same as the batch no.', 'Sama dengan no. batch')));
  if (f.months) o.push('MFG + ' + f.months[1] + ' ' + both(L('months', 'bulan')));
  if (f.bal) o.push(both(L('Must balance', 'Mesti seimbang')));
  if (f.min != null && f.max != null) o.push(rng([f.min, f.max])); else if (f.max === 0) o.push('0'); else if (f.max != null) o.push('≤ ' + f.max); else if (f.min != null) o.push('≥ ' + f.min);
  if (f.not) { const n = f.not.filter(r => r !== 'sachet'), y = Object.keys(Q.ROUTES).filter(r => r !== 'sachet' && !f.not.includes(r)), few = n.length < y.length; o.push(both(few ? L('Not for', 'Bukan untuk') : L('Only for', 'Hanya untuk')) + ': ' + (few ? n : y).map(r => Q.ROUTES[r].l.en).join(', ')); }
  if (f.opt && f.t !== 'multi') o.push(both(L('Optional', 'Pilihan')));
  return o.join('\n');
}
function choices(Q, f) {
  if (f.t === 'yn') return [['Y', YES], ['N', NO], ...(f.na ? [['NA', NAV]] : [])];
  if (f.t === 'stage') return Object.entries(Q.STAGES);
  if (f.t === 'eq') return Q.EQ[f.cls].map(c => [c, L(c, c)]);
  if (f.t === 'sel') return Array.isArray(f.opts) ? f.opts.map(c => [c, L(c, c)]) : Object.entries(f.opts);
}
function spec(Q, key, tpl) {
  const rec = !!Q.F[key], def = Q.F[key] || Q.REG[key], rows = [];
  if (def.batch) rows.push({ k: '_batch', l: L('Batch no. (B/N)', 'No. batch (B/N)'), t: 'text' });
  if (rec) rows.push({ k: '_date', l: L('Date', 'Tarikh'), t: 'date', lim: 'DD/MM/YYYY' }, { k: '_time', l: L('Time', 'Masa'), t: 'time', lim: 'HH:MM, 24 ' + both(L('hours', 'jam')) });
  rows.push({ k: '_by', l: L('Done by (name)', 'Dibuat oleh (nama)'), t: 'text' });
  for (const f of def.fields) {
    if (f.t === 'calc') continue;
    if (f.t === 'multi') { rows.push({ k: '', l: f.l, t: 'head', lim: both(L('Write X only where it is NOT in order', 'Tulis X hanya jika TIDAK baik')) }); f.opts.forEach((o, i) => rows.push({ k: f.k + '#' + i, l: L(o, o), t: 'tick' })); continue; }
    const c = choices(Q, f), lim = limit(Q, f);
    rows.push({ k: f.k, l: f.l, t: c ? 'sel' : f.t, c, lim: [c ? c.map(x => both(x[1])).join(', ') : '', f.t === 'date' ? 'DD/MM/YYYY' : '', lim].filter(Boolean).join('\n'), opt: f.opt });
  }
  if (rec) rows.push({ k: '_remark', l: L('Remark, needed when something fails', 'Catatan, perlu jika ada yang gagal'), t: 'area' });
  return { key, kind: rec ? 'rec' : 'reg', no: tpl.no, rev: tpl.rev, title: rec ? def.name : L(tpl.title, def.name.bm), limit: rec ? def.limit : null, rows };
}
// Every form that has a number in the master list
const specs = (Q, tplAt) => [...Object.keys(Q.F), ...REGS].map(k => [k, tplAt(k)]).filter(([, t]) => t.state === 'ok').map(([k, t]) => spec(Q, k, t)).sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));

/* ---------- Excel file: writing ---------- */
const x = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const colName = n => { let s = ''; while (n) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n >>> 0; });
const crc = b => { let c = -1; for (const v of b) c = CRC[(c ^ v) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
function zip(files) {
  const te = new TextEncoder(), out = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = te.encode(name), d = te.encode(text), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), k = crc(d);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true); h.setUint32(14, k, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true); c.setUint32(16, k, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    out.push(new Uint8Array(h.buffer), n, d); dir.push(new Uint8Array(c.buffer), n); at += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  const all = [...out, ...dir, new Uint8Array(e.buffer)], r = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; for (const b of all) { r.set(b, p); p += b.length; } return r;
}
// Cell looks: 0 plain, 1 title, 2 small grey, 3 heading, 4 label, 5 limit, 6 text entry, 7 date entry, 8 time entry, 9 number entry, 10 part heading, 11 hidden key
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts><fonts count="5"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><sz val="9"/><color rgb="FF595F6B"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><sz val="8"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6E8EF"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5F3EF"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FF8B91A0"/></left><right style="thin"><color rgb="FF8B91A0"/></right><top style="thin"><color rgb="FF8B91A0"/></top><bottom style="thin"><color rgb="FF8B91A0"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="12">` +
  [[0, 0, 0, 0], [0, 1, 0, 0], [0, 2, 0, 0, 'wrapText="1" vertical="top"'], [0, 3, 2, 1, 'wrapText="1" vertical="center" horizontal="center"'], [0, 0, 0, 1, 'wrapText="1" vertical="center"'], [0, 2, 0, 1, 'wrapText="1" vertical="center"'], [49, 0, 0, 1, 'wrapText="1" vertical="center" horizontal="center"', 1], [164, 0, 0, 1, 'vertical="center" horizontal="center"', 1], [165, 0, 0, 1, 'vertical="center" horizontal="center"', 1], [0, 0, 0, 1, 'vertical="center" horizontal="center"', 1], [0, 3, 3, 1, 'wrapText="1" vertical="center"'], [0, 4, 0, 0]]
    .map(([n, f, l, b, al, un]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">${al ? `<alignment ${al}/>` : ''}${un ? '<protection locked="0"/>' : ''}</xf>`).join('') + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
const lineCount = (s, w) => String(s || '').split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / w)), 0);

// One sheet for each form. opt: { on: 'DD/MM/YYYY' }
function book(list, opt = {}) {
  const lists = [], where = new Map(), names = new Set();
  const listRef = c => { const id = c.map(o => both(o[1])).join('|'); if (!where.has(id)) { lists.push(c.map(o => both(o[1]))); where.set(id, lists.length); } const n = colName(where.get(id)); return `Lists!$${n}$1:$${n}$${c.length}`; };
  const last = colName(FIRST + COLS - 1);
  const tabs = list.map(s => { const b = (s.no + ' ' + s.title.en).replace(/[\\/?*[\]:']/g, '-').slice(0, 28); let n = b, i = 2; while (names.has(n.toLowerCase())) n = b.slice(0, 25) + ' ' + i++; names.add(n.toLowerCase()); return n; });
  const sheets = list.map(s => {
    const cell = (c, r, v, st) => v == null || v === '' ? `<c r="${c}${r}" s="${st}"/>` : `<c r="${c}${r}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    const rows = [], val = []; let r = 1, tall = 0; const put = (h, c) => { tall += h; rows.push(`<row r="${r}" ht="${h}" customHeight="1">${c}</row>`); r++; };
    put(24, cell('A', 1, ['GFB-QMS', s.kind, s.key, s.rev].join('|'), 11) + cell('B', 1, s.no + ' ' + s.title.en, 1));
    put(16, cell('B', 2, s.title.bm, 2) + cell('D', 2, `GFB FOOD SDN BHD, Form ${s.no}, Rev. ${s.rev || '-'}. Internet-down entry sheet [${s.key}]${opt.on ? ', downloaded ' + opt.on : ''}`, 2));
    put(30, cell('B', 3, 'One column for each check. Type here or print and fill in by hand. Upload this file, or a photo of the paper, to the QMS when the internet is back.\nSatu lajur bagi setiap semakan. Taip di sini atau cetak dan isi dengan tangan. Muat naik fail ini, atau foto kertas, ke QMS apabila internet pulih.', 2));
    if (s.limit) put(16, cell('B', 4, 'Limit / Had: ' + s.limit.en, 2));
    const top = r; put(20, cell('A', r, '#', 11) + cell('B', r, 'Item / Perkara', 3) + cell('C', r, 'Limit or choice / Had atau pilihan', 3) + Array.from({ length: COLS }, (_, i) => cell(colName(FIRST + i), r, String(i + 1), 3)).join(''));
    for (const f of s.rows) {
      const lab = both(f.l), h = Math.max(f.t === 'area' ? 44 : f.t === 'tick' ? 16 : 22, 13 * lineCount(lab, 47) + 5, 11 * lineCount(f.lim, 50) + 5);
      if (f.t === 'head') { put(h, cell('B', r, lab, 10) + cell('C', r, f.lim, 10) + Array.from({ length: COLS }, (_, i) => cell(colName(FIRST + i), r, '', 10)).join('')); continue; }
      const st = f.t === 'date' ? 7 : f.t === 'time' ? 8 : f.t === 'num' ? 9 : 6, sq = `D${r}:${last}${r}`;
      const dv = (a, body, en, bm) => val.push(`<dataValidation ${a} allowBlank="1" showErrorMessage="1" errorTitle="QMS" error="${x(en + ' / ' + bm)}" sqref="${sq}">${body}</dataValidation>`);
      if (f.c) dv('type="list"', `<formula1>${listRef(f.c)}</formula1>`, 'Choose from the list.', 'Pilih daripada senarai.');
      if (f.t === 'tick') dv('type="list"', `<formula1>"X"</formula1>`, 'Write X only when it is not in order.', 'Tulis X hanya jika tidak baik.');
      if (f.t === 'num') dv('type="decimal" operator="greaterThanOrEqual"', '<formula1>0</formula1>', 'Enter a number only, without the unit.', 'Masukkan nombor sahaja, tanpa unit.');
      if (f.t === 'date') dv('type="date" operator="greaterThan"', '<formula1>45000</formula1>', 'Enter a date, DD/MM/YYYY.', 'Masukkan tarikh, DD/MM/YYYY.');
      if (f.t === 'time') dv('type="time" operator="between"', '<formula1>0</formula1><formula2>0.99999</formula2>', 'Enter the time, for example 14:30.', 'Masukkan masa, contohnya 14:30.');
      put(h, cell('A', r, f.k, 11) + cell('B', r, lab, 4) + cell('C', r, f.lim, 5) + Array.from({ length: COLS }, (_, i) => cell(colName(FIRST + i), r, '', st)).join(''));
    }
    return { top, tall, xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="3" ySplit="${top}" topLeftCell="D${top + 1}" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D${top + 1}" sqref="D${top + 1}"/></sheetView></sheetViews><cols><col min="1" max="1" width="4" hidden="1" customWidth="1"/><col min="2" max="2" width="44" customWidth="1"/><col min="3" max="3" width="38" customWidth="1"/><col min="4" max="${FIRST + COLS - 1}" width="17" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><sheetProtection sheet="1" objects="1" scenarios="1" formatRows="0" formatColumns="0"/><mergeCells count="${s.limit ? 3 : 2}"><mergeCell ref="D2:${last}2"/><mergeCell ref="B3:${last}3"/>${s.limit ? `<mergeCell ref="B4:${last}4"/>` : ''}</mergeCells>${val.length ? `<dataValidations count="${val.length}">${val.join('')}</dataValidations>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.35" bottom="0.45" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${tall < 740 ? 1 : 0}"/><headerFooter><oddFooter>&amp;L${x(x((s.no + ' Rev. ' + (s.rev || '-') + ' [' + s.key + ']')))}&amp;C&amp;P / &amp;N&amp;RUncontrolled until entered in the GFB QMS</oddFooter></headerFooter></worksheet>` };
  });
  const n = sheets.length, lh = Math.max(0, ...lists.map(l => l.length));
  const ls = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${Array.from({ length: lh }, (_, i) => `<row r="${i + 1}">${lists.map((l, c) => l[i] === undefined ? '' : `<c r="${colName(c + 1)}${i + 1}" t="inlineStr"><is><t>${x(l[i])}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>${Array.from({ length: n + 1 }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${tabs.map((t, i) => `<sheet name="${x(t)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}<sheet name="Lists" sheetId="${n + 1}" state="hidden" r:id="rId${n + 1}"/></sheets><definedNames>${tabs.map((t, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${x(t)}'!$1:$${sheets[i].top}</definedName>`).join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: n + 1 }, (_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 2}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES], ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml]), [`xl/worksheets/sheet${n + 1}.xml`, ls],
  ]);
}

/* ---------- Excel file: reading ---------- */
const MAXTEXT = 20e6; // a small file that opens into something huge is refused
async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), td = new TextDecoder(), out = {}; let e = buf.byteLength - 22, total = 0;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('zip');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i--;) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), name = td.decode(u.subarray(p + 46, p + 46 + nl)), at = v.getUint32(p + 42, true);
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/^xl\/(workbook|sharedStrings|worksheets\/[^/]+|_rels\/workbook)\.xml(\.rels)?$/.test(name)) continue;
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(from, from + size);
    if (!how) { total += raw.length; out[name] = td.decode(raw); }
    else {
      const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
      for (;;) { const { done, value } = await rd.read(); if (done) break; total += value.length; if (total > MAXTEXT) throw Error('big'); parts.push(value); }
      out[name] = td.decode(await new Blob(parts).arrayBuffer());
    }
    if (total > MAXTEXT) throw Error('big');
  }
  return out;
}
// Small reader for the few tags needed, so it also runs outside a browser
const un = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, c) => c[0] === '#' ? String.fromCodePoint(/x/i.test(c[1]) ? parseInt(c.slice(2), 16) : +c.slice(1)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[c.toLowerCase()]);
const texts = s => [...s.replace(/<(\w+:)?rPh[\s\S]*?<\/(\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => un(m[1])).join('');
const attr = (s, a) => un((new RegExp(`(?:^|\\s)${a}="([^"]*)"`).exec(s) || [, ''])[1]);
async function sheetsOf(buf) {
  const z = await unzip(buf), wb = z['xl/workbook.xml'] || '', rel = {};
  for (const m of (z['xl/_rels/workbook.xml.rels'] || '').matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)) rel[attr(m[1], 'Id')] = attr(m[1], 'Target').replace(/^\/?(xl\/)?/, 'xl/');
  const ss = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1])), d1904 = /date1904="(1|true)"/.test(wb);
  return [...wb.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map(m => {
    const rows = new Map();
    for (const c of (z[rel[attr(m[1], '(?:\\w+:)?id')]] || '').matchAll(/<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /^([A-Z]+)(\d+)$/.exec(attr(c[1], 'r')), t = attr(c[1], 't'); if (!ref || !c[2]) continue;
      const raw = (/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2]) || [])[1], v = t === 'inlineStr' ? texts(c[2]) : raw === undefined ? '' : t === 's' ? ss[+raw] ?? '' : t === 'b' ? (raw === '1' ? 'Yes' : 'No') : t === 'str' || t === 'e' || t === 'd' ? un(raw) : +raw;
      if (v === '') continue; const n = [...ref[1]].reduce((a, h) => a * 26 + h.charCodeAt(0) - 64, 0); (rows.get(+ref[2]) || rows.set(+ref[2], new Map()).get(+ref[2])).set(n, v);
    }
    return { name: attr(m[1], 'name'), rows, d1904 };
  });
}

/* ---------- from what was written to what the form needs ---------- */
const flat = s => String(s).toLowerCase().normalize('NFKC').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2020 && y < 2060 ? `${y}-${pad(m)}-${pad(d)}` : ''; };
// gives [value, sure]. A value that does not fit is kept as written and marked as not sure.
function clean(f, raw, d1904) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return ['', true];
  const s = String(raw).trim(), q = flat(s);
  if (f.t === 'date') {
    if (typeof raw === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + (Math.floor(raw) + (d1904 ? 1462 : 0)) * 864e5), v = real(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); return [v || s, !!v]; }
    let m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(s), v = m ? real(+m[1], +m[2], +m[3]) : ''; if (!v && (m = /^(\d\d?)\s*[/.\- ]\s*(\d\d?)\s*[/.\- ]\s*(\d{4}|\d\d)$/.exec(s))) v = real(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    return [v || s, !!v];
  }
  if (f.t === 'time') {
    if (typeof raw === 'number' && !(raw >= 100)) { const m = Math.round((raw % 1) * 1440) % 1440; return [pad(Math.floor(m / 60)) + ':' + pad(m % 60), raw < 1 || raw % 1 > 0]; }
    const m = /^(\d\d?)[:. h]?(\d\d)?\s*(a\.?m\.?|p\.?m\.?|pagi|ptg|petang|malam)?$/.exec(/^\d{4}$/.test(q) ? q.slice(0, 2) + ':' + q.slice(2) : q); if (!m) return [s, false];
    let h = +m[1]; const half = m[3]; if (half && h <= 12) h = h % 12 + (/^(p|m)/.test(half) && half !== 'pagi' ? 12 : 0);
    return h < 24 && +(m[2] || 0) < 60 ? [pad(h) + ':' + (m[2] || '00'), !!(m[2] || half)] : [s, false];
  }
  if (f.t === 'num') {
    if (typeof raw === 'number') return [String(+raw.toFixed(6)), true];
    const t = q.replace(/^(\d{1,3})((,\d{3})+)(?=\D|$)/, (_, a, b) => a + b.replace(/,/g, '')), m = /^(\d+(?:\.\d+)?)\s*(\S.*)?$/.exec(t);
    return m ? [m[1], !m[2] || /^(°?c|%|kpa|kg|g|s|sec|saat|pcs|pek|packs?)$/.test(m[2])] : [s, false];
  }
  if (f.c) {
    const hit = f.c.find(([v, o]) => [v, o.en, o.bm, both(o)].some(z => flat(z) === q)); if (hit) return [hit[0], true];
    if (f.c[0][0] === 'Y') { if (/^(✓|✔|√|☑|ok|okay|baik|betul|true)$/.test(q)) return ['Y', true]; if (/^(✗|✘|x|☒|false)$/.test(q)) return ['N', false]; if (/^(n\.?a\.?|-|t\/b|tb)$/.test(q) && f.c[2]) return ['NA', true]; }
    const near = q.length > 2 ? f.c.filter(([v, o]) => [v, o.en, o.bm].some(z => flat(z).includes(q) || q.includes(flat(z)))) : []; return near.length === 1 ? [near[0][0], false] : [s, false];
  }
  if (f.t === 'tick') return /^(-|ok|okay|no|tidak|baik|n|0|)$/.test(q) ? ['', true] : ['X', /^(x|✗|✘|☒|yes|ya|y)$/.test(q)];
  return [typeof raw === 'number' ? String(+raw.toFixed(6)) : s, true];
}
// One column of a sheet becomes one record waiting to be checked. get(key) gives the raw value, unsure(key) says the reader had a doubt.
function draft(s, get, unsure = () => false, d1904) {
  const d = { kind: s.kind, key: s.key, batch: '', date: '', time: '', by: '', remark: '', data: {}, doubt: [], wrote: {} }; let any = false;
  for (const f of s.rows) {
    if (f.t === 'head') continue; const raw = get(f.k), [v, sure] = clean(f, raw, d1904), [k, i] = f.k.split('#');
    if (v !== '') any = true; if ((v !== '' && !sure) || unsure(f.k)) { if (!d.doubt.includes(k)) d.doubt.push(k); if (raw != null && raw !== '') d.wrote[k] = String(raw); }
    if (i !== undefined) { if (v) d.data[k] = (d.data[k] ? d.data[k] + ' | ' : '') + f.l.en; } else if (k[0] === '_') d[k.slice(1)] = v; else d.data[k] = v;
  }
  // A choice that is not in the list cannot be shown in the form, so it starts empty
  for (const f of s.rows) if (f.c && d.data[f.k] && !f.c.some(o => o[0] === d.data[f.k])) d.data[f.k] = '';
  for (const f of s.rows) if (['num', 'date'].includes(f.t) && d.doubt.includes(f.k)) { const v = d.data[f.k], ok = f.t === 'num' ? /^\d+(\.\d+)?$/.test(v) : /^\d{4}-/.test(v); if (v && !ok) d.data[f.k] = ''; }
  if (d.date && !/^\d{4}-\d\d-\d\d$/.test(d.date)) d.date = ''; if (d.time && !/^\d\d:\d\d$/.test(d.time)) d.time = '';
  return any ? d : null;
}
async function read(buf, list) {
  let tabs; try { tabs = await sheetsOf(buf); } catch (e) { return { drafts: [], found: 0, old: [], error: e.message === 'big' ? 'big' : 'bad' }; }
  const drafts = [], old = []; let found = 0;
  for (const t of tabs) {
    const m = String(t.rows.get(1)?.get(1) || '').split('|'), s = m[0] === 'GFB-QMS' && list.find(y => y.key === m[2]); if (!s) continue; found++;
    if (m[3] !== s.rev) old.push(s.no);
    const at = {}; for (const [n, r] of t.rows) if (n > 1 && r.has(1)) at[r.get(1)] = r;
    const width = Math.max(FIRST, ...[...t.rows.values()].flatMap(r => [...r.keys()])); // extra columns added by hand are read too
    for (let c = FIRST; c <= Math.min(width, FIRST + 59); c++) { const d = draft(s, k => at[k]?.get(c), undefined, t.d1904); if (d) drafts.push({ ...d, col: c - FIRST + 1, tab: t.name }); }
  }
  return { drafts, found, old };
}
// What the photo reader sends back: pages of {form, records: [{values: [{k, v, unsure}]}]}
function fromPhoto(pages, list) {
  const drafts = []; let found = 0;
  for (const p of Array.isArray(pages) ? pages : []) {
    const s = list.find(y => y.key === p.form); if (!s) continue; found++;
    (p.records || []).forEach((r, i) => { const m = new Map((r.values || []).map(v => [v.k, v])), d = draft(s, k => m.get(k)?.v, k => !!m.get(k)?.unsure); if (d) drafts.push({ ...d, col: r.column || i + 1, tab: s.no }); });
  }
  return { drafts, found, old: [] };
}
function save(bytes, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

(typeof window === 'undefined' ? globalThis : window).QmsOffline = { specs, book, read, fromPhoto, save, both, REGS };
}
