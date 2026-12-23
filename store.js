// Data and rules. The preview keeps its records in this browser only.
// In the live app the same rules run inside the database (sql/01_qms.sql).
{
const Q = window.QMS;
const KEY = 'gfb-qms-preview-10';
const pad = (n, w = 2) => String(n).padStart(w, '0');
const day = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
class Rule extends Error { constructor(en, bm) { super(en); this.bm = bm; } }
const stop = (en, bm) => { throw new Rule(en, bm); };
const num = v => (v === '' || v === null || v === undefined) ? null : Number(v);

let D;
const load = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); if (x && x.v === 1) return x; } catch (e) {} return null; };
const save = () => { push(); try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {} };

/* ---------- limits ---------- */
const shown = (f, b) => !(f.not && b && f.not.includes(b.route));
// 29 February plus 24 months has no such day, so it becomes 1 March (P02, PC03)
const addMonths = (d, n) => { const [y, m, x] = d.split('-').map(Number); return day(new Date(y, m - 1 + n, x)); };
// The limit that applies to one field for one batch: {min, max, lt, text}
function limitOf(f, batch, data = {}) {
  const range = (a, b) => ({ min: a, max: b, text: a === b ? String(a) : a + ' - ' + b });
  if (f.md && batch) return range(...Q.MD[batch.group][f.md]);
  if (f.foil) { const x = Q.FOILS[data.foil]; return x ? range(...x) : {}; }
  if (f.bal) { const x = num(data[f.bal[0]]); if (x === null) return {}; const n = x - f.bal.slice(1).reduce((a, k) => a + (num(data[k]) || 0), 0); return { min: n, max: n, text: '= ' + n }; }
  if (f.same && batch) return { is: batch.no, text: batch.no };
  if (f.months) { const x = data[f.months[0]] && addMonths(data[f.months[0]], f.months[1]); return x ? { is: x, text: x.split('-').reverse().join('/') } : {}; }
  if (f.minBy) { const m = batch && f.minBy[batch.route]; return m == null ? {} : { min: m, text: '≥ ' + m }; }
  if (f.rework && batch) { const pc = data.form === 'Different' ? 3 : 10, kg = batch.kg * pc / 100; return { lt: kg, text: '< ' + kg + ' kg (' + pc + '%)' }; }
  if (f.min != null && f.max != null) return range(f.min, f.max);
  if (f.max != null) return { max: f.max, text: f.max === 0 ? '0' : '≤ ' + f.max };
  if (f.min != null) return { min: f.min, text: '≥ ' + f.min };
  return {};
}
function fieldOk(f, data, batch) {
  const v = data[f.k];
  if (!shown(f, batch)) return true;
  if (f.ok) return v === 'Y';
  if (f.nok) return !f.nok.includes(v);
  if (f.t === 'multi') return !v;
  if (f.same || f.months) { const l = limitOf(f, batch, data).is; return !v || !l || v === l; }
  if (f.t !== 'num') return true;
  const n = num(v); if (n === null) return true;
  const l = limitOf(f, batch, data);
  return !((l.min != null && n < l.min) || (l.max != null && n > l.max) || (l.lt != null && n >= l.lt));
}
const failures = (form, data, batch) => Q.F[form].fields.filter(f => !fieldOk(f, data, batch));

/* ---------- machines and tools (from the CMMS) ---------- */
const equip = code => D.equip.find(e => e.code === code);
const equipBad = e => !D.equip.length ? '' : !e ? 'missing' : e.status !== 'Active' ? e.status : e.due && e.due < day(Date.now()) ? 'Calibration overdue' : '';
// Codes used by one record: chosen machines, and fixed tools whose reading was entered
const toolsOf = (form, data) => Q.F[form].fields.map(f => f.t === 'eq' ? data[f.k] : f.tool && data[f.k] !== '' && data[f.k] != null ? f.tool : null).filter(Boolean);
const badTools = (form, data) => toolsOf(form, data).filter(c => equipBad(equip(c)));

/* ---------- calibration (managed in the CMMS, only read here) ---------- */
// Same rules as the CMMS register: internal check due after its number of days, external and stamping by their date
const calNext = c => { if (!+c.ifreq || !c.ilast) return ''; const d = new Date(c.ilast + 'T12:00:00'); d.setDate(d.getDate() + Math.max(1, Math.ceil(+c.ifreq))); return day(d.getTime()); };
function calState(c) {
  const now = day(Date.now()), soon = day(Date.now() + 30 * 864e5), wk = day(Date.now() + Math.min(7, Math.ceil(+c.ifreq / 4)) * 864e5), ni = calNext(c);
  if (c.cstat === 'Out of tolerance') return 'oot';
  if (c.due && c.due < now || c.stamp && c.stamp < now || ni && ni < now) return 'late';
  if (c.cstat === 'Sent for calibration') return 'lab';
  if (+c.efreq && !c.due) return 'nodate';
  if (+c.ifreq && !c.ilast) return 'noint';
  return c.due && c.due <= soon || c.stamp && c.stamp <= soon || ni && ni <= wk ? 'soon' : 'ok';
}
const calForm = id => (Q.CALIB.find(f => id && new RegExp(f[1]).test(id)) || [''])[0];
const calMissing = () => !D.calib.length ? [] : Q.L04_CHECK.filter(x => !D.calib.some(c => [c.calid, c.code, c.equip, c.equip + ' ' + c.loc].some(v => new RegExp(x[1], 'i').test(v || ''))));
// P06: product made while a device was out has to be held and tested. Batches checked with it since its last good check.
function calBatches(r) {
  const good = D.calrecs.filter(x => x.asset === r.asset && x.result === 'Pass' && x.date < r.date).map(x => x.date).sort().pop() || '';
  return [...new Set(D.recs.filter(x => x.batch && toolsOf(x.form, x.data).includes(r.code) && day(x.at) >= good && day(x.at) <= r.date).map(x => x.batch))];
}

/* ---------- reading ---------- */
const batchOf = no => D.batches.find(b => b.no === no);
const recsOf = no => D.recs.filter(r => r.batch === no).sort((a, b) => a.at - b.at);
const openNcr = no => D.ncrs.filter(n => n.status !== 'Closed' && (n.batch === no || (n.suspect || []).includes(no)));

function needs(b) {
  const recs = recsOf(b.no);
  return [...Q.MIX_NEEDS[b.mixer], ...Q.ROUTES[b.route].needs].map(x => {
    const [form, stage] = x.split(':');
    const all = recs.filter(y => y.form === form), last = all[all.length - 1];
    const r = stage && last && last.pass ? all.filter(y => y.data.stage === stage).pop() : last;
    return { form, stage, rec: r, state: !r ? 'todo' : !r.pass ? 'fail' : r.checkBy ? 'ok' : 'wait' };
  });
}
function batchState(b) {
  if (b.withdrawn) return 'withdrawn';
  if (b.decision) return b.decision.result === 'RELEASED' ? 'released' : 'rejected';
  const n = needs(b);
  if (openNcr(b.no).length || n.some(x => x.state === 'fail')) return 'hold';
  return n.every(x => x.state === 'ok') ? 'ready' : 'open';
}

// Start of the current period for a scheduled check
function periodStart(every, t = Date.now()) {
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  if (every === 'w') d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  if (every === 'm') d.setDate(1);
  if (every === 'q') d.setMonth(Math.floor(d.getMonth() / 3) * 3, 1);
  return d.getTime();
}
function due(now = Date.now()) {
  const wd = new Date(now).getDay(), work = wd >= 1 && wd <= 5;
  return Object.entries(Q.F).filter(([, f]) => f.kind === 'PRP').map(([id, f]) => {
    const from = periodStart(f.every, now);
    const rec = D.recs.filter(r => r.form === id && r.at >= from && r.at <= now).pop();
    return { id, f, rec, state: rec ? 'done' : f.every === 'd' && !work ? 'off' : 'due' };
  });
}

// What Production Management is told about one job
function jobResult(j) {
  const l = D.batches.filter(b => b.job === j.id && !b.withdrawn).map(batchState);
  if (l.includes('rejected')) return 'FAIL';
  if (l.includes('hold')) return 'HOLD';
  return l.length && l.every(x => x === 'released') ? 'PASS' : '';
}
function push() {
  D.jobs.forEach(j => { const r = jobResult(j); if (r !== j.qc) { j.qc = r; j.qcAt = Date.now(); D.sync.unshift({ at: j.qcAt, dir: 'out', job: j.no, text: r || 'Cleared' }); } });
  D.sync.length = Math.min(D.sync.length, 100);
}

