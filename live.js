// Live version: sign-in, and the same Store functions as the preview but saved in the database.
// The forms, limits, document list and hazard register come from the database after sign-in,
// so they are never in this public code.
(async () => {
  window.QMS_LIVE = true;
  const C = window.QMS_CONFIG, DOMAIN = '@gfb-production.app';
  const sb = supabase.createClient(C.url, C.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = s => document.querySelector(s);
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
  // Database errors are written "BM / English"
  const split = m => { const i = m.indexOf(' / '); return i < 0 ? [m, m] : [m.slice(i + 3), m.slice(0, i)]; };
  const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) { const [en, bm] = split(error.message || 'No connection'); throw window.Store ? new Store.Rule(en, bm) : new Error(en + ' / ' + bm); } return data; };

  function login(msg = '') {
    $('#shell').hidden = true; $('#shell').style.display = 'none';
    let el = $('#login'); if (!el) { el = document.createElement('main'); el.id = 'login'; document.body.prepend(el); }
    el.innerHTML = '<div class="card"><h1 style="margin-bottom:6px">GFB Food QMS</h1><p class="mute" style="margin-bottom:16px">' + (C.test ? 'Test version. Use your test login, for example qc1 / Versi ujian. Guna log masuk ujian anda, contohnya qc1' : 'Use your Production Management username / Guna nama pengguna Production Management') + '</p><form><div class="f"><label for="lu">Username</label><input id="lu" autocomplete="username" autocapitalize="none" required></div><div class="f"><label for="lp">Password / Kata laluan</label><input id="lp" type="password" autocomplete="current-password" required></div><div id="le"></div><button class="btn p">Sign in / Log masuk</button></form></div>';
    const err = m => { $('#le').innerHTML = '<div class="err" role="alert"></div>'; $('#le .err').textContent = m; };
    if (msg) err(msg);
    $('#login form').onsubmit = async e => {
      e.preventDefault(); const b = $('#login button'); b.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: $('#lu').value.trim().toLowerCase().replace(/\s+/g, '').replace(DOMAIN, '') + DOMAIN, password: $('#lp').value.trim() });
      if (error) { b.disabled = false; return err(/invalid/i.test(error.message) ? 'Wrong username or password / Nama pengguna atau kata laluan salah' : error.message); }
      start();
    };
  }
  const noNet = e => !navigator.onLine || /fetch|network|load failed|timed? ?out|abort/i.test(e.message || '');
  // The page shown without internet: only the Excel forms, from the copy kept at the last sign-in. No records are kept on the computer.
  async function offline() {
    $('#shell').hidden = true; $('#shell').style.display = 'none'; $('#login')?.remove();
    let l = []; try { l = JSON.parse(localStorage.getItem('gfb-qms-sheets')) || []; } catch (e) { /* none kept */ }
    if (!window.QmsOffline) await script('offline.js').catch(() => {});
    const el = document.createElement('main'); el.id = 'login'; document.body.prepend(el);
    el.style.maxWidth = '640px'; el.innerHTML = '<div class="card"><h1 style="margin-bottom:6px">No internet / Tiada internet</h1><p style="margin-bottom:14px" id="ot"></p><div class="acts" style="margin-bottom:14px"><button class="btn p" id="oa">Download all forms / Muat turun semua borang</button><button class="btn" id="or">Try again / Cuba lagi</button></div><div class="list" id="ol"></div></div>';
    const get = x => { const d = new Date(), p = n => String(n).padStart(2, '0'); QmsOffline.save(QmsOffline.book(x, { on: p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() }), 'GFB QMS internet down ' + (x.length > 1 ? 'all forms' : x[0].no.replace(/[^\w.-]+/g, '-')) + '.xlsx'); };
    $('#ot').textContent = l.length && window.QmsOffline ? 'Fill in the Excel forms or print them. Upload them in the QMS when the internet is back. / Isi borang Excel atau cetak. Muat naik dalam QMS apabila internet pulih.' : 'The forms are not on this computer yet. Use a printed set, or a computer that has opened the QMS before. / Borang belum ada pada komputer ini. Guna set bercetak, atau komputer yang pernah membuka QMS.';
    $('#oa').hidden = !(l.length && window.QmsOffline); $('#oa').onclick = () => get(l); $('#or').onclick = () => location.reload();
    if (window.QmsOffline) for (const s of l) { const b = document.createElement('button'); b.type = 'button'; b.className = 'row'; b.textContent = s.no + ' ' + s.title.en + ' / ' + s.title.bm; b.onclick = () => get([s]); $('#ol').append(b); }
    addEventListener('online', () => location.reload(), { once: true });
  }
  async function start() {
    let D; try { D = await rpc('qms_boot', { with_ref: true }); } catch (e) { if (noNet(e)) return offline(); await sb.auth.signOut(); return login(e.message); }
    if (!D.defs) { await sb.auth.signOut(); return login('The reference data is not loaded yet / Data rujukan belum dimuatkan'); }
    window.QMS = D.defs; window.QMS_HAZARDS = D.hazards || []; window.QMS_LIB = D.library || {}; window.QMS_DOCS = []; window.QMS_EQUIP = [];
    if (!window.QmsOffline) await script('offline.js');
    await script('store.js');
    const S = window.Store; S.d = D;
    const load = async () => { S.d = await rpc('qms_boot', { with_ref: false }); };
    const write = async (op, p) => { const r = await rpc('qms_write', { op, p }); await load(); return r; };
    Object.assign(S, {
      saveRec: (u, form, batch, data, remark, late) => write('rec', { form, batch, data, remark, late: late || null }),
      checkRec: (u, id) => write('check', { id }), verifyRec: (u, id) => write('verify', { id }),
      decide: (u, batch, result, note) => write('decide', { batch, result, note }),
      setRoute: (u, batch, x) => write('route', { batch, route: x.route, mixer: x.mixer, group: x.group }),
      addNcr: (u, x) => write('ncr_new', x), saveNcr: (u, no, x, submit) => write('ncr_save', { ...x, no, submit }),
      closeNcr: (u, no, ok, note, dispo) => write('ncr_close', { no, ok, note, dispo }),
      addDcn: (u, x) => write('dcn_new', { ...x, title: x.title.trim(), doc: x.doc === '' ? null : S.d.docIds[x.doc] }), stepDcn: (u, no, ok) => write('dcn_step', { no, ok }),
      issueCopy: (u, doc, loc, to) => write('copy_issue', { doc: S.d.docIds[doc] ?? null, loc, to }), backCopy: (u, id) => write('copy_back', { id }),
      logPrint: (u, k, ref, rev) => write('print', { k, ref, rev }),
      saveReg: (u, kind, no, data, status, late) => write('reg', { kind, no, data, status, late: late || null }),
      testJob: async () => { const r = await rpc('qms_test_job'); await load(); return r; }, // only in the separate test copy
      // A sheet filled in while the internet was down: the file is kept in private storage, so each record can be traced to its paper
      addSheet: async (u, file, sha, how) => {
        const ext = (/\.(xlsx|jpg|png|webp|pdf)$/i.exec(file.name) || [])[1]?.toLowerCase(), st = sb.storage.from('qms-sheets');
        if (!ext) throw new S.Rule('Use an .xlsx file, a photo or a PDF.', 'Guna fail .xlsx, foto atau PDF.');
        const path = new Date().getFullYear() + '/' + crypto.randomUUID() + '.' + ext, { error } = await st.upload(path, file, { contentType: { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext] });
        if (error) throw new S.Rule('The file could not be uploaded. Try again.', 'Fail tidak dapat dimuat naik. Cuba lagi.');
        try { const r = await write('sheet_add', { path, name: file.name, size: file.size, sha, how }); if (r.again) await st.remove([path]); return r; } catch (e) { await st.remove([path]); throw e; }
      },
      readSheet: async id => {
        const { data, error } = await sb.functions.invoke('qms-read-form', { body: { id } });
        if (error) { let m = ''; try { m = (await error.context.json()).error; } catch (e) { /* no message */ } const [en, bm] = split(m || 'Foto tidak dapat dibaca sekarang. Cuba lagi. / The photo could not be read now. Try again.'); throw new S.Rule(en, bm); }
        return data.pages;
      },
      sheetUrl: async id => { const { data, error } = await sb.storage.from('qms-sheets').createSignedUrl(S.d.sheets.find(f => f.id === id).path, 300); if (error) throw new S.Rule('The file could not be opened.', 'Fail tidak dapat dibuka.'); return data.signedUrl; },
      // The PDF goes to private storage first, then its record is saved. A failed save removes the PDF again.
      addFile: async (u, no, kind, file, x) => {
        if (!file?.name) throw new S.Rule('Choose the PDF file.', 'Pilih fail PDF.');
        if (file.size > 10485760) throw new S.Rule('The file is larger than 10 MB.', 'Fail melebihi 10 MB.');
        if (await file.slice(0, 5).text() !== '%PDF-') throw new S.Rule('Only PDF files can be uploaded.', 'Hanya fail PDF boleh dimuat naik.');
        const path = no + '/' + crypto.randomUUID() + '.pdf', st = sb.storage.from('qms-files');
        const { error } = await st.upload(path, file, { contentType: 'application/pdf' });
        if (error) throw new S.Rule('The PDF could not be uploaded. Try again.', 'PDF tidak dapat dimuat naik. Cuba lagi.');
        try { return await write('file_add', { ...x, no, kind, path, name: file.name, size: file.size }); } catch (e) { await st.remove([path]); throw e; }
      },
      voidFile: (u, id, note) => write('file_void', { id, note }),
      fileUrl: async id => { const { data, error } = await sb.storage.from('qms-files').createSignedUrl(S.d.files.find(f => f.id === id).path, 300); if (error) throw new S.Rule('The PDF could not be opened.', 'PDF tidak dapat dibuka.'); return data.signedUrl; },
      markDone: (u, kind, key, date) => write('done', { kind, key, date }), ackChange: (u, id) => write('ack', { id }),
      setUser: (id, role) => write('user', { id, role }), setSwitch: on => write('switch', { on }),
      signOut: async () => { await sb.auth.signOut(); location.reload(); },
    });
    $('#login')?.remove(); $('#shell').hidden = false; $('#shell').style.display = '';
    await script('app.js');
    // Fresh jobs and checks from other people, every 30 seconds while the page is in view
    setInterval(async () => { if (document.hidden || $('#dlg').open) return; try { await load(); window.QmsRefresh(); } catch (e) { /* tries again next time */ } }, 30000);
  }
  // Keeps the app on this computer, so it still opens when the internet is down
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  // A session that ran out cannot be renewed without internet, so look for the internet first
  const up = navigator.onLine && await fetch(C.url + '/auth/v1/health', { headers: { apikey: C.anonKey }, cache: 'no-store', signal: AbortSignal.timeout(8000) }).then(() => true, () => false);
  if (!up) return offline();
  const { data } = await sb.auth.getSession();
  data.session ? start() : login();
})();