/* ---------- writing ---------- */
const can = (role, what) => Q.CAN[what].includes(role);
const need = (u, what) => { if (!can(u.role, what)) stop('Your role cannot do this step.', 'Peranan anda tidak boleh membuat langkah ini.'); };
const log = (u, act, ref) => { D.log.unshift({ at: Date.now(), by: u.name, act, ref }); D.log.length = Math.min(D.log.length, 400); };
function nextNo(prefix, list, t = Date.now()) {
  const d = new Date(t), p = prefix + '-' + pad(d.getFullYear() % 100) + pad(d.getMonth() + 1) + '-';
  const top = Math.max(0, ...list.filter(x => x.no.startsWith(p)).map(x => +x.no.slice(p.length)));
  return p + pad(top + 1, prefix === 'NCR' ? 2 : 3); // NCR numbers follow GFB's F42 list
}

// Checks a record without saving it. late = { at, by, sheet } for one written on an Excel sheet or on paper while the internet was down.
function vetRec(u, form, batchNo, data, remark, late) {
  need(u, 'record');
  const def = Q.F[form], b = batchNo ? batchOf(batchNo) : null;
  if (def.batch && !b) stop('Choose the batch first.', 'Pilih batch dahulu.');
  if (b && b.withdrawn) stop('Production withdrew this batch.', 'Produksi telah menarik balik batch ini.');
  if (b && b.decision) stop('This batch is already decided. Its record is locked.', 'Batch ini sudah diputuskan. Rekod dikunci.');
  data = { ...data };
  for (const f of def.fields) {
    if (!shown(f, b)) { delete data[f.k]; continue; }
    const v = data[f.k];
    // Bulk plastic is closed with a cable tie, so it has no sealing temperature
    if (f.foil && Q.FOILS[data.foil] === null && !v) continue;
    if (!f.opt && (v === undefined || v === '' || v === null)) stop('Fill in: ' + f.l.en, 'Sila isi: ' + f.l.bm);
    if (f.t === 'num' && v !== '' && v != null && (!isFinite(Number(v)) || Number(v) < 0)) stop('Enter a valid number: ' + f.l.en, 'Masukkan nombor yang sah: ' + f.l.bm);
  }
  const bad = failures(form, data, b);
  if (bad.length && !(remark || '').trim()) stop('A failed check needs a remark on what was found.', 'Semakan gagal perlukan catatan tentang apa yang dijumpai.');
  const tools = badTools(form, data);
  if (tools.length && !(remark || '').trim()) stop('The CMMS shows ' + tools.join(', ') + ' as not available. Write in the remark why it was used.', 'CMMS menunjukkan ' + tools.join(', ') + ' tidak tersedia. Tulis dalam catatan mengapa ia digunakan.');
  if (late) {
    if (!(late.by || '').trim()) stop('Fill in who did the check.', 'Isi siapa yang membuat semakan.');
    if (!late.at || isNaN(late.at)) stop('Fill in the date and time of the check.', 'Isi tarikh dan masa semakan.');
    if (late.at > Date.now() + 12e4) stop('The date and time of the check are in the future.', 'Tarikh dan masa semakan adalah pada masa hadapan.');
    if (late.at < Date.now() - LATE_DAYS * 864e5) stop('The check is more than ' + LATE_DAYS + ' days old. Look at the date again.', 'Semakan ini melebihi ' + LATE_DAYS + ' hari. Semak semula tarikhnya.');
    if (D.recs.some(x => sameRec(x, form, batchNo || '', data, late.at))) stop('This check is already in the QMS.', 'Semakan ini sudah ada dalam QMS.');
  }
  return { def, data, bad, tools };
}
const LATE_DAYS = 31, MIN = t => Math.floor(t / 6e4);
// The same check entered twice: same form, batch, minute and machine (for material lots also the same material and lot)
const sameRec = (x, form, batch, data, at) => x.form === form && x.batch === batch && MIN(x.at) === MIN(at) && ['eq', 'material', 'lot'].every(k => (x.data[k] || '').toLowerCase() === (data[k] || '').toLowerCase());
function saveRec(u, form, batchNo, raw, remark, late, at = late ? late.at : Date.now()) {
  const { def, data, bad, tools } = vetRec(u, form, batchNo, raw, remark, late);
  const r = { id: ++D.seq, form, batch: batchNo || '', data: { ...data }, remark: (remark || '').trim(), pass: !bad.length, at, by: late ? late.by.trim() : u.name, bad: bad.map(f => f.k), tools };
  if (late) Object.assign(r, { keyBy: u.name, keyAt: Date.now(), sheet: late.sheet || null });
  // Everything passed through this detector since its last good test is suspect
  if (form === 'ccp3' && late) D.recs.filter(x => x.form === 'ccp3' && !x.pass && x.at > at && x.since <= at && !x.suspect.includes(batchNo)).forEach(x => {
    // entered after the failure was recorded, but done before it, so this batch belongs to the ones to hold
    x.suspect.push(batchNo); const n = D.ncrs.find(y => y.no === x.ncr); if (n && n.status !== 'Closed' && n.suspect !== x.suspect) n.suspect.push(batchNo);
  });
  if (bad.length && form === 'ccp3') {
    const good = D.recs.filter(x => x.form === 'ccp3' && x.pass && x.at < at).sort((a, b) => a.at - b.at).pop();
    r.since = good ? good.at : 0;
    r.suspect = [...new Set([batchNo, ...D.recs.filter(x => x.form === 'ccp3' && x.at >= r.since && x.at <= at).map(x => x.batch)])];
  }
  D.recs.push(r);
  log(u, (r.pass ? 'Recorded ' : 'Recorded FAIL ') + def.no, batchNo || def.no);
  if (!r.pass && !def.soft) {
    const n = {
      id: ++D.seq, no: nextNo('NCR', D.ncrs, late ? Date.now() : at), src: def.kind === 'PRP' ? 'PRP' : 'CCP', form, rec: r.id, batch: batchNo || '',
      desc: def.no + ' ' + def.name.en + ': ' + bad.map(f => f.l.en + ' = ' + (data[f.k] === 'N' ? 'No' : data[f.k])).join('; ') + '. ' + r.remark,
      ...ncrNew(batchNo ? 'WIP' : 'NONE', batchNo ? 'Red' : '', '', late ? Date.now() : at), at: late ? Date.now() : at, by: u.name,
    };
    if (r.suspect) n.suspect = r.suspect;
    D.ncrs.push(n); r.ncr = n.no; log(u, 'Opened automatically', n.no);
  }
  save(); return r;
}
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function checkRec(u, id) {
  need(u, 'check'); const r = D.recs.find(x => x.id === id);
  if (r.checkBy) stop('Already checked.', 'Sudah disemak.');
  if ([r.by, r.keyBy].some(n => n && same(n, u.name))) stop('You recorded this, so someone else must check it.', 'Anda yang merekod, jadi orang lain perlu menyemak.');
  r.checkBy = u.name; r.checkAt = Date.now(); log(u, 'Checked ' + Q.F[r.form].no, r.batch || Q.F[r.form].no); save();
}
function verifyRec(u, id) {
  need(u, 'verify'); const r = D.recs.find(x => x.id === id);
  if (!r.checkBy) stop('It must be checked first.', 'Perlu disemak dahulu.');
  if (r.verifyBy) stop('Already verified.', 'Sudah disahkan.');
  if ([r.by, r.keyBy, r.checkBy].some(n => n && same(n, u.name))) stop('You recorded or checked this, so someone else must verify it.', 'Anda merekod atau menyemak ini, jadi orang lain perlu mengesahkan.');
  r.verifyBy = u.name; r.verifyAt = Date.now(); log(u, 'Verified ' + Q.F[r.form].no, r.batch || Q.F[r.form].no); save();
}
function decide(u, no, result, note) {
  need(u, 'release'); const b = batchOf(no);
  if (b.decision) stop('Already decided.', 'Sudah diputuskan.');
  if (result === 'RELEASED' && batchState(b) !== 'ready') stop('Cannot release: every check must pass and be checked, and every NCR closed.', 'Tidak boleh dilepaskan: semua semakan mesti lulus dan disemak, dan semua NCR ditutup.');
  if (result === 'REJECTED' && !(note || '').trim()) stop('Give the reason for rejecting.', 'Nyatakan sebab penolakan.');
  b.decision = { result, note: (note || '').trim(), by: u.name, at: Date.now() };
  log(u, result === 'RELEASED' ? 'Released batch' : 'Rejected batch', no); save();
}
function setRoute(u, no, x) {
  need(u, 'check'); const b = batchOf(no);
  if (recsOf(no).length) stop('Checks have started, so this can no longer change.', 'Semakan sudah bermula, jadi ini tidak boleh ditukar lagi.');
  Object.assign(b, { route: x.route, mixer: x.mixer, group: x.group }); log(u, 'Set packing route and product group', no); save();
}
// P19: product held in the process gets a red tag. F42: two weeks to answer
const ncrNew = (what, tag, to, at = Date.now()) => ({ what, tag, to, dispo: '', contain: '', cause: '', correct: '', prevent: '', owner: '', dueDate: day(at + 14 * 864e5), status: 'Open' });
function addNcr(u, x) {
  need(u, 'ncr');
  if (!Q.NCR_WHAT[x.what]) stop('Choose what is affected.', 'Pilih apa yang terlibat.');
  if (!(x.to || '').trim()) stop('Fill in who the NCR is issued to.', 'Isi NCR ini dikeluarkan kepada siapa.');
  if (x.what !== 'NONE' && !Q.NCR_TAG[x.tag]) stop('Choose the colour tag on the product.', 'Pilih tag warna pada produk.');
  if (!(x.desc || '').trim()) stop('Describe the problem.', 'Terangkan masalah.');
  if (x.batch && !batchOf(x.batch)) stop('Batch number not found.', 'No. batch tidak dijumpai.');
  if (x.batch && batchOf(x.batch).decision?.result === 'RELEASED' && x.src !== 'COMPLAINT') stop('This batch is already released. Use Customer complaint, or leave the batch empty.', 'Batch ini sudah dilepaskan. Guna Aduan pelanggan, atau kosongkan batch.');
  const n = { id: ++D.seq, no: nextNo('NCR', D.ncrs), src: x.src, form: '', batch: x.batch || '', desc: x.desc.trim(), ...ncrNew(x.what, x.what === 'NONE' ? '' : x.tag, x.to.trim()), at: Date.now(), by: u.name };
  D.ncrs.push(n); log(u, 'Raised', n.no); save(); return n;
}
const NCR_F = ['contain', 'cause', 'correct', 'prevent', 'owner', 'dueDate'], NCR_G = { what: 'NCR_WHAT', tag: 'NCR_TAG' };
function saveNcr(u, no, x, submit) {
  need(u, 'ncrAction'); const n = D.ncrs.find(y => y.no === no);
  if (n.status === 'Closed') stop('This NCR is closed.', 'NCR ini sudah ditutup.');
  NCR_F.forEach(k => { n[k] = (x[k] || '').trim(); });
  for (const k in NCR_G) if (x[k] != null) { if (x[k] && !Q[NCR_G[k]][x[k]]) stop('Choose from the list.', 'Pilih daripada senarai.'); n[k] = x[k]; }
  if (x.to != null) n.to = x.to.trim();
  if (n.what === 'NONE') n.tag = '';
  if (submit) {
    if (NCR_F.some(k => !n[k]) || !n.what || n.what !== 'NONE' && !n.tag) { save(); stop('Fill in every part before sending for verification.', 'Isi semua bahagian sebelum hantar untuk pengesahan.'); }
    n.status = 'Verify'; n.actionBy = u.name; n.actionAt = Date.now(); log(u, 'Sent for verification', no);
  } else { if (n.status === 'Open') n.status = 'Action'; log(u, 'Updated', no); }
  save();
}
// The Food Safety Team Leader decides what happens to the product (P19)
function closeNcr(u, no, ok, note, dispo) {
  need(u, 'ncrClose'); const n = D.ncrs.find(y => y.no === no);
  if (n.status !== 'Verify') stop('The action must be sent for verification first.', 'Tindakan perlu dihantar untuk pengesahan dahulu.');
  if (n.actionBy === u.name) stop('You wrote the action, so someone else must verify it.', 'Anda menulis tindakan ini, jadi orang lain perlu mengesahkan.');
  if (!(note || '').trim()) stop('Write what you checked.', 'Tulis apa yang anda semak.');
  if (ok && n.what && n.what !== 'NONE' && !Q.NCR_DISPO[dispo]) stop('Decide what happens to the product.', 'Putuskan apa yang dibuat dengan produk.');
  if (ok) n.dispo = n.what === 'NONE' ? '' : dispo || '';
  n.verifyNote = note.trim(); n.closeBy = u.name; n.closeAt = Date.now(); n.status = ok ? 'Closed' : 'Action';
  log(u, ok ? 'Closed' : 'Returned for more action', no); save();
}
function addDcn(u, x) {
  need(u, 'dcn');
  for (const k of ['title', 'desc', 'reason', 'eff']) if (!(x[k] || '').trim()) stop('Fill in every part of the notice.', 'Isi semua bahagian notis.');
  if (x.type !== 'New' && x.doc === '') stop('Choose the document.', 'Pilih dokumen.');
  if (x.type !== 'New' && D.docs[x.doc][6]) stop('This document is obsolete.', 'Dokumen ini sudah lapuk.');
  if (x.type !== 'New' && openDcn(x.doc)) stop('This document already has an open change notice: ' + openDcn(x.doc).no, 'Dokumen ini sudah ada notis perubahan terbuka: ' + openDcn(x.doc).no);
  if (x.type === 'New') {
    if (!(x.newNo || '').trim()) stop('Enter the new document number.', 'Isi nombor dokumen baharu.');
    if (D.docs.some(d => !d[6] && d[0].toLowerCase() === x.newNo.trim().toLowerCase())) stop('This document number is already used.', 'Nombor dokumen ini sudah digunakan.');
    if (x.tplk && (!Q.TPL[x.tplk] || tplDoc(x.tplk) >= 0)) stop('This print form is already registered.', 'Borang cetak ini sudah didaftarkan.');
  }
  const n = { id: ++D.seq, no: nextNo('DCN', D.dcns), tplk: '', tpl: null, also: '', ...x, status: 'Requested', by: u.name, at: Date.now() };
  D.dcns.push(n); log(u, 'Requested', n.no); save(); return n;
}
function stepDcn(u, no, ok) {
  const n = D.dcns.find(y => y.no === no), first = n.status === 'Requested';
  if (!first && n.status !== 'Confirmed') stop('This notice is finished.', 'Notis ini sudah selesai.');
  need(u, first ? 'dcnConfirm' : 'dcnApprove');
  if (first && n.by === u.name) stop('You raised this notice, so someone else must confirm it.', 'Anda membuat notis ini, jadi orang lain perlu mengesahkan.');
  if (!ok) n.status = 'Rejected';
  else if (first) { n.status = 'Confirmed'; n.confirmBy = u.name; }
  else {
    n.status = 'Approved'; n.approveBy = u.name;
    if (n.type === 'New') {
      D.docs.push([n.newNo, n.title, '00', n.eff, n.group || 'Form', '', '', n.tplk || '']); n.newRev = '00'; n.doc = D.docs.length - 1;
      if (n.tplk) D.tpls.push({ k: n.tplk, rev: '00', eff: n.eff, ...(n.tpl || tplText(n.tplk)) });
    } else {
      const d = D.docs[n.doc]; n.oldRev = d[2]; n.oldEff = d[3];
      if (n.type === 'Revise') {
        const ks = tplsOf(n.doc), rev = pad((+d[2] || 0) + 1);
        // The old wording is kept, so a record made before the change still prints on the revision it was made on
        for (const k of ks) { const old = tplText(k); if (!D.tpls.some(t => t.k === k)) D.tpls.push({ k, rev: d[2], eff: d[3], ...old }); D.tpls.push({ k, rev, eff: n.eff, ...(n.tpl && (k === n.tplk || !n.tplk) ? n.tpl : old) }); }
        d[2] = rev; d[3] = n.eff; if (n.tpl && ks.length === 1) d[1] = n.tpl.title;
      } else d[6] = 'Obsolete';
      n.newRev = d[2];
    }
  }
  log(u, n.status, no); save();
}

/* ---------- controlled print templates, copies and print log (H04) ---------- */
const openDcn = i => D.dcns.find(n => n.doc === i && n.type !== 'New' && ['Requested', 'Confirmed'].includes(n.status));
const tplDoc = k => { const i = D.docs.findIndex(d => d[7] === k); return i >= 0 ? i : Q.TPL[k].doc ? D.docs.findIndex(d => d[0] === Q.TPL[k].doc) : -1; };
const tplsOf = i => Object.keys(Q.TPL).filter(k => !Q.TPL[k].lib && tplDoc(k) === i);
// A form that prints one sheet carries the title registered in the master list
const tplText = k => { const h = D.tpls.filter(x => x.k === k).pop(), t = h || Q.TPL[k], i = tplDoc(k); return { title: !h && i >= 0 && tplsOf(i).length === 1 ? D.docs[i][1] : t.title, note: t.note, sign: [...t.sign] }; };
// The template in force on a day: revision, effective date and wording
function tplAt(k, on = day(Date.now())) {
  const i = tplDoc(k), d = D.docs[i], h = D.tpls.filter(x => x.k === k);
  if (!d) return { ...tplText(k), no: '', rev: Q.TPL[k].rev || '', eff: Q.TPL[k].eff || '', state: 'none' };
  // A library page prints on the revision its layout belongs to. Once the master list moves past it, printing waits for the new layout.
  const l = Q.TPL[k]; if (l.lib) return { ...tplText(k), rev: l.rev, eff: l.rev === d[2] ? d[3] : l.eff, no: d[0], doc: i, state: d[6] ? 'obsolete' : +l.rev < +d[2] ? 'stale' : 'ok' };
  const t = h.filter(x => !x.eff || x.eff <= on).pop() || h[0] || { ...tplText(k), rev: d[2], eff: d[3] };
  return { title: t.title, note: t.note, sign: t.sign, rev: t.rev, eff: t.eff, no: d[0], doc: i, state: d[6] ? 'obsolete' : 'ok' };
}
function issueCopy(u, doc, loc, to) {
  need(u, 'docs'); const d = D.docs[doc];
  if (!d || d[6]) stop('This document is obsolete.', 'Dokumen ini sudah lapuk.');
  if (d[4] === 'Form') stop('Forms are not issued as controlled copies (H04).', 'Borang tidak diedarkan sebagai salinan terkawal (H04).');
  if (!Q.LOCS.includes(loc)) stop('Choose the place.', 'Pilih tempat.');
  if (!(to || '').trim()) stop('Fill in who received it.', 'Isi siapa yang menerima.');
  if (D.copies.some(c => c.doc === doc && c.loc === loc && !c.back)) stop('Collect the old copy at this place first.', 'Ambil salinan lama di tempat ini dahulu.');
  D.copies.push({ id: ++D.seq, doc, rev: d[2], loc, to: to.trim(), at: Date.now(), by: u.name, back: 0, backBy: '' }); log(u, 'Issued a copy', d[0]); save();
}
function backCopy(u, id) {
  need(u, 'docs'); const c = D.copies.find(x => x.id === id);
  if (!c || c.back) stop('This copy was already collected.', 'Salinan ini sudah diambil.');
  c.back = Date.now(); c.backBy = u.name; log(u, 'Collected a copy', D.docs[c.doc][0]); save();
}
// The paper form in use is newer than the master list says
const behind = d => { const p = Q.PAPER[d[0]]; return p && !d[6] && +p[0] > +d[2] ? p : null; };
const oldCopies = () => D.copies.filter(c => !c.back && (c.rev !== D.docs[c.doc][2] || D.docs[c.doc][6]));
function logPrint(u, k, ref, rev) {
  need(u, 'print'); const t = Q.TPL[k] && tplAt(k);
  if (!t || t.state === 'none') stop('This print form is not registered yet, so it cannot be printed.', 'Borang cetak ini belum didaftarkan, jadi ia tidak boleh dicetak.');
  if (t.state === 'obsolete') stop('This document is obsolete.', 'Dokumen ini sudah lapuk.');
  if (t.state === 'stale') stop('The master list has a newer revision. Load the new layout first.', 'Senarai induk mempunyai semakan lebih baharu. Muatkan susun atur baharu dahulu.');
  const p = { no: nextNo('PRN', D.prints), k, docNo: t.no, rev, ref, at: Date.now(), by: u.name };
  D.prints.push(p); save(); return p;
}

// Allergens from H08 for a product name. Every variety whose name appears counts, because the same flavour is in several series.
function allergens(name) {
  const n = ' ' + name.toLowerCase().replace(/soya/g, 'soy').replace(/[^a-z]+/g, ' ') + ' ';
  const hit = Q.PROD.filter(p => p[3].some(v => n.includes(' ' + v.toLowerCase().replace(/[^a-z]+/g, ' ').trim() + ' ')));
  return { series: hit.map(p => p[0]), list: [...new Set(hit.flatMap(p => p[2]))] };
}

// A field the app works out itself. Same as qms_calc() in SQL.
const round = (n, d) => String(Math.round(n * 10 ** d + 1e-9) / 10 ** d);
const ticks = v => (v || '').split(' | ').filter(Boolean).length;
function calc(f, x) {
  const n = k => num(x[k]), two = k => k && k.every(z => (x[z] ?? '') !== '');
  if (f.sum) return f.sum.some(k => x[k]) ? String(f.sum.reduce((a, k) => a + (+x[k] || 0), 0)) : '';
  if (f.sub) return two(f.sub) ? round(n(f.sub[0]) - n(f.sub[1]), 3) : '';
  if (f.pct) return two(f.pct) && n(f.pct[1]) ? round(n(f.pct[0]) / n(f.pct[1]) * 100, 1) : '';
  if (f.over) return n(f.over) === null ? '' : n(f.over) > f.max ? 'Y' : 'N';
  if (f.grid) return f.map[f.grid.map(k => x[k] || '').join('')] || '';
  if (f.est) return round(ticks(x[f.est[0]]) / 2 * ticks(x[f.est[1]]), 1); // half the likelihood ticks x the consequence ticks
  if (f.step) return n(f.step) === null ? '' : f.at.find(a => n(f.step) >= a[0])[1];
  if (f.rd) return x[f.rd] ? 'RD' + x[f.rd].replace(/-/g, '') : ''; // P20: receiving date
  return '';
}
// Fields that become required because of another answer
const mustFill = (def, x, status) => (def.must || []).filter(m => (!m.at || m.at.includes(status)) && Object.entries(m.when).every(([k, v]) => v.includes(x[k])));
// Registers. Same rule as op 'reg' in SQL.
// late = { by, sheet } when it was written on a sheet while the internet was down
function saveReg(u, kind, no, data, status, late, dry) {
  const def = Q.REG[kind], old = no && D.regs.find(x => x.no === no);
  if (!def.edit.includes(u.role)) stop('Your role cannot do this step.', 'Peranan anda tidak boleh membuat langkah ini.');
  if (old && def.final.includes(old.status)) stop('This record is closed.', 'Rekod ini sudah ditutup.');
  if (!def.status[status]) stop('Choose the status.', 'Pilih status.');
  if ([...def.final, ...(def.guard || [])].includes(status) && status !== old?.status && !(def.by?.[status] || def.close).includes(u.role)) stop('Your role cannot set this status.', 'Peranan anda tidak boleh menetapkan status ini.');
  const x = {};
  for (const f of def.fields) {
    if (f.t === 'calc') { x[f.k] = calc(f, { ...data, ...x }); if (+x[f.k] < 0) stop('Enter a valid number: ' + f.l.en, 'Masukkan nombor yang sah: ' + f.l.bm); continue; }
    const v = String(data[f.k] ?? '').trim(), must = !f.opt || (def.needs?.[status] || []).includes(f.k);
    if (must && !v) stop('Fill in: ' + f.l.en, 'Sila isi: ' + f.l.bm);
    if (v && f.t === 'num' && (!isFinite(+v) || +v < 0 || f.max && +v > f.max)) stop('Enter a valid number: ' + f.l.en, 'Masukkan nombor yang sah: ' + f.l.bm);
    if (v && f.t === 'batch' && !batchOf(v)) stop('Batch number not found.', 'No. batch tidak dijumpai.');
    x[f.k] = v;
  }
  const lab = k => def.fields.find(f => f.k === k).l;
  for (const m of mustFill(def, x, status)) {
    if (!x[m.k]) stop('Fill in: ' + lab(m.k).en, 'Sila isi: ' + lab(m.k).bm);
    if (m.is && x[m.k] !== m.is) stop('This must be Yes first: ' + lab(m.k).en, 'Ini mesti Ya dahulu: ' + lab(m.k).bm);
  }
  if (def.full?.at.includes(status) && ticks(x[def.full.k]) < def.fields.find(f => f.k === def.full.k).opts.length) stop('Every step must be ticked first.', 'Semua langkah mesti ditanda dahulu.');
  if (def.pass?.includes(status) && def.fields.some(f => f.t === 'yn' && x[f.k] === 'N' || f.clear && x[f.k])) stop('Something failed a check, so this cannot be accepted. Choose another status.', 'Ada semakan yang gagal, jadi ini tidak boleh diterima. Pilih status lain.');
  if (def.approved && def.pass.includes(status) && u.role !== 'fstl' && !supplierOk(x[def.approved])) stop('This supplier is not approved in L03. Only the Food Safety Team Leader can accept it (P04).', 'Pembekal ini tidak diluluskan dalam L03. Hanya Ketua Pasukan Keselamatan Makanan boleh menerima (P04).');
  const least = def.least?.[status]; if (least && +x[least[0]] < least[1]) stop('The total is below ' + least[1] + ', so this status cannot be chosen.', 'Jumlah di bawah ' + least[1] + ', jadi status ini tidak boleh dipilih.');
  if (late && !(late.by || '').trim()) stop('Fill in who did the check.', 'Isi siapa yang membuat semakan.');
  if (late && D.regs.some(r => r.kind === kind && r.late && JSON.stringify(r.data) === JSON.stringify(x))) stop('This record is already in the QMS.', 'Rekod ini sudah ada dalam QMS.');
  if (dry) return null;
  const r = old || { id: ++D.seq, kind, no: nextNo(def.pre, D.regs), at: Date.now(), by: u.name, ncr: '' };
  if (old) {
    note(u, r, { ...x, status }, { ...r.data, status: r.status });
    // A supplier's new name follows through to its materials
    if (kind === 'suppliers' && r.data.name !== x.name) D.regs.filter(m => m.kind === 'materials' && m.data.supplier.toLowerCase() === r.data.name.toLowerCase()).forEach(m => { const d = { ...m.data, supplier: x.name }; note(u, m, d, m.data); m.data = d; });
  }
  Object.assign(r, { data: x, status }); if (late) r.late = { by: late.by.trim(), sheet: late.sheet || null }; if (!old) D.regs.push(r);
  if (def.ncr && !r.ncr && def.ncr.v.includes(def.ncr.k === 'status' ? status : x[def.ncr.k])) {
    const mf = def.fields.find(f => f.k === def.main), n = { id: ++D.seq, no: nextNo('NCR', D.ncrs), src: def.ncr.src, form: '', batch: x.batch || '', desc: r.no + ' ' + (mf.t === 'sel' ? mf.opts[x[def.main]].en : x[def.main]) + ': ' + (x.desc || [x.supplier, x.lot, x.remark].filter(Boolean).join(', ')), ...ncrNew(def.ncr.what, { Repack: 'Blue', Return: 'Orange', Rejected: 'Red', Hold: 'Yellow' }[status] || 'Red', def.ncr.src === 'SUPPLIER' ? x.supplier : ''), at: Date.now(), by: u.name };
    D.ncrs.push(n); r.ncr = n.no;
  }
  log(u, old ? 'Updated' : 'Added', r.no); save(); return r;
}
// Change history of a record: {field: [old, new]}
function note(u, r, now, was) {
  const ch = {}; for (const k in now) if ((now[k] || '') !== (was[k] || '')) ch[k] = [was[k] || '', now[k] || ''];
  if (Object.keys(ch).length) (r.hist ||= []).push({ at: Date.now(), by: u.name, ch });
}
/* ---------- sheets filled in while the internet was down ---------- */
// The preview keeps only the name. The live version stores the file, so every late record can be traced to its paper.
function addSheet(u, file, sha, how) {
  need(u, 'record'); const old = D.sheets.find(s => s.sha === sha); if (old) return { ...old, again: true };
  const s = { id: ++D.seq, name: file.name, size: file.size, sha, how, at: Date.now(), by: u.name }; D.sheets.push(s); log(u, 'Uploaded a sheet', file.name); save(); return s;
}
const ofSheet = id => D.recs.filter(r => r.sheet === id).length + D.regs.filter(r => r.late?.sheet === id).length;
/* ---------- PDFs of a material or supplier ---------- */
// The preview keeps only the name of the file. The live version stores the PDF itself.
const filesOf = no => D.files.filter(f => f.ref === no && !f.void);
// The PDF that belongs to the date now on the record
const fileNow = (r, kind) => { const k = Q.REG[r.kind].files[kind].k; return filesOf(r.no).filter(f => f.kind === kind && (!k || f.date === r.data[k])).pop(); };
function addFile(u, no, kind, file, x) {
  const r = D.regs.find(g => g.no === no), def = r && Q.REG[r.kind], F = def?.files?.[kind];
  if (!F) stop('Record not found.', 'Rekod tidak dijumpai.');
  if (!def.edit.includes(u.role)) stop('Your role cannot do this step.', 'Peranan anda tidak boleh membuat langkah ini.');
  if (!file?.name) stop('Choose the PDF file.', 'Pilih fail PDF.');
  if (!/\.pdf$/i.test(file.name)) stop('Only PDF files can be uploaded.', 'Hanya fail PDF boleh dimuat naik.');
  if (file.size > 10485760) stop('The file is larger than 10 MB.', 'Fail melebihi 10 MB.');
  if (F.k && !x.date) stop('Fill in: ' + F.dl.en, 'Sila isi: ' + F.dl.bm);
  if (kind === 'spec' && x.date > day(Date.now())) stop('The specification date cannot be in the future.', 'Tarikh spesifikasi tidak boleh pada masa hadapan.');
  const f = { id: ++D.seq, ref: no, kind, name: file.name, size: file.size, date: x.date || '', note: (x.note || '').trim(), prev: F.k ? r.data[F.k] || '' : '', at: Date.now(), by: u.name, void: '' };
  D.files.push(f);
  if (F.k && x.date >= (r.data[F.k] || '')) {
    const d = { ...r.data, [F.k]: x.date }; for (const k of F.with) if (x[k] != null) d[k] = x[k].trim();
    const t = (d.docs || '').split(' | ').filter(Boolean); if (!t.includes(F.tick)) d.docs = [...t, F.tick].join(' | ');
    note(u, r, d, r.data); r.data = d;
  }
  log(u, 'Uploaded ' + kind, no); save(); return f;
}
// Taking out a wrong upload keeps it in the list with the reason. The date goes back to the PDF before it.
function voidFile(u, id, why) {
  const f = D.files.find(x => x.id === id && !x.void), r = f && D.regs.find(g => g.no === f.ref), def = r && Q.REG[r.kind], k = def?.files[f.kind].k;
  if (!f) stop('This file was already taken out.', 'Fail ini sudah dikeluarkan.');
  if (!def.edit.includes(u.role)) stop('Your role cannot do this step.', 'Peranan anda tidak boleh membuat langkah ini.');
  if (!(why || '').trim()) stop('Fill in the reason.', 'Isi sebab.');
  Object.assign(f, { void: why.trim(), voidBy: u.name });
  if (k && r.data[k] === f.date) {
    const same = D.files.filter(x => x.ref === f.ref && x.kind === f.kind), left = same.filter(x => !x.void).map(x => x.date).sort().pop(), d = { ...r.data, [k]: [left || '', same[0].prev].sort().pop() };
    note(u, r, d, r.data); r.data = d;
  }
  log(u, 'Took out a file', f.ref); save();
}
// Specification over 5 years old and not confirmed by the supplier since
function specOld(r) {
  const o = Q.REG[r.kind].old, d = o && r.data[o.k]; if (!d || !Q.REG[r.kind].dueIn.includes(r.status)) return false;
  const t = new Date(); t.setFullYear(t.getFullYear() - o.y); return [d, r.data[o.ok] || ''].sort().pop() < day(t.getTime());
}
const supplierOk = n => D.regs.some(r => r.kind === 'suppliers' && r.status === 'Approved' && r.data.name.toLowerCase() === String(n || '').trim().toLowerCase());
// Whole registers some roles do not get (food defence)
const sees = (role, k) => !Q.REG[k].see || Q.REG[k].see.includes(role);
// Deliveries and batches behind a supplier lot number or a GFB receiving code (P20). One code covers every material received that day.
function lotFind(q) {
  q = String(q || '').trim().toLowerCase(); if (!q) return { inc: [], recs: [] };
  const inc = D.regs.filter(r => r.kind === 'incoming' && [r.data.lot, r.data.rd].some(v => (v || '').toLowerCase() === q)), lots = [q, ...inc.map(r => r.data.lot.toLowerCase())];
  return { inc, recs: D.recs.filter(r => r.form === 'lot' && lots.includes(r.data.lot.toLowerCase())) };
}
// Late or nearly late: 'late', 'soon' (30 days) or ''
function regDue(r) {
  const def = Q.REG[r.kind], d = def.due && r.data[def.due];
  if (!d || def.final.includes(r.status) || def.dueIn && !def.dueIn.includes(r.status)) return '';
  return d < day(Date.now()) ? 'late' : d <= day(Date.now() + 30 * 864e5) ? 'soon' : '';
}

/* ---------- job details arriving from Production Management ---------- */
const groupOf = p => /belgian/i.test(p) ? 'belgian' : /choc|mocha|cocoa/i.test(p) ? 'choc' : 'other';
const mixerOf = m => /^IBC/i.test(m) ? 'ibc' : /^DRUM/i.test(m) ? 'drum' : 'none';
const routeOf = (m, bulk) => /REPACK/i.test(m) ? 'repack' : bulk || /BULK/i.test(m) ? 'bulk' : /AUTO/i.test(m) ? 'auto' : 'semi';
const WATCH = ['product', 'machine', 'bulk', 'qty', 'plan'];
// j: {id, no, product, machine, bulk, qty, plan, status, mix: [batch numbers]}. Same rule as qms_job_in() in SQL.
function jobIn(j, at = Date.now()) {
  const live = !['PLANNING', 'CANCELLED'].includes(j.status);
  let old = D.jobs.find(x => x.id === j.id);
  if (!old && !live) return;
  const nos = j.mix.length ? j.mix : [j.no];
  if (!old) { old = { id: j.id, qc: '', at }; D.jobs.push(old); D.sync.unshift({ at, dir: 'in', job: j.no, text: 'Released, ' + nos.length + ' batch' + (nos.length > 1 ? 'es' : '') }); }
  else {
    const ch = WATCH.filter(k => String(old[k]) !== String(j[k]));
    const started = D.recs.some(r => nos.includes(r.batch));
    if (ch.length) { D.sync.unshift({ at, dir: 'in', job: j.no, text: 'Changed: ' + ch.join(', ') }); if (started) { old.changed = ch; old.changedAt = at; } }
    if (old.status !== j.status && !live) D.sync.unshift({ at, dir: 'in', job: j.no, text: j.status === 'CANCELLED' ? 'Cancelled' : 'Back to planning' });
  }
  Object.assign(old, { no: j.no, product: j.product, machine: j.machine, bulk: !!j.bulk, qty: j.qty, plan: j.plan, status: j.status });
  nos.forEach(no => {
    let b = batchOf(no);
    if (!b) D.batches.push(b = { no, job: j.id, at });
    const fresh = !b.product, untouched = !recsOf(no).length;
    if (!b.decision) { b.w = j.no; b.product = j.product; b.kg = j.qty; b.plan = j.plan; b.withdrawn = !live; }
    if (fresh || untouched && ['machine', 'product', 'bulk'].some(k => b.src?.[k] !== j[k])) Object.assign(b, { group: groupOf(j.product), mixer: mixerOf(j.machine), route: routeOf(j.machine, j.bulk) });
    b.src = { machine: j.machine, product: j.product, bulk: j.bulk };
  });
  D.batches.filter(b => b.job === j.id && !nos.includes(b.no) && !b.decision).forEach(b => { b.withdrawn = true; });
}
function ackChange(u, id) { need(u, 'check'); const j = D.jobs.find(x => x.id === id); j.changed = null; log(u, 'Read the change from Production', j.no); save(); }
// Preview only: stands in for the planner's Release button
function simulate(kind) {
  const n = 9001 + Math.max(...D.jobs.map(j => j.id)) - 9000, top = Math.max(...D.batches.map(b => +b.no)), open = D.jobs.filter(j => !['PLANNING', 'CANCELLED'].includes(j.status) && j.qc !== 'PASS');
  if (kind === 'release') jobIn({ id: n, no: 'W-' + n, product: 'Hazelnut chocolate', machine: 'IBC 500KG AUTO', bulk: false, qty: 500, plan: day(Date.now()), status: 'RELEASED', mix: [String(top + 1), String(top + 2)] });
  if (kind === 'change' && open.length) { const j = open[open.length - 1]; jobIn({ ...j, qty: j.qty - 50, mix: D.batches.filter(b => b.job === j.id && !b.withdrawn).map(b => b.no) }); }
  save();
}

/* ---------- made-up sample records ---------- */
function seed() {
  const now = Date.now(), H = 3600e3;
  // Steps back over weekends so sample work falls on working days
  const back = (days, h, m = 0) => { const d = new Date(now); while (days > 0) { d.setDate(d.getDate() - 1); if (d.getDay() % 6) days--; } d.setHours(h, m, 0, 0); return d.getTime(); };
  D = { v: 1, seq: 0, docs: window.QMS_DOCS.map(x => [...x]), jobs: [], sync: [], batches: [], recs: [], ncrs: [], dcns: [], tpls: [], copies: [], prints: [], regs: [], files: [], sheets: [], log: [], verify: {}, lab: {},
    equip: window.QMS_EQUIP.map(([code, name, loc, status, due]) => ({ code, name, loc, status, due })), equipAt: now, calAt: now, trainAt: now,
    calib: window.QMS_CALIB.map(([asset, code, calid, equip, range, tol, loc, status, cstat, ifreq, ilast, efreq, due, stamp]) => ({ asset, code, calid, equip, range, tol, loc, status, cstat, ifreq, ilast, efreq, due, stamp })),
    calrecs: [['cal-sm02', 'SM02', 'SM02', 'Internal', 1, 'Fail', ''], ['fa-9-6009-0033', '9-6009-0033', 'PM01', 'Internal', 1, 'Pass', ''], ['cal-sm02', 'SM02', 'SM02', 'Internal', 88, 'Pass', ''], ['fa-9-6009-0034', '9-6009-0034', 'REF03', 'Internal', 20, 'Pass', ''], ['fa-6-6606-0026-1', '6-6606-0026-1', 'WS60/01', 'External', 176, 'Pass', 'CERT-SAMPLE-1']].map(([asset, code, calid, kind, ago, result, cert], i) => ({ id: '', no: 'SAMPLE-' + (i + 1), asset, code, calid, kind, date: day(now - ago * 864e5), result, cert })),
    training: [
      { id: '', title: 'Food safety and GMP (sample)', category: 'Food Safety / HACCP / GMP', from: day(now - 340 * 864e5), to: day(now - 340 * 864e5), provider: 'Internal', people: 24, until: day(now + 25 * 864e5) },
      { id: '', title: 'Metal detector test (sample)', category: 'Machine / Equipment Operation', from: day(now - 60 * 864e5), to: day(now - 60 * 864e5), provider: 'Internal', people: 8, until: '' },
      { id: '', title: 'Halal awareness (sample)', category: 'Halal', from: day(now - 21 * 864e5), to: day(now - 20 * 864e5), provider: 'External trainer', people: 31, until: day(now + 1075 * 864e5) }] };
  const J = (id, product, machine, qty, at, mix, status) => jobIn({ id, no: 'W-' + id, product, machine, bulk: false, qty, plan: day(at), status, mix }, at);
  // Ten earlier working days, so the charts have something to show
  const HIST = [['Vanilla latte', 'IBC 500KG AUTO', 500], ['Coffee premix', 'DRUM 250KG', 250], ['Matcha milk tea', 'IBC 500KG AUTO', 500]];
  for (let i = 0; i < 30; i++) { const h = HIST[i % 3]; J(8901 + i, h[0], h[1], h[2], back(12 - Math.floor(i / 3), 9 + i % 3 * 2), [String(90001 + i)], 'CLOSED'); }
  J(9001, 'Chocolate premix', 'IBC 500KG AUTO', 500, back(2, 9), ['90101'], 'DONE');
  J(9002, 'Vanilla soft serve', 'DRUM 250KG', 250, back(2, 10), ['90102'], 'TRANSFERRED');
  J(9003, 'Matcha milk tea', 'IBC 500KG AUTO', 500, back(1, 9), ['90103', '90104'], 'IN PROCESS');
  J(9004, 'Belgian chocolate', 'DRUM 250KG', 250, back(1, 13), ['90105'], 'IN PROCESS');
  J(9005, 'Soya pudding', 'DRUM 250KG', 100, now - 5 * H, ['90106'], 'IN PROCESS');
  J(9006, 'Coffee premix', 'IBC 500KG AUTO', 500, now - 3 * H, ['90107'], 'IN PROCESS');
  J(9007, 'Mango fruit premix', 'DRUM 250KG', 250, now - 1 * H, ['90108'], 'RELEASED');
  batchOf('90106').route = 'sachet';
  const U = { op: { name: 'Sample Operator', role: 'operator' }, qc: { name: 'Sample QC', role: 'qc' }, prod: { name: 'Sample Production Exec', role: 'prod' }, fstl: { name: 'Sample FS Team Leader', role: 'fstl' } };
  const good = {
    oprp1: { stage: 'End', eq: 'MT01', fit: 'Y', metal: '0', clean: 'Y' }, ccp1a: b => ({ stage: 'Start', siever: b.mixer === 'ibc' ? 'IBC siever' : 'Drum siever', eq: b.mixer === 'ibc' ? 'IBC-SV' : '6-6606-0004', intact: 'Y', foreign: '0', flash: 'Not needed' }),
    ccp1b: { stage: 'Start', siever: 'PM2 siever', eq: 'SV2', intact: 'Y', foreign: '0' }, ccp2: b => ({ stage: 'Start', ...(b.route === 'auto' ? { eq: 'CAL-AUTOSEAL-01', hf: '195', hb: '210', vt: '195', kpa: '80' } : { eq: 'SM02', foil: 'Silver / purple foil 1 kg', temp: '240', kpa: '85' }), sec: '90', packs: '1', leak: '0', wt: 'Y', flash: 'Not needed' }),
    ccp3: b => ({ stage: 'Start', eq: '6-6606-0052', upper: String(Q.MD[b.group].level[0]), lower: String(Q.MD[b.group].level[0]), gain: String(Q.MD[b.group].gain[0]), fe: 'Y', sus: 'Y', reject: 'Y', metal: '0' }),
    qc01: { colour: 'Y', sol: 'Y', taste: 'Y', texture: 'Y', ph: '6.8', moist: '', brix: '12.4' },
  };
  const put = (no, form, h, over = {}, remark = '', signed = 2) => {
    const b = batchOf(no), g = good[form], at = b.at + h * H;
    const r = saveRec(U.op, form, no, { ...(typeof g === 'function' ? g(b) : g), ...over }, remark, null, at);
    if (signed > 0) { r.checkBy = U.qc.name; r.checkAt = at + .3 * H; }
    if (signed > 1) { r.verifyBy = U.fstl.name; r.verifyAt = at + 1 * H; }
    return r;
  };
  const wob = (i, k) => Math.sin(i * 2.3 + k) + Math.sin(i * .9 + k * 2) * .6;
  for (let i = 0; i < 30; i++) {
    const no = String(90001 + i), b = batchOf(no), auto = b.route === 'auto';
    if (auto) put(no, 'oprp1', .2);
    put(no, 'ccp1a', .5); put(no, 'qc01', .9, { ph: (6.8 + wob(i, 1) * .08).toFixed(2), brix: (12.4 + wob(i, 2) * .25).toFixed(1) });
    if (!auto) put(no, 'ccp1b', 1.2);
    if (i === 15) { put(no, 'ccp2', 1.4, { hf: '199' }, 'Front jaw above limit. Heater set again.'); Object.assign(D.ncrs[D.ncrs.length - 1], { contain: 'Packs from the first 10 minutes moved to hold.', cause: 'Heater setting not restored after cleaning.', correct: 'Setting corrected and sealing checked again.', prevent: 'Setting added to the start-up check.', owner: 'Production', dueDate: day(b.at + 3 * 864e5), dispo: 'Rework', to: 'Production', status: 'Closed', actionBy: U.prod.name, verifyNote: 'Three following batches within limit.', closeBy: U.fstl.name, closeAt: b.at + 30 * H }); }
    put(no, 'ccp2', 1.6, auto ? { hf: (195 + wob(i, 3) * .9).toFixed(1), hb: (210 + wob(i, 4) * 1.4).toFixed(1), vt: (195 + wob(i, 5) * .9).toFixed(1), kpa: (82 + wob(i, 6)).toFixed(0) } : { kpa: (87 + wob(i, 7)).toFixed(0) });
    if (auto) put(no, 'ccp3', 2);
    b.decision = { result: 'RELEASED', note: '', by: U.fstl.name, at: b.at + 5 * H };
  }
  ['90101', '90103'].forEach(n => { ['oprp1', 'ccp1a', 'qc01', 'ccp2'].forEach((f, i) => put(n, f, .3 + i * .5)); put(n, 'ccp3', 2); put(n, 'ccp3', 4, { stage: 'End' }); });
  ['ccp1a', 'qc01', 'ccp1b', 'ccp2'].forEach((f, i) => put('90102', f, .3 + i * .6));
  ['90101', '90102'].forEach(n => { const b = batchOf(n); b.decision = { result: 'RELEASED', note: '', by: U.fstl.name, at: b.at + 7 * H }; });
  ['oprp1', 'ccp1a', 'qc01', 'ccp2'].forEach((f, i) => put('90104', f, .3 + i * .4, {}, '', 1));
  put('90104', 'ccp3', 2.2, {}, '', 1);
  put('90104', 'ccp3', 3.2, { stage: 'During', sus: 'N' }, 'SUS 2.5 mm test piece passed without a reject. Line stopped.', 1);
  ['ccp1a', 'qc01', 'ccp1b'].forEach((f, i) => put('90105', f, .3 + i * .6, {}, '', 1));
  put('90105', 'ccp2', 2.4, {}, '', 0);
  ['ccp1a', 'qc01'].forEach((f, i) => put('90106', f, .3 + i * .5, {}, '', 1));
  put('90107', 'oprp1', .4, {}, '', 1); put('90107', 'ccp1a', .8, {}, '', 0);
  Object.assign(D.ncrs.find(n => n.batch === '90104'), { contain: 'Packs made since the last good test moved to the hold area.', to: 'Production', owner: 'Production', status: 'Action' });
  // Programme checks: earlier periods complete, today partly done
  const prp = (id, at, ok = 1, remark = '', signed = 2) => { const r = saveRec(U.op, 'prp:' + id, '', id === 'PC01 end' ? { tape1: '4', tape2: '4', scis1: '6', scis2: '6', pen1: '5', pen2: '5', mark1: '3', mark2: '3', ct1: '60', ct2: '40', ct3: '20' } : { okall: ok ? 'Y' : 'N', ...(Q.F['prp:' + id].fields[1].k === 'issues' ? { issues: ok ? '0' : '1' } : {}) }, remark, null, at); if (signed) { r.checkBy = U.qc.name; r.checkAt = at + H; } if (signed > 1) { r.verifyBy = U.fstl.name; r.verifyAt = at + 2 * H; } };
  for (let d = 3; d >= 1; d--) Q.P.filter(p => p[1] === 'd').forEach(p => prp(p[0], back(d, 9)));
  prp('PC01', back(1, 10), 0, 'One pair of scissors missing from the packing table. Found in the drawer before start.');
  const n2 = D.ncrs[D.ncrs.length - 1];
  Object.assign(n2, { to: 'Production', contain: 'Start held until the scissors were found.', cause: 'Scissors put in the wrong drawer after cleaning.', correct: 'Scissors returned to the packing table.', prevent: 'Place for each tool marked on the table.', owner: 'Production', dueDate: day(back(0, 9)), status: 'Verify', actionBy: U.prod.name, actionAt: back(1, 15) });
  const early = new Date(now); early.setHours(0, 5, 0, 0);
  ['PC01', 'F36'].forEach(p => prp(p, Math.max(early.getTime(), now - 2 * H), 1, '', p === 'PC01' ? 1 : 0));
  ['F11/26'].forEach(p => prp(p, Math.max(periodStart(Q.F['prp:' + p].every), back(4, 9))));
  D.dcns.push({ id: ++D.seq, no: nextNo('DCN', []), type: 'Revise', doc: D.docs.findIndex(x => x[0] === 'QC03'), title: 'CCP2 Sealing - Finished Product Inspection Verification', desc: 'Add the sealing temperature range for each foil type.', reason: 'Operators need the limit on the form itself.', eff: day(now + 14 * 864e5), status: 'Requested', by: U.qc.name, at: back(1, 16) });
  [['90103', 'Skim milk powder', 'SM-2611-08', '180'], ['90104', 'Skim milk powder', 'SM-2611-08', '180'], ['90104', 'Matcha powder', 'MT-0457', '40'], ['90107', 'Non-dairy creamer', 'NDC-3391', '210']].forEach(([no, material, lot, kg]) => { const r = saveRec(U.op, 'lot', no, { material, lot, kg }, '', null, batchOf(no).at + .1 * H); r.checkBy = U.qc.name; r.checkAt = r.at + H; });
  const dd = n => day(now + n * 864e5), reg = (k, st, data) => { const r = saveReg(U.fstl, k, '', data, st); return r; }, yes = Object.fromEntries(Q.REG.incoming.fields.filter(f => f.t === 'yn').map(f => [f.k, 'Y']));
  // Real lists from GFB: approved suppliers (L03 Rev 03) and the raw material master list
  const load = (kind, no, status, data) => D.regs.push({ id: ++D.seq, kind, no, status, data, ncr: '', at: now - 30 * 864e5, by: kind === 'suppliers' ? 'L03 Rev 03' : 'Master list, Oct 2026' });
  window.QMS_SUP.forEach(([name, kind, supplies], i) => load('suppliers', 'SUP-2607-' + pad(i + 1, 3), 'Approved', { name, kind, supplies, review: '2027-07-20', score: '', remark: '' }));
  window.QMS_MAT.forEach(([name, supplier, body, halal, spec, allergen, docs, more], i) => load('materials', 'MAT-2610-' + pad(i + 1, 3), 'Use', { name, supplier, body, halal, spec, allergen, docs, ...more, remark: '' }));
  reg('suppliers', 'Approved', { name: 'Supplier A (sample)', kind: 'RM', supplies: 'Milk powder', pic: 'Contact person (sample)', phone: '03-0000 0000', email: 'sales@supplier-a.example', addr: 'Lot 1, Jalan Contoh, Shah Alam', review: dd(120), score: '72' });
  reg('suppliers', 'Approved', { name: 'Supplier B (sample)', kind: 'RM', supplies: 'Non-dairy creamer', review: dd(18), score: '66' });
  reg('suppliers', 'Evaluation', { name: 'Supplier C (sample)', kind: 'PK', supplies: 'Aluminium foil', review: dd(30), score: '' });
  const smp = reg('materials', 'Use', { name: 'Skim milk powder (sample)', sci: 'SKIM MILK POWDER', supplier: 'Supplier A (sample)', maker: 'Maker A (sample)', origin: 'NEW ZEALAND', body: 'JAKIM', certno: 'SAMPLE-001', halal: dd(-300), spec: dd(-900), allergen: 'Milk', docs: '', phys: 'Moisture: max 4.0%', micro: 'TPC: max 10,000 cfu/g' });
  const pdf = (kind, name, date, x = {}) => addFile(U.qc, smp.no, kind, { name, size: 240000 }, { date, ...x });
  pdf('halal', 'Halal cert 2025.pdf', dd(-300)); pdf('halal', 'Halal cert 2026.pdf', dd(65), { certno: 'SAMPLE-002' });
  pdf('spec', 'Skim milk spec Rev 3.pdf', dd(-140), { ver: 'Rev 3', phys: 'Moisture: max 3.5%\nScorched particles: disc A', micro: 'TPC: max 10,000 cfu/g\nSalmonella: absent in 25 g' });
  reg('evals', 'Reviewed', { supplier: 'Supplier A (sample)', from: dd(-365), to: dd(-1), ncrs: '1', a: '16', b: '30', c: '20', remark: '' });
  reg('evals', 'Scoring', { supplier: 'Supplier B (sample)', from: dd(-365), to: dd(-1), ncrs: '0', a: '15', b: '28', c: '' });
  reg('containers', 'Hold', { cno: 'SAMP 123456-7', date: dd(0), customer: 'Customer 3 (sample), Singapore', dono: 'DO-SAMPLE-1', seal: 'S-0001', haul: '', pa: 'Interior: dry, no condensation or chemical', pb: '', full: 'Y', remark: 'Wet patch near the door. Container to be dried and checked again.' });
  reg('incoming', 'Accepted', { material: 'Skim milk powder', supplier: 'Supplier A (sample)', lot: 'SM-2611-08', qty: '2,000 kg', date: dd(-9), expiry: dd(400), ...yes });
  reg('incoming', 'Accepted', { material: 'Non-dairy creamer', supplier: 'Supplier B (sample)', lot: 'NDC-3391', qty: '1,500 kg', date: dd(-5), expiry: dd(330), ...yes });
  const shut = r => Object.assign(D.ncrs.find(n => n.no === r.ncr), { contain: 'Customer kept the pack for collection.', cause: 'Pack left open in a humid shop.', correct: 'Storage advice sent.', prevent: 'Storage advice added to the delivery note.', owner: 'Quality', dispo: 'Dispose', status: 'Closed', actionBy: U.qc.name, verifyNote: 'No other complaint on this batch.', closeBy: U.fstl.name, closeAt: now - 4 * 864e5 });
  reg('incoming', 'Hold', { material: 'Matcha powder', supplier: 'Supplier A (sample)', lot: 'MT-0461', qty: '100 kg', date: dd(-1), expiry: dd(280), ...yes, coa: 'N', remark: 'Certificate of analysis not sent with the goods.' });
  // Real lists from GFB: risks (P27, P28), food defence (P25), food fraud (VACCP), past recalls (F33) and the NCR list of 2026 (F42)
  const REAL = window.QmsReal(Q, calc);
  REAL.regs.forEach(([kind, no, status, data, by, at]) => D.regs.push({ id: ++D.seq, kind, no, status, data, ncr: '', at: +new Date(at), by }));
  REAL.ncrs.forEach(n => D.ncrs.push({ id: ++D.seq, form: '', batch: '', tag: '', dispo: '', contain: '', cause: '', correct: '', prevent: '', ...n, at: +new Date(n.at), closeAt: n.closeAt && +new Date(n.closeAt) }));
  reg('incidents', 'Closed', { type: 'Power', drill: 'Drill', date: dd(-40), time: '10:00 to 10:40', where: 'No. 26, packing', desc: 'Drill: power cut during packing (sample).', action: 'Line stopped, machines covered, backup generator started.', hit: 'N', checks: 'Machines clean and dry, covers removed, sealing temperature checked.', cause: 'Practice of the P23 steps.', advice: 'Keep covers beside each machine.', end: 'Line back in 40 minutes. No product affected.' });
  reg('npd', 'Open', { name: 'Sample flavour, 1 kg', kind: 'New', from: 'Customer (sample)', code: '', date: dd(-30), target: dd(45), algn: 'Milk', mats: '', steps: Q.REG.npd.fields.find(f => f.k === 'steps').opts.slice(0, 4).join(' | ') });
  reg('complaints', 'Investigating', { customer: 'Customer 1 (sample)', product: 'Vanilla latte', batch: '90004', date: dd(-3), type: 'Packing', sev: 'Medium', reply: dd(4), desc: 'Two packs with a weak seal at one corner.' });
  shut(reg('complaints', 'Closed', { customer: 'Customer 2 (sample)', product: 'Coffee premix', batch: '90002', date: dd(-11), type: 'Quality', sev: 'Low', reply: dd(-4), desc: 'Powder slightly lumpy.', cause: 'Pack left open in a humid shop.', correct: 'Storage advice sent.', answer: 'Storage advice sent.' }));
  reg('audits', 'Planned', { scope: 'Production hygiene, No. 26', type: 'Internal', date: dd(12), lead: 'Food Safety Team' });
  reg('audits', 'Done', { scope: 'Warehouse and pest control, No. 28', type: 'Internal', date: dd(-20), lead: 'Food Safety Team', findings: '2', summary: 'Pallet gap at the wall, one bait station label missing.' });
  reg('meetings', 'Done', { type: 'FSM', date: dd(-170), who: 'QA, QC, Production, Warehouse, R&D', next: dd(13), agenda: 'CCP records, complaints, changes since the last meeting.', minutes: 'Sample minutes. Sealing limits to be shown on the form.' });
  reg('meetings', 'Planned', { type: 'MRM', date: dd(40), who: 'All heads of department', agenda: 'Annual management review.' });
  reg('external', 'Open', { subject: 'COA for matcha powder lot MT-0461', party: 'Supplier', name: 'Supplier A (sample)', date: dd(-1), what: 'Spec', how: 'Email', reply: dd(2), detail: 'Asked for the missing certificate of analysis. Lot stays on hold.' });
  Object.assign(D.dcns[0], { tplk: '', also: 'W03', tpl: { ...tplText('ccp2'), note: 'Sealing temperature must be inside the range for the foil used. Stop and call QC if it is not.' } });
  const w = D.docs.findIndex(d => d[0] === 'W01'); // sample copies, one of them an older revision still on the floor
  D.copies.push({ id: ++D.seq, doc: w, rev: '02', loc: 'IBC Room', to: 'Production (sample)', at: back(200, 10), by: U.fstl.name, back: 0, backBy: '' }, { id: ++D.seq, doc: w, rev: D.docs[w][2], loc: 'QC Room', to: 'QC (sample)', at: back(100, 10), by: U.fstl.name, back: 0, backBy: '' });
  D.recs.sort((a, b) => a.at - b.at);
  D.log = []; save(); D.sync.sort((a, b) => b.at - a.at); save();
}

function markDone(u, kind, key, date) {
  need(u, 'verify'); if (!date) stop('Choose the date.', 'Pilih tarikh.');
  D[kind][key] = { date, by: u.name }; log(u, 'Recorded as done', key); save();
}

window.Store = {
  init() { D = load(); if (!D) seed(); }, reset() { seed(); }, get d() { return D; }, set d(x) { D = x; },
  Rule, day, num, shown, limitOf, fieldOk, failures, equip, equipBad, calNext, calState, calForm, calMissing, calBatches, toolsOf, badTools, batchOf, recsOf, openNcr, needs, batchState, jobResult, periodStart, due, can,
  saveReg, calc, mustFill, sees, lotFind, regDue, addFile, voidFile, filesOf, fileNow, specOld, saveRec, checkRec, verifyRec, decide, setRoute, addNcr, saveNcr, closeNcr, supplierOk, vetRec, checkReg: (u, kind, data, status, late) => saveReg(u, kind, '', data, status, late, true),
  // Reading a photo needs the live version
  readSheet: async () => { throw new Rule('Reading photos works in the live version. Press "Try with sample readings" to see how it looks.', 'Bacaan foto berfungsi dalam versi sebenar. Tekan "Cuba dengan bacaan contoh" untuk melihatnya.'); },
  addSheet, ofSheet, behind, addDcn, stepDcn, openDcn, tplDoc, tplsOf, tplText, tplAt, issueCopy, backCopy, oldCopies, logPrint, allergens, markDone, jobIn, ackChange, simulate,
};
}
