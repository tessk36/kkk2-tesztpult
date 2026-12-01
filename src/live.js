/* KKK2 eVÁM TesztPult – élő mód.
 * Ha a Netlify-függvények elérhetők, a felület a valódi KKK2 ügyfél-tesztkörnyezettel dolgozik:
 * beküldés, letöltött válaszok, napló, ütemezés, terhelés, Teendők, Gemini.
 * Ha nem (pl. helyben megnyitott fájl), a felület demó módban, szimulációval fut tovább.
 * A szakmai logika (tesztesetek, elvárások, XML-generálás) az index.html-ben van, ezt a fájl csak bekötni.
 */
(() => {
  'use strict';
  const LIVE = { on: false, status: null, runId: null, timer: null, items: [] };
  window.LIVE = LIVE;
  window.__pollNow = () => poll();

  // Számlából XML élesben: a sémán ellenőrzött mintából (AES CC515C, AIS CC415, eKER IM415) indul, és a számla mezőit írja bele.
  // A felületen látható XML csak összefoglaló („…” részekkel), az nem küldhető be.
  function invXml() {
    const inv = curInv, F = FIELDS[inv.ag] || [], fv = name => { const f = F.find(x => x[0].startsWith(name)); return f ? String(fieldVal(f) || '').trim() : ''; };
    const first = s => s.split(/[\s–:-]/).filter(Boolean)[0] || '';
    const party = (x, tag, val) => val ? x.replace(new RegExp(`(<(?:\\w+:)?${tag}>\\s*<identificationNumber>)[^<]+`), `$1${val}`) : x;
    const office = (x, tag, val) => val ? x.replace(new RegExp(`(<(?:\\w+:)?${tag}>\\s*<referenceNumber>)[^<]+`), `$1${val}`) : x;
    const g = uuid().toUpperCase(), d = new Date();
    if (inv.ag === 'AES') {
      let x = liveXml({ id: 'SZAMLA', ag: 'AES' }, g, lrn('EX')).xml;
      x = party(x, 'Exporter', fv('Exportőr EORI')); x = party(x, 'Declarant', fv('Nyilatkozattevő EORI')); x = party(x, 'Representative', fv('Képviselő EORI'));
      x = office(x, 'CustomsOfficeOfExport', fv('Kiviteli vámhivatal')); x = office(x, 'CustomsOfficeOfExitDeclared', fv('Kilépési vámhivatal'));
      const mode = first(fv('Szállítási mód')); if (mode) x = setTag(x, 'modeOfTransportAtTheBorder', mode);
      const [rp, pp] = fv('Kért / előző').split('/').map(s => s.trim()); if (rp) x = setTag(x, 'requestedProcedure', rp); if (pp) x = setTag(x, 'previousProcedure', pp);
      if (fv('Ügylet jellege')) x = setTag(x, 'natureOfTransaction', first(fv('Ügylet jellege')));
      if (fv('HS-kód')) x = setTag(x, 'harmonizedSystemSubHeadingCode', fv('HS-kód'));
      if (fv('KN-kiegészítés')) x = setTag(x, 'combinedNomenclatureCode', fv('KN-kiegészítés'));
      if (fv('Bruttó tömeg')) x = setTag(x, 'grossMass', fv('Bruttó tömeg'), true);
      if (fv('Csomagok száma')) x = setTag(x, 'numberOfPackages', fv('Csomagok száma'));
      if (inv.val) x = setTag(x, 'totalAmountInvoiced', Number(inv.val).toFixed(2));
      return x;
    }
    if (inv.ag === 'EVAM') {
      let x = liveXml({ id: inv.neg ? 'NEG-06' : 'H7-P01', ag: 'EVAM' }, g, lrn('H7')).xml;
      const imp = fv('Importőr azonosító'), dec = fv('Nyilatkozattevő azonosító');
      if (imp) x = setTag(x, 'ImporterIdentification', imp); if (dec) x = setTag(x, 'DeclarantIdentification', dec);
      if (fv('Küldeményazonosító')) x = setTag(x, 'UCR', fv('Küldeményazonosító'));
      if (fv('Benyújtási vámhivatal')) x = setTag(x, 'CustomsOfficeLodgement', fv('Benyújtási vámhivatal'));
      if (fv('HS-kód')) x = setTag(x, 'HarmonizedSystemSubheadingCode', fv('HS-kód'));
      if (fv('Bruttó tömeg')) x = setTag(x, 'GrossMass', fv('Bruttó tömeg'), true);
      const [pc, ppc] = fv('Eljáráskód').split('/').map(s => s.trim()); if (pc) x = setTag(x, 'ProcedureCode', pc); if (ppc) x = setTag(x, 'PreviousProcedureCode', ppc);
      if (inv.val) { x = x.replace(/(<n0:IntrinsicValue>\s*<Currency>EUR<\/Currency>\s*<Amount>)[^<]+/, `$1${Number(inv.val).toFixed(2)}`); x = setTag(x, 'TotalAmountInvoiced', Number(inv.val).toFixed(2)); }
      return x;
    }
    // AIS: a kerékpáros CC415 szerkezete; a számla felek, hivatal, származás, tömeg, érték és (ha megvan) a 10 jegyű TARIC-kód kerül bele
    let x = liveXml({ id: 'SZAMLA', ag: 'AIS', bike: 'TW' }, g, lrn('IM')).xml;
    // közvetlen képviseletnél (status 2) a NAV előírása: nyilatkozattevő = importőr
    const imp = fv('Importőr EORI'); x = party(x, 'Importer', imp); x = party(x, 'Declarant', imp || fv('Nyilatkozattevő EORI')); x = party(x, 'Representative', fv('Képviselő EORI'));
    const off = fv('Címzett vámhivatal'); if (off) x = office(x, 'CustomsOfficeLodgement', off);
    const mode = first(fv('Szállítási mód')); if (mode) x = setTag(x, 'modeOfTransportAtTheBorder', mode);
    if (fv('Származási ország')) x = setTag(x, 'countryOfOrigin', fv('Származási ország').slice(0, 2).toUpperCase());
    if (fv('Bruttó tömeg')) x = setTag(x, 'grossMass', fv('Bruttó tömeg'), true);
    const tc = fv('TARIC-kód').replace(/\s/g, ''); if (/^\d{10}$/.test(tc)) { x = setTag(x, 'harmonizedSystemSubheadingCode', tc.slice(0, 6)); x = setTag(x, 'combinedNomenclatureCode', tc.slice(6, 8)); x = setTag(x, 'TARICCode', tc.slice(8, 10)); }
    if (inv.val) { const v = String(+Number(inv.val).toFixed(2)); x = setTag(x, 'totalAmountInvoiced', v); x = setTag(x, 'itemAmountInvoiced', v); }
    return x;
  }
  const api = async (path, opt = {}) => {
    const res = await fetch(path, { credentials: 'same-origin', ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) }, body: opt.body && typeof opt.body !== 'string' ? JSON.stringify(opt.body) : opt.body });
    let data = {}; try { data = await res.json(); } catch (_) {}
    if (res.status === 401 && !path.endsWith('/login')) { showLogin(); throw new Error('Bejelentkezés szükséges.'); }
    return { ok: res.ok, status: res.status, data };
  };
  const swap = id => { const el = document.getElementById(id); if (!el) return null; const n = el.cloneNode(true); el.replaceWith(n); return n; };
  const say = (el, html, cls) => { if (el) el.innerHTML = cls ? `<span class="${cls}">${html}</span>` : html; };

  /* ---------- Belépés ---------- */
  function showLogin(msg) {
    if (document.getElementById('lv-login')) return;
    const d = document.createElement('div');
    d.id = 'lv-login';
    d.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:grid;place-items:center;z-index:99';
    d.innerHTML = `<form class="panel" style="width:min(380px,92vw);background:var(--bg)"><h3>KKK2 eVÁM TesztPult</h3><p class="note">Belépés a teszt­pultba. A beküldések kizárólag a NAV ügyfél-tesztkörnyezetébe mennek.</p>
      <label class="f" style="margin-top:10px">Jelszó<input type="password" id="lv-pw" autocomplete="current-password" required></label>
      <div class="row" style="margin-top:12px"><button class="pri">Belépés</button><span class="err" id="lv-err">${msg ? esc(msg) : ''}</span></div></form>`;
    document.body.appendChild(d);
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const r = await api('/api/login', { method: 'POST', body: { password: $('#lv-pw').value } }).catch(() => null);
      if (r && r.ok) location.reload(); else $('#lv-err').textContent = (r && r.data.error) || 'A belépés nem sikerült.';
    });
    setTimeout(() => $('#lv-pw') && $('#lv-pw').focus(), 50);
  }

  /* ---------- Mód jelzése ---------- */
  function badge(text, cls) {
    let b = document.getElementById('lv-mode');
    if (!b) { b = document.createElement('div'); b.id = 'lv-mode'; b.style.cssText = 'margin:10px 6px 0;font-size:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center'; const side = document.querySelector('.side') || document.body; side.appendChild(b); }
    b.innerHTML = `<span class="tag ${cls}" style="white-space:normal">${esc(text)}</span>`;
  }

  /* ---------- Élő XML a tesztesetekhez ---------- */
  // Teljes, sémahelyes XML-t ad minden esethez, amelyhez van sablon. Ami nem küldhető, null-t ad indoklással.
  const SKIP = { 'AES-P02': 'A robot CC615C-mintája az AES 1.10 XSD szerint hibás (CountryOfRoutingOfConsignment helye); javított sablon kell.' };
  function setTag(xml, tag, val, all) { const re = new RegExp(`(<(?:\\w+:)?${tag}>)[^<]*(</(?:\\w+:)?${tag}>)`, all ? 'g' : ''); return xml.replace(re, `$1${val}$2`); }
  function header(xml, g, user, eori) {
    xml = xml.replace(/(<vp:MessageID>uuid:)[^<]+/, `$1${g}`).replace(/(<vp:Created>)[^<]+/, `$1${locStamp(new Date())}`);
    if (user) xml = xml.replace(/(<vp:From>user:)[^<]+/, `$1${user}`);
    if (eori) xml = xml.replace(/(<vp:OnBehalfOf>)[^<]+/, `$1eori:${eori}`);
    return xml;
  }
  function liveXml(c, g, l, prev) {
    if (SKIP[c.id]) return { skip: SKIP[c.id] };
    const d = new Date();
    if (c.ag === 'AES') {
      let x = header(window.TPL_AES, g, null, c.id === 'NEG-10' ? 'HU9999999999' : null);
      x = setTag(x, 'LRN', l);
      x = setTag(x, 'messageIdentification', ('M' + utcStamp(d).replace(/[-:T]/g, '') + String(lrnSeq % 100).padStart(2, '0')).slice(0, 35));
      x = setTag(x, 'preparationDateAndTime', c.id === 'NEG-08' ? utcStamp(d) + '+01:00' : utcStamp(d));
      x = setTag(x, 'presentationOfTheGoodsDateAndTime', utcStamp(d));
      if (c.id === 'NEG-03') x = x.replace(/(<CustomsOfficeOfExport>\s*<referenceNumber>)[^<]+/, '$1HU999999');
      if (c.id === 'NEG-05') x = setTag(x, 'natureOfTransaction', '99');
      if (c.id === 'NEG-11') x = x.replace(/(<Exporter>\s*<identificationNumber>)[^<]+/, '$1HU9999999999');
      return { xml: x, allowInvalid: c.id === 'NEG-08' };
    }
    if (c.ag === 'EVAM') {
      let x = header(window.TPL_H7, g);
      x = setTag(x, 'LRN', l);
      x = setTag(x, 'UCR', ('LX' + String(Date.now()).slice(-9) + 'CN'));
      x = x.replace(/(<n0:IntrinsicValue>\s*<Currency>EUR<\/Currency>\s*<Amount>)[^<]+/, `$1${c.id === 'NEG-06' ? '151' : '42.90'}`);
      x = x.replace(/(<n0:TotalAmountInvoiced>)[^<]+/, `$1${c.id === 'NEG-06' ? '151' : '42.90'}`);
      x = setTag(x, 'AdditionalProcedure', c.id === 'H7-P02' ? 'F49' : 'F48');
      if (c.id === 'NEG-07') x = setTag(x, 'HarmonizedSystemSubheadingCode', '220300');
      return { xml: x };
    }
    // AIS: a sémán ellenőrzött kerékpáros CC415 az alap (bikeBody az index.html-ben)
    const base = c.bike ? c : { ...c, bike: 'TW' };
    let x = genXml(base, g, l, d).replace(/\s*<!--[^>]*-->\n?/, '\n');
    if (c.id === 'AIS-P02') x = x.replace(/<totalAmountInvoiced>1000</, '<totalAmountInvoiced>151<').replace(/<itemAmountInvoiced>1000</, '<itemAmountInvoiced>151<').replace(/<statisticalValue>365280</, '<statisticalValue>55157<');
    if (c.id === 'NEG-04') x = x.replace('<previousProcedure>00</previousProcedure>', '<previousProcedure>71</previousProcedure>');
    if (c.id === 'NEG-09' && prev) x = x.replace(/(<LRN>)[^<]+/, `$1${prev.lrn}`);
    if (c.id === 'NEG-02') return { xml: x.replace('<vp:From>user:106064</vp:From>', '<vp:From>user:10000999</vp:From>'), asUser: '106064' };
    return { xml: x };
  }
  window.liveXml = liveXml;

  /* ---------- Válaszok kiértékelése az elvárt lánc szerint ---------- */
  const typeOf = tok => tok.split(/[ :→]/)[0];
  function matchTok(tok, it) {
    const rs = it.responses || [], up = it.upload || {};
    if (tok.startsWith('Upload')) { const want = +tok.split(': ')[1]; return up.upload && up.upload.statusId === want ? { at: up.at } : null; }
    if (tok.startsWith('CC446')) return null;                                     // kézi/automatikus válaszlépés, külön követjük
    const t = typeOf(tok);
    const code = tok.split(' ')[1];
    const r = rs.find(x => x.type === t || (t === 'VPFault' && x.type === 'VPFault'));
    if (!r) return null;
    if (code && !/^okmány$/.test(code) && !(r.errors || []).some(e => e.includes(code))) return { at: r.downloadedAt, partial: true };
    return { at: r.downloadedAt };
  }
  const ERRTYPES = ['CD916', 'CC556C', 'CC557C', 'IM416', 'IM917', 'CC451', 'IM451', 'VPFault'];
  function evaluate(c, it, sentAt) {
    const e = EXP[c.id] || { to: 30, tol: 0 };
    const steps = []; let partial = false;
    for (const tok of c.ch) { const m = matchTok(tok, it); if (!m) break; if (m.partial) partial = true; steps.push({ s: tok, t: new Date(m.at) }); }
    const rs = it.responses || [], up = it.upload || {};
    const age = (Date.now() - (sentAt || Date.now())) / 60000;
    let outcome = 'pending', note = '';
    if (up.ok === false && up.stage !== 'upload') { outcome = 'bad'; note = `Nem ment el (${up.stage}): ${up.error || ''} ${(up.errors || []).slice(0, 2).map(x => x.message).join(' ')}`.trim(); }
    else if (steps.length === c.ch.length) {
      outcome = partial ? 'bad' : 'ok'; if (partial) note = 'A válasz megjött, de a hibakód eltér az elvárttól: ' + rs.flatMap(r => r.errors || []).join(', ');
      if (c.duty && outcome === 'ok') {
        const cch = rs.find(r => r.type === 'CCH10' || r.type === 'IMH10');
        if (cch) {
          const dutyWant = Math.round(((c.duty.A00 || 0) + (c.duty.A30 || 0)) / 100) * 100, taxWant = c.duty.B00 || 0;
          const dGot = cch.amounts.dutyAmount, tGot = cch.amounts.taxAmount, tol = (e.tol || 0) / 100;
          const off = (got, want) => got != null && Math.abs(got - want) > Math.max(1, want * tol) + (want ? 0 : 0.5);
          if (off(dGot, dutyWant) || off(tGot, taxWant)) { outcome = 'bad'; note = `CCH10: vám ${huf(dGot ?? 0)} Ft (elvárt ${huf(dutyWant)} Ft), áfa ${huf(tGot ?? 0)} Ft (elvárt ${huf(taxWant)} Ft), tűrés ${e.tol}%.`; }
        }
      }
    } else {
      const err = rs.find(r => ERRTYPES.includes(r.type));
      if (c.t === 'poz' && err) { outcome = 'bad'; note = `Hibaválasz: ${err.type} ${(err.errors || []).join(', ')}`; }
      else if (c.t === 'poz' && up.upload && !up.ok) { outcome = 'bad'; note = `Upload status.ID=${up.upload.statusId} ${up.upload.statusText || ''}`; }
      else if (age > e.to) { outcome = 'timeout'; note = `A(z) ${c.ch.slice(steps.length).join(', ')} válasz nem érkezett meg ${e.to} percen belül.`; }
      else note = 'Válaszra vár.';
    }
    const m = (rs.find(r => r.mrn) || {}).mrn || '';
    const last = steps.length ? steps[steps.length - 1].t : new Date(sentAt || Date.now());
    return { c, g: it.guid, l: it.lrn, steps, outcome, note, m, dur: Math.max(0, Math.round((last - (sentAt || last)) / 60000)) };
  }

  /* ---------- Regressziós futás élesben ---------- */
  function buildItems(n) {
    const items = [], skipped = {};
    for (let i = 0; i < n; i++) {
      const c = CASES[i % CASES.length];
      const prev = [...items].reverse().find(x => x.ag === c.ag);
      if (c.id === 'NEG-01') {                              // ugyanaz a GUID és XML még egyszer → 10507
        const p = [...items].reverse().find(x => x.ag === 'AES' && x.caseId !== 'NEG-01');
        if (p) { items.push({ ...p, caseId: 'NEG-01', resendOf: items.indexOf(p) }); continue; }
      }
      const g = uuid().toUpperCase(), l = lrn(c.msg === 'IM415' ? 'H7' : c.ag === 'AES' ? 'EX' : 'IM');
      const r = liveXml(c, g, l, prev);
      if (r.skip) { skipped[c.id] = r.skip; continue; }
      items.push({ caseId: c.id, ag: c.ag, xml: r.xml, lrn: l, allowInvalid: !!r.allowInvalid, asUser: r.asUser || null });
    }
    return { items, skipped };
  }
  async function startRun(n) {
    const { items, skipped } = buildItems(n);
    const sk = Object.entries(skipped);
    $('#run-state').textContent = `Futás létrehozása: ${items.length} tétel${sk.length ? `, kihagyva: ${sk.map(s => s[0]).join(', ')}` : ''}…`;
    const r = await api('/api/runs', { method: 'POST', body: { label: `Regressziós futás (${n})`, items: items.map(({ ag, ...x }) => x) } });
    if (!r.ok) { $('#run-state').innerHTML = `<span class="err">${esc(r.data.error || 'A futás nem indult el.')}</span>`; return; }
    LIVE.runId = r.data.runId; LIVE.skipped = skipped; localStorageSet('lv-run', LIVE.runId);
    $('#run-state').textContent = `Futás elindítva (${LIVE.runId}). A beküldés a háttérben megy, a válaszokat percenként tölti le a szerver.`;
    poll();
  }
  async function poll() {
    clearTimeout(LIVE.timer);
    if (!LIVE.runId) return;
    const r = await api('/api/runs/' + LIVE.runId).catch(() => null);
    if (!r || !r.ok) { $('#run-state').textContent = 'A futás állapota nem kérdezhető le.'; return; }
    const run = r.data; LIVE.items = run.items;
    const list = run.items.map(it => { const c = CASES.find(x => x.id === it.caseId) || { id: it.caseId, ag: '', msg: '', t: 'poz', ch: ['Receive', 'Delivery'] }; return evaluate(c, it, it.upload && it.upload.at); });
    const sent = run.items.filter(i => i.upload).length, pend = list.filter(x => x.outcome === 'pending').length;
    LAST = list; list.forEach(x => RESULTS[x.c.id] = x);
    drawRun(list, `Élő futás ${new Date(run.createdAt).toLocaleString('hu-HU')}`);
    $('#run-bar').style.width = (sent / run.items.length * 100) + '%';
    $('#run-state').textContent = `${run.status} · elküldve ${sent}/${run.items.length} · válaszra vár ${pend}${Object.keys(LIVE.skipped || {}).length ? ' · kihagyott esetek: ' + Object.keys(LIVE.skipped).join(', ') : ''}`;
    try { ovDraw(); tcDraw(); if (window.jkReset && !JK) aiReqDraw(); } catch (_) {}
    const done = sent === run.items.length && pend === 0 || /leállítva|megszakadt/.test(run.status);
    if (!done) LIVE.timer = setTimeout(poll, 20000);
  }
  const localStorageSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const localStorageGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };

  /* ---------- Napló, Teendők ---------- */
  async function loadLog() {
    const r = await api('/api/log').catch(() => null);
    if (!r || !r.ok) return;
    LOG.length = 0; r.data.lines.forEach(l => LOG.push(l)); renderLog();
    loadUnmatched();
  }
  // Nem a tesztpulthoz tartozó, letöltött üzenetek: a NAV-nál már törlődtek, ezért exportálhatók a robot gazdájának.
  async function loadUnmatched() {
    const el = $('#lg-um'); if (!el) return;
    const r = await api('/api/unmatched?limit=1').catch(() => null); if (!r || !r.ok) return;
    const d = r.data, p = d.poll || {};
    const act = p.activeUntil && p.activeUntil > Date.now() ? `aktív ${new Date(p.activeUntil).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}-ig` : 'szünetel (nincs friss saját beküldés)';
    el.innerHTML = `Letöltés a NAV-postafiókból: <b>${esc(p.mode || '')}</b>, most ${esc(act)}.` + (d.total ? ` <b>${d.total}</b> letöltött üzenet nem a tesztpulthoz tartozik (a NAV-nál már törölve, itt megőrizve). <button type="button" id="lg-um-sum">Összesítés</button> <button type="button" id="lg-um-dl">Exportálás (.json)</button><div id="lg-um-res" style="margin-top:8px"></div>` : '');
    let cache = null;
    const fetchAll = async btn => {
      if (cache) return cache; const all = []; const lbl = btn.textContent; btn.disabled = true;
      for (let off = 0; off < d.total; off += 100) { btn.textContent = `Betöltés… ${off}/${d.total}`; const q = await api(`/api/unmatched?offset=${off}&limit=100`); if (!q.ok) break; all.push(...q.data.items); }
      btn.textContent = lbl; btn.disabled = false; return (cache = all);
    };
    const tag = (x, n) => { const m = (x || '').match(new RegExp(`<(?:\\w+:)?${n}>([^<]+)<`)); return m ? m[1].trim() : ''; };
    const sum = all => {
      const rows = {}; let min = null, max = null;
      for (const it of all) {
        const cr = tag(it.xml, 'Created') || tag(it.xml, 'preparationDateAndTime') || tag(it.xml, 'PreparationDateAndTime');
        const typ = (tag(it.xml, 'MessageType').split('#')[1]) || it.type || '?';
        const ch = (it.channel || '').split('/').pop() || '?';
        const k = ch + '|' + typ; const r = rows[k] = rows[k] || { ch, typ, n: 0, min: null, max: null }; r.n++;
        if (cr) { if (!r.min || cr < r.min) r.min = cr; if (!r.max || cr > r.max) r.max = cr; if (!min || cr < min) min = cr; if (!max || cr > max) max = cr; }
      }
      const f = s => s ? esc(s.replace('T', ' ').slice(0, 19)) : '—';
      $('#lg-um-res').innerHTML = `<p><b>${all.length}</b> üzenet · a NAV szerinti létrehozás: legrégebbi <b>${f(min)}</b>, legújabb <b>${f(max)}</b></p><table class="stack"><thead><tr><th>Csatorna</th><th>Üzenettípus</th><th>Darab</th><th>Legrégebbi</th><th>Legújabb</th></tr></thead><tbody>${Object.values(rows).sort((a, b) => b.n - a.n).map(r => `<tr><td>${esc(r.ch)}</td><td>${esc(r.typ)}</td><td>${r.n}</td><td>${f(r.min)}</td><td>${f(r.max)}</td></tr>`).join('')}</tbody></table>`;
    };
    const sb = $('#lg-um-sum'); if (sb) sb.addEventListener('click', async () => sum(await fetchAll(sb)));
    const b = $('#lg-um-dl'); if (b) b.addEventListener('click', async () => {
      const all = await fetchAll(b); sum(all);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 1)], { type: 'application/json' })); a.download = `nem-sajat-uzenetek-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      b.textContent = `Exportálva (${all.length})`;
    });
  }
  /* ---------- Bejövő üzenetek ---------- */
  const BJ = { data: null, sel: null };
  const hm = ts => new Date(ts).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dayTxt = d => `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.`;
  const chName = c => (c || '').split('/').pop() || '—';
  async function loadMessages(keepDay) {
    const p = new URLSearchParams();
    const day = keepDay !== false ? $('#bj-day').value : ''; if (day) p.set('day', day);
    for (const [id, k] of [['bj-ch', 'channel'], ['bj-type', 'type'], ['bj-own', 'matched'], ['bj-q', 'q']]) { const v = $('#' + id).value.trim(); if (v) p.set(k, v); }
    if (BJ.all) p.set('limit', '20000');
    const r = await api('/api/messages?' + p).catch(() => null); if (!r || !r.ok) { $('#bj-sum').textContent = 'Nem sikerült betölteni.'; return; }
    const d = BJ.data = r.data;
    const fill = (id, opts, cur, all) => { $('#' + id).innerHTML = (all ? `<option value="">${all}</option>` : '') + opts.map(o => `<option value="${esc(o[0])}"${o[0] === cur ? ' selected' : ''}>${esc(o[1])}</option>`).join(''); };
    fill('bj-day', [['all', 'minden nap'], ...d.days.map(x => [x, dayTxt(x)])], d.day);
    fill('bj-ch', d.channels.map(x => [x, chName(x)]), $('#bj-ch').value || p.get('channel') || '', 'mind');
    fill('bj-type', d.types.map(x => [x, (x || '?') + (msgName(x) ? ' – ' + msgName(x) : '')]), p.get('type') || '', 'mind');
    $('#bj-bf').innerHTML = d.unindexed > 0 ? `${d.unindexed} korábban letöltött üzenet még nincs a napi nyilvántartásban. <button type="button" id="bj-bfgo">Felvétel most</button>` : '';
    const bb = $('#bj-bfgo'); if (bb) bb.addEventListener('click', async () => { bb.disabled = true; for (let i = 0; i < 40; i++) { const q = await api('/api/messages/backfill', { method: 'POST', body: {} }); bb.textContent = `Felvétel… hátra ${q.data.left ?? '?'}`; if (!q.ok || !q.data.left) break; } loadMessages(false); });
    $('#bj-sum').innerHTML = d.days.length ? `<p style="margin:0 0 8px"><b>${d.day === 'all' ? 'Az utolsó ' + Math.min(31, d.days.length) + ' nap' : dayTxt(d.day)}</b>: ${d.total} üzenet érkezett, a szűrésnek ${d.count} felel meg.</p>` + (d.summary.length ? `<table class="stack"><thead><tr><th>Csatorna</th><th>Üzenettípus</th><th>Darab</th><th>Ebből a tesztpult üzeneteire</th><th>Hibát tartalmaz</th></tr></thead><tbody>${d.summary.map(s => `<tr><td data-l="Csatorna">${esc(chName(s.channel))}</td><td data-l="Üzenettípus"><a href="#bejovo" class="mt" data-mt="${esc(s.type || '')}" title="${esc(msgName(s.type))}">${esc(s.type || '?')}</a><br><span class="note">${esc(msgName(s.type))}</span></td><td data-l="Darab">${s.n}</td><td data-l="Tesztpult üzeneteire">${s.own}</td><td data-l="Hibát tartalmaz" class="${s.errors ? 't-bad' : ''}">${s.errors}</td></tr>`).join('')}</tbody></table>` : '') : 'Még nem érkezett üzenet.';
    $('#bj-list-t').innerHTML = `Üzenetek (${d.count})` + (d.count > d.items.length ? ` <span class="note">az első ${d.items.length} látszik</span> <button type="button" id="bj-all">Mind (${d.count}) betöltése</button>` : '');
    const ba = $('#bj-all'); if (ba) ba.addEventListener('click', () => { BJ.all = true; loadMessages(); });
    $('#bj-body').innerHTML = d.items.map((x, i) => `<tr data-i="${i}" style="cursor:pointer${BJ.sel === x.navId ? ';background:rgba(0,0,0,.05)' : ''}"><td data-l="Idő">${esc(hm(x.at))}</td><td data-l="Üzenet"><b class="mt" title="${esc(msgName(x.type))}">${esc(x.type || '?')}</b> <span class="note">${esc(chName(x.channel))}</span><br><span class="note">${esc(msgName(x.type))}</span></td><td data-l="Mire válasz" class="g">${esc((x.relatesTo || '—').toUpperCase())}</td><td data-l="LRN / MRN" class="l">${esc(x.lrn || '')}${x.mrn ? '<br>' + esc(x.mrn) : ''}</td><td data-l="Eset">${x.matched ? esc(x.caseId || 'saját') : '<span class="note">nem saját</span>'}</td><td data-l="Hiba" class="${(x.errors || []).length ? 't-bad' : ''}">${(x.errors || []).filter(e => /^(üzenet=|errorReason=|ErrorReason=)/.test(e)).length || ''}</td></tr>`).join('') || '<tr><td colspan="6" class="note">Nincs a szűrésnek megfelelő üzenet.</td></tr>';
    if (BJ.focus) { const g = BJ.focus; BJ.focus = null; const own = d.items.filter(x => (x.relatesTo || x.sentGuid || '').toUpperCase() === g);
      if (own.length) { const best = own.find(x => (x.errors || []).length || /CC528C|CC428|IM428|CC556C|CD916|IM416/.test(x.type)) || own[0]; BJ.sel = best.navId; }
      else { BJ.sel = null; $('#bj-det').innerHTML = `<h3 style="margin-top:0">Erre a GUID-ra még nem jött válasz</h3><p><code>${esc(g)}</code></p><p class="note">A NAV válaszait a szerver percenként tölti le; általában 1–5 percen belül megjelennek. Az oldal magától frissül, amíg ezen a GUID-on állsz.</p>`;
        clearTimeout(BJ.retry); BJ.retry = setTimeout(() => { if (location.hash.startsWith('#bejovo') && $('#bj-q').value.trim().toUpperCase() === g) { BJ.focus = g; loadMessages(); } }, 30000); } }
    const cur = d.items.find(x => x.navId === BJ.sel); if (cur) { showMsg(cur); if (BJ.scroll) { BJ.scroll = false; const det = $('#bj-det'); if (det.scrollIntoView) det.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
  }
  async function showMsg(x) {
    BJ.sel = x.navId;
    const row = (k, v) => v || v === 0 ? `<tr><th style="text-align:left;padding-right:12px;white-space:nowrap">${esc(k)}</th><td>${v}</td></tr>` : '';
    const am = Object.entries(x.amounts || {}).map(([k, v]) => `${esc(k)}: ${Number(v).toLocaleString('hu-HU')} Ft`).join('<br>');
    $('#bj-det').innerHTML = `<h3 style="margin-top:0">${esc(x.type || '?')} · ${esc(chName(x.channel))}</h3><table class="kv" style="font-size:13px">${row('Jelentés', `<b>${esc(msgName(x.type) || 'ismeretlen üzenettípus')}</b>${msgHint(x.type) ? '<br>' + esc(msgHint(x.type)) : ''}`)}${row('Letöltve', esc(hm(x.at)))}${row('Üzenettípus (MessageType)', esc(x.msgType))}${row('Mire válasz (RelatesTo)', `<code>${esc((x.relatesTo || '').toUpperCase())}</code>`)}${row('NAV üzenetazonosító', `<code>${esc(x.messageId)}</code>`)}${row('Tesztpult üzenete', x.matched ? `${esc(x.caseId || '')} · ${esc(x.runLabel || '')}` : 'nem saját üzenetre jött (más küldte ugyanezzel a felhasználóval)')}${row('LRN', esc(x.lrn))}${row('MRN / eVÁM-azonosító', esc(x.mrn))}${row('Értesítés típusa', x.notification ? esc(String(x.notification)) + (x.type === 'CC460' ? (String(x.notification) === '1' ? ' – okmánypótlás' : ' – áruvizsgálat') : '') : '')}${row('Összegek', am)}${row('Kért okmányok', (x.docs || []).map(d => esc([d.type, d.ref, d.desc].filter(Boolean).join(' · '))).join('<br>'))}${row('Hibák', (x.errors || []).length ? `<span class="t-bad">${x.errors.map(esc).join('<br>')}</span>` : 'nincs')}</table>
      <div class="row" style="margin:10px 0 6px;gap:8px"><button type="button" id="bj-raw">Nyers XML</button><button type="button" id="bj-filter">Csak ennek a GUID-nak az üzenetei</button></div><pre id="bj-xml" style="max-height:360px;overflow:auto;font-size:12px;white-space:pre-wrap" hidden></pre>`;
    $('#bj-raw').addEventListener('click', async e => { const pre = $('#bj-xml'); if (!pre.hidden) { pre.hidden = true; return; } e.target.textContent = 'Betöltés…'; const r = await fetch('/api/messages/raw?key=' + encodeURIComponent(x.rawKey), { credentials: 'same-origin' }); pre.textContent = r.ok ? await r.text() : 'Nem érhető el.'; pre.hidden = false; e.target.textContent = 'Nyers XML'; });
    $('#bj-filter').addEventListener('click', () => { $('#bj-q').value = (x.relatesTo || x.sentGuid || '').toUpperCase(); $('#bj-type').value = ''; loadMessages(); });
    document.querySelectorAll('#bj-body tr').forEach(tr => tr.style.background = BJ.data.items[+tr.dataset.i]?.navId === x.navId ? 'rgba(0,0,0,.05)' : '');
  }
  function wireMessages() {
    $('#bj-demo').hidden = true; $('#bj-live').hidden = false;
    let tm; $('#bj-q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(loadMessages, 300); });
    ['bj-day', 'bj-ch', 'bj-type', 'bj-own'].forEach(id => $('#' + id).addEventListener('change', () => loadMessages()));
    $('#bj-reload').addEventListener('click', () => loadMessages());
    $('#bj-body').addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (tr) showMsg(BJ.data.items[+tr.dataset.i]); });
    $('#bj-sum').addEventListener('click', e => { const a = e.target.closest('a[data-mt]'); if (!a) return; e.preventDefault(); const ty = a.dataset.mt; $('#bj-type').value = ty; loadMessages().then(() => { const p = document.createElement('div'); p.className = 'mtpop'; p.innerHTML = `<b>${esc(ty)} – ${esc(msgName(ty) || 'ismeretlen üzenettípus')}</b>${msgHint(ty) ? '<br>' + esc(msgHint(ty)) : ''}`; $('#bj-sum').prepend(p); }); });
    const go = () => {
      if (!location.hash.startsWith('#bejovo')) return;
      const g = (new URLSearchParams(location.hash.split('?')[1] || '').get('guid') || '').trim().toUpperCase();
      if (g) { $('#bj-q').value = g; $('#bj-type').value = ''; $('#bj-ch').value = ''; $('#bj-own').value = ''; $('#bj-day').innerHTML = '<option value="all" selected>minden nap</option>'; BJ.focus = g; BJ.scroll = true; BJ.sel = null; history.replaceState(null, '', '#bejovo'); }
      loadMessages();
    };
    window.addEventListener('hashchange', go); go();
  }
  async function loadInbox() {
    const r = await api('/api/inbox').catch(() => null);
    if (!r || !r.ok) return;
    INBOX.length = 0;
    for (const x of r.data.items) {
      const kind = x.type === 'CC460' ? (String(x.notification) === '2' ? 'áru' : 'okmány') : x.type === 'CC403' || x.type === 'IMH06' ? 'meghallgatás' : x.type === 'CCH19' ? 'közbenső' : 'okmány';
      const reply = x.type === 'CC460' ? (kind === 'okmány' ? 'CC446' : '') : x.type === 'CC403' ? 'CCH07' : x.type === 'CC560C' ? 'CCH46' : x.type === 'IM482' ? 'IM483' : '';
      INBOX.push({ id: x.key, in: x.type, kind, reply, c: x.caseId || '—', mrn: x.mrn, lrn: x.lrn, due: '', office: '', txt: (x.errors || []).join(' ') || 'A NAV üzenete a letöltött XML-ben (nyers üzenet a szerveren).', docs: (x.docs || []).map(d => ({ type: d.type, ref: d.ref, desc: d.desc || d.type })), chg: [], st: x.status === 'elküldve' ? 'elküldve' : reply ? 'vár' : 'tudomásul', files: {}, ans: 'ACCEPTED', rem: '', live: true });
    }
    if (!INBOX.length) { $('#td-body').innerHTML = '<tr><td colspan="4" class="note">Nincs válaszra váró NAV-üzenet. A letöltött CC460, CC403, CC560C és IM482 üzenetek itt jelennek meg.</td></tr>'; $('#td-det').innerHTML = '<h3 style="margin-top:0">Hogyan kerül ide teendő?</h3><p class="note">Ha a NAV egy <b>tesztpultból küldött</b> üzenetre okmánypótlást vagy áruvizsgálatot (CC460), meghallgatást (CC403), ellenőrzési értesítést (CC560C) vagy H7-nél IM482-t küld, a letöltő ide teszi. Itt választod ki a választ (CC446, CCH07, CCH46, IM483), csatolod az okmányokat, és innen küldöd be.</p><p class="note">A más által (pl. a robottal) küldött üzenetekre jött értesítések nem kerülnek ide; azok a Bejövő üzenetek oldalon „nem saját” jelöléssel látszanak.</p>'; $('#nav-todo').textContent = ''; $('#td-title').textContent = 'Teendők: nincs válaszra váró NAV-üzenet'; return; }
    if (!INBOX.some(x => x.id === tdSel)) tdSel = INBOX[0].id;
    tdDraw();
  }

  /* ---------- Bekötés ---------- */
  function wire() {
    const s = LIVE.status;
    // Profilok jelszóállapota a szerverről
    // Profilok és jelszavak kezelése a felületen (a jelszót a szerver titkosítva tárolja, soha nem küldi vissza)
    const pfLoad = list => { PROFILES.length = 0; list.forEach(p => PROFILES.push({ ...p, st: null, probe: { AES: 'AES-P01', AIS: 'AIS-P01', EVAM: 'H7-P01' }[p.ch] })); pfDrawLive(); };
    const pfSave = async list => { const r = await api('/api/profiles', { method: 'POST', body: { profiles: list.map(({ ch, msg, user, eori }) => ({ ch, msg, user, eori })) } }); if (r.ok) pfLoad(r.data.profiles); return r; };
    function pfDrawLive() {
      $('#pf-body').innerHTML = PROFILES.map((p, i) => `<tr><td data-l="Csatorna"><b>${esc(p.ch)}</b><br><span class="note">${esc(p.msg || '')}</span></td><td data-l="Felhasználó" class="mono">user:${esc(p.user)}</td><td data-l="Képviselt" class="mono">eori:${esc(p.eori)}</td><td data-l="Jelszó">${p.pw ? `<span class="tag t-ok">beállítva</span><br><span class="note">${p.pwSrc === 'felület' ? 'a felületen' : 'Netlify'}</span>` : '<span class="tag t-warn">hiányzik</span>'}</td><td data-l="Jogosultság">${pfTag(p)}</td><td data-l=""><div class="row" style="gap:6px;flex-wrap:nowrap"><button type="button" data-pw="${i}">Jelszó</button><button type="button" data-del="${i}" ${PROFILES.length < 2 ? 'disabled' : ''}>Törlés</button></div></td></tr>
        <tr hidden id="pf-pw-${i}"><td colspan="6"><form class="row" data-pwf="${i}" autocomplete="off"><label class="f" style="flex:1;min-width:12em">Új KKK2-jelszó · user:${esc(p.user)}<input type="password" name="pw" autocomplete="new-password" required maxlength="200"></label><button class="pri" type="submit">Mentés</button>${p.pwSrc === 'felület' ? '<button type="button" data-pwdel="' + i + '">Felületi jelszó törlése</button>' : ''}<span class="note">A jelszót a szerver titkosítva tárolja, és nem mutatja vissza. Ugyanazt a felhasználót minden csatornán eléri.</span></form></td></tr>`).join('');
    }
    pfDraw = pfDrawLive;
    pfLoad(s.profiles);
    $('#pf-body').addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pw) { const r = $('#pf-pw-' + b.dataset.pw); r.hidden = !r.hidden; if (!r.hidden) r.querySelector('input').focus(); return; }
      if (b.dataset.del) { const i = +b.dataset.del; const list = PROFILES.filter((_, j) => j !== i); const r = await pfSave(list); say($('#pf-add-r'), r.ok ? 'Profil törölve.' : esc(r.data.error), r.ok ? 't-ok' : 'err'); return; }
      if (b.dataset.pwdel) { const p = PROFILES[+b.dataset.pwdel]; const r = await api('/api/profiles/password', { method: 'POST', body: { user: p.user, password: '' } }); if (r.ok) pfLoad(r.data.profiles); say($('#pf-add-r'), r.ok ? 'A felületi jelszó törölve; ha van, a Netlify-változó érvényes.' : esc(r.data.error), r.ok ? 't-ok' : 'err'); }
    });
    $('#pf-body').addEventListener('submit', async e => {
      const f = e.target.closest('form[data-pwf]'); if (!f) return; e.preventDefault();
      const p = PROFILES[+f.dataset.pwf]; const inp = f.querySelector('input'); const pw = inp.value; inp.value = '';
      const r = await api('/api/profiles/password', { method: 'POST', body: { user: p.user, password: pw } });
      if (r.ok) pfLoad(r.data.profiles); say($('#pf-add-r'), r.ok ? `Jelszó elmentve (user:${esc(p.user)}). Futtass kapcsolattesztet.` : esc(r.data.error), r.ok ? 't-ok' : 'err');
    });
    const add = swap('pf-add');
    if (add) add.addEventListener('click', async () => {
      const ch = $('#pf-ch').value, user = $('#pf-user').value.trim(), eori = $('#pf-eori').value.trim().toUpperCase(), msg = $('#pf-msg').value.trim();
      if (!/^\d{1,12}$/.test(user) || !/^[A-Z]{2}[0-9A-Z]{1,15}$/.test(eori)) { say($('#pf-add-r'), 'A felhasználó csak számjegy, az EORI két betű + szám lehet.', 'err'); return; }
      const r = await pfSave([...PROFILES, { ch, msg, user, eori }]);
      say($('#pf-add-r'), r.ok ? 'Profil felvéve. Ha a felhasználónak még nincs jelszava, a „Jelszó” gombbal add meg.' : esc(r.data.error), r.ok ? 't-ok' : 'err');
      if (r.ok) { $('#pf-user').value = ''; $('#pf-eori').value = ''; $('#pf-msg').value = ''; }
    });

    // Kapcsolatteszt és jogosultság-ellenőrzés (ConnectionTest valódi; a csatornajogot az első próbaüzenet igazolja)
    const ct = async () => {
      say($('#st-conn-r'), 'ConnectionTest folyamatban…');
      const r = await api('/api/connection-test', { method: 'POST' });
      const res = r.data.results || [];
      PROFILES.forEach(p => { const x = res.find(y => y.user === p.user); p.st = x && x.id === 0 ? { ok: true } : { ok: false, short: x ? `status ${x.id}` : 'nincs válasz', fix: x ? x.message : '' }; });
      pfDraw();
      say($('#st-conn-r'), res.map(x => `user:${esc(x.user)}: ${x.id === 0 ? 'rendben' : esc(x.id + ' ' + x.message)}`).join(' · '));
      $('#pf-res').innerHTML = '<p class="note">A csatornajogot és a képviseletet az adott csatorna első pozitív tesztüzenete igazolja (Receive nyugta, nincs InvalidDelegation).</p>';
      loadLog();
    };
    const b1 = swap('st-conn'); if (b1) b1.addEventListener('click', ct);
    const b2 = swap('pf-check'); if (b2) b2.addEventListener('click', ct);

    // Gemini-kulcs: a beírt és a szerveren tárolt kulcs külön ellenőrzése; az érvényes beírt kulcs menthető a szerverre (titkosítva)
    const kc = swap('st-keychk');
    const ordHtml = d => (d.order || []).map((o, i) => `${i + 1}. ${esc(o.model)} ${o.available ? '✓' : '✗ nem elérhető ezzel a kulccsal'}`).join('<br>');
    const srcTxt = s => s === 'felület' ? 'a felületen mentett kulcs' : s === 'netlify' ? 'a Netlify GEMINI_API_KEY változója' : 'nincs';
    if (kc) kc.addEventListener('click', async () => {
      const r0 = $('#st-key-r'); say(r0, 'Ellenőrzés…');
      const r = await api('/api/gemini-check', { method: 'POST', body: { key: $('#st-key').value.trim() } }); const d = r.data;
      let h = '';
      if (d.typed) h += d.typed.state === 'érvényes' ? `<span class="t-ok"><b>A beírt kulcs érvényes.</b></span> <button type="button" id="st-key-save">Mentés a szerverre</button><br>` : `<span class="err">A beírt kulcs ${esc(d.typed.state)}: ${esc(d.typed.detail || '')}</span><br>`;
      const sv = d.server || {};
      h += sv.state === 'érvényes' ? `<span class="t-ok"><b>A szerver által használt kulcs érvényes</b> (${esc(srcTxt(sv.src))}).</span>` : `<span class="err"><b>A szerver által használt kulcs ${esc(sv.state)}</b> (${esc(srcTxt(sv.src))})${sv.detail ? ': ' + esc(sv.detail) : ''}. Az AI-értékelés és a számla-kiolvasás ezt használja.${d.typed && d.typed.state === 'érvényes' ? ' Mentsd a beírt kulcsot a szerverre.' : ''}</span>`;
      const ok = sv.state === 'érvényes' ? sv : d.typed;
      if (ok && ok.order) h += `<br>Használati sorrend (a legolcsóbb elöl; ha egy modell nem válaszol, a következő jön):<br>${ordHtml(ok)}`;
      r0.innerHTML = h;
      if (ok && ok.order && $('#jk-model')) { const av = ok.order.filter(o => o.available).map(o => o.model); $('#jk-model').innerHTML = `<option value="">automatikus – ${esc(av.join(' → ') || 'nincs elérhető modell a listából')}</option>` + av.map(m => `<option value="${esc(m)}">csak ${esc(m)}</option>`).join(''); }
      const sb = $('#st-key-save'); if (sb) sb.addEventListener('click', async () => { sb.disabled = true; const w = await api('/api/gemini-key', { method: 'POST', body: { key: $('#st-key').value.trim() } }); $('#st-key').value = ''; say(r0, w.ok ? 'A kulcs elmentve a szerverre (titkosítva). Mostantól az AI-funkciók ezt használják.' : esc(w.data.error || 'Nem sikerült.'), w.ok ? 't-ok' : 'err'); });
    });
    if (s.gemini && s.gemini.keySet) say($('#st-key-r'), `A szerveren van Gemini-kulcs (${esc(srcTxt(s.gemini.keySrc))}). Az érvényességét a „Kulcs ellenőrzése” gomb mutatja meg.`, 't-ok');

    // Számlából XML: Küldés most
    const is = swap('inv-send');
    if (is) is.addEventListener('click', async () => {
      if (!invReady()) return;
      const x = window.__invCurXml(); $('#inv-xml').textContent = x;   // a képernyőn látható, teljes XML megy ki
      say($('#inv-msg'), 'Ellenőrzés és beküldés…');
      const r = await api('/api/send', { method: 'POST', body: { xml: x, caseId: 'SZAMLA', label: 'Küldés most (számla)' } });
      if (r.ok) { const sent = (x.match(/<(?:\w+:)?MessageID>uuid:([^<]+)</) || [])[1] || ''; invDraw(); say($('#inv-msg'), `Elküldve (GUID ${esc(sent)}). status.ID=${r.data.upload.statusId}. A válaszok a Bejövő üzenetek oldalon látszanak; a képernyőn már a következő, új GUID-os XML áll.`, 't-ok'); }
      else say($('#inv-msg'), esc(r.data.error || `Nem ment el (HTTP ${r.status}).`) + ' ' + esc((r.data.errors || []).slice(0, 5).map(e => e.message).join(' | ')), 'err');
      loadLog();
    });

    // Számlából XML: sorba állítás a valódi XML-lel, és „Küldés most” az Áttekintésen (élesben valódi beküldés)
    const iq = swap('inv-queue');
    if (iq) iq.addEventListener('click', () => {
      if (!invReady()) return;
      const x = window.__invCurXml(); $('#inv-xml').textContent = x;
      const g = (x.match(/<(?:\w+:)?MessageID>uuid:([^<]+)</) || [])[1] || uuid(); const l = (x.match(/<(?:\w+:)?LRN>([^<]+)</) || [])[1] || '';
      QUEUE.push({ g, l, msg: curInv.msg, xml: x });
      invDraw(); say($('#inv-msg'), 'Sorba állítva. Az Áttekintésen a „Küldés most” gombbal küldhető be a NAV tesztkörnyezetébe.', 't-ok'); ovDraw();
    });
    const on = swap('ov-now');
    if (on) on.addEventListener('click', async () => {
      const m = $('#ov-msg');
      if (!QUEUE.length) { m.textContent = 'A sor üres. Állíts sorba egy tételt a Számlából XML oldalon.'; return; }
      on.disabled = true; let ok = 0; const errs = [];
      for (const q of QUEUE.splice(0)) {
        if (!q.xml) { errs.push(`${q.l || q.g}: nincs XML`); continue; }
        m.textContent = `Beküldés… ${ok + errs.length + 1}.`;
        const r = await api('/api/send', { method: 'POST', body: { xml: q.xml, caseId: 'SZAMLA', label: 'Küldés most (sor)' } });
        if (r.ok) ok++; else errs.push(`${q.l || q.g}: ${r.data.error || 'hiba'}`);
      }
      on.disabled = false; ovDraw(); loadLog();
      say(m, `Elküldve: ${ok} db.` + (errs.length ? ' Nem ment el: ' + esc(errs.join('; ')) : ' A válaszok percenként töltődnek le (Napló).'), errs.length ? 'err' : 't-ok');
    });

    api('/api/clients').then(r => { if (r.ok) { LIVE.clients = r.data.clients; } }).catch(() => {});
    wireMessages();
    // Ügyfelek élesben: a beküldésekből és a NAV-válaszokból épülő nyilvántartás
    { const v = document.getElementById('v-ugyfelek');
      v.innerHTML = `<h1>Tesztügyfelek</h1><p class="sub">Élő nyilvántartás: minden beküldött XML feleit (EORI, szerepkör, csatorna) felveszi, és a NAV válasza alapján jelöli, hogy az azonosító működik-e a tesztkörnyezetben. Elfogadott beküldés (pl. CC528C, CC428) → <b>működik</b>; EORI-hiba (pl. R0940, R0995, R0840) → <b>érvénytelen</b>.</p>
        <div class="panel row" style="justify-content:space-between;margin-bottom:14px"><div class="row"><label class="f">NAV-ítélet<select id="clv-f"><option value="">mind</option><option>működik</option><option>érvénytelen</option><option>ismeretlen</option></select></label><span class="note" id="clv-sum"></span></div><button id="clv-bf">Korábbi válaszok feldolgozása</button></div>
        <div class="scroll"><table class="stack"><thead><tr><th>Azonosító</th><th>NAV-ítélet</th><th>Szerepkörök</th><th>Csatorna</th><th>Használat</th><th>Utoljára</th><th>Bizonyíték</th></tr></thead><tbody id="clv-body"></tbody></table></div>
        <p class="note" style="margin-top:10px">Az XML oldal ellenőrzése figyelmeztet, ha az összeállított üzenetben érvénytelen azonosító szerepel.</p>`;
      const cls = { 'működik': 't-ok', 'érvénytelen': 't-bad', 'ismeretlen': 't-mut' };
      const draw = () => { const f = $('#clv-f').value, all = LIVE.clients || [], L = all.filter(c => !f || c.verdict === f);
        $('#clv-sum').textContent = `${all.length} azonosító · működik: ${all.filter(c => c.verdict === 'működik').length} · érvénytelen: ${all.filter(c => c.verdict === 'érvénytelen').length}`;
        $('#clv-body').innerHTML = L.map(c => { const ev = (c.evidence || [])[0]; return `<tr><td data-l="Azonosító" class="mono">${esc(c.eori)}</td><td data-l="NAV-ítélet"><span class="tag ${cls[c.verdict] || 't-mut'}">${esc(c.verdict)}</span></td><td data-l="Szerepkörök">${esc(Object.keys(c.roles || {}).join(', '))}</td><td data-l="Csatorna">${esc((c.channels || []).join(', '))}</td><td data-l="Használat">${c.uses || 0}</td><td data-l="Utoljára">${c.lastAt ? esc(new Date(c.lastAt).toLocaleString('hu-HU')) : '—'}</td><td data-l="Bizonyíték" class="note">${ev ? esc([ev.type, ev.rule, ev.mrn].filter(Boolean).join(' · ')) : '—'}</td></tr>`; }).join('') || '<tr><td colspan="7" class="note">Még nincs adat. Nyomd meg a „Korábbi válaszok feldolgozása” gombot.</td></tr>'; };
      const load = async () => { const r = await api('/api/clients').catch(() => null); if (r && r.ok) { LIVE.clients = r.data.clients; draw(); } };
      $('#clv-f').addEventListener('change', draw);
      $('#clv-bf').addEventListener('click', async e => { e.target.disabled = true; e.target.textContent = 'Feldolgozás…'; const r = await api('/api/clients/backfill', { method: 'POST', body: {} }); e.target.disabled = false; e.target.textContent = 'Korábbi válaszok feldolgozása'; if (r.ok) { LIVE.clients = r.data.clients; draw(); say($('#clv-sum'), `${$('#clv-sum').textContent} · új: ${r.data.seeded}, hibás EORI a válaszokban: ${r.data.invalidFound}`); } });
      window.addEventListener('hashchange', () => { if (location.hash === '#ugyfelek') load(); }); load();
    }
    // Egyedi teszt élesben: szerveres XSD-ellenőrzés, beküldés, válaszlánc követése GUID alapján
    { const chk = swap('eg-check'), snd = swap('eg-send'); let timer = null;
      const egMsgL = (h, c) => say($('#eg-msg'), h, c);
      const validateEg = async x => {
        const rows = egLocalCheck(x); egChecks(rows.concat([['warn', 'XSD (szerver)', 'ellenőrzés…']]));
        const r = await api('/api/validate', { method: 'POST', body: { xml: x } }); const v = r.data || {};
        rows.push([r.ok && v.valid ? 'ok' : 'bad', `XSD (szerver${v.message ? ', ' + v.message : ''})`, r.ok && v.valid ? 'Érvényes.' : esc(((v.errors || []).slice(0, 4).map(e => e.message).join(' | ')) || v.error || 'Hiba.')]);
        egChecks(rows); return rows.every(r => r[0] === 'ok');
      };
      const drawChain = (h, items) => {
        const rows = items.sort((a, b) => a.at - b.at).map(x => { const bad = (x.errors || []).length, acc = /CC528C|CC529C|CC428|CC429|IM428|IM429/.test(x.type);
          return `<li><span class="${bad ? 't-bad' : acc ? 't-ok' : 'note'}"><b>${bad ? '✗' : acc ? '✓' : '•'}</b></span><span><b class="mt" title="${esc(msgHint(x.type))}">${esc(x.type)}</b> <span class="note">${esc(msgName(x.type))}</span> · ${esc(new Date(x.at).toLocaleTimeString('hu-HU'))}${x.mrn ? ' · MRN <code>' + esc(x.mrn) + '</code>' : ''}${bad ? '<br><span class="t-bad">' + x.errors.filter(e => /^üzenet=|errorReason=|ErrorReason=/.test(e)).map(e => esc(e.replace(/^üzenet=/, ''))).join('<br>') + '</span>' : ''}</span></li>`; }).join('');
        $('#eg-chain').innerHTML = `<p><b>${esc(h.type)}</b> · GUID <code>${esc(h.guid)}</code> · LRN ${esc(h.lrn)}</p><ul class="steps"><li><span class="t-ok"><b>✓</b></span><span>Upload · status.ID=0</span></li>${rows || '<li><span></span><span class="note">Válaszra vár… (percenként töltődik le)</span></li>'}</ul><p class="note"><a href="#bejovo?guid=${encodeURIComponent(h.guid)}">Részletek a Bejövő üzenetek oldalon</a></p>`;
      };
      const follow = h => {
        clearInterval(timer); let n = 0;
        const tick = async () => { n++; const r = await api('/api/messages?q=' + encodeURIComponent(h.guid)).catch(() => null); const items = r && r.ok ? r.data.items.filter(x => (x.relatesTo || '').toLowerCase() === h.guid.toLowerCase()) : [];
          drawChain(h, items); if (items.some(x => /CC528C|CC556C|CC428|CD916|IM416|IM428|CC516C|VPFault/.test(x.type)) || n > 40) clearInterval(timer); };
        tick(); timer = setInterval(tick, 15000);
      };
      if (chk) chk.addEventListener('click', () => { const x = $('#eg-xml').value; if (!x.trim()) { egMsgL('Nincs XML.', 'err'); return; } validateEg(x); });
      if (snd) snd.addEventListener('click', async () => {
        const x = $('#eg-xml').value, h = egHead(x); if (!h.guid) { egMsgL('Nincs GUID az XML-ben.', 'err'); return; }
        snd.disabled = true; egMsgL('Ellenőrzés és beküldés…');
        const ok = await validateEg(x);
        if (!ok) { snd.disabled = false; egMsgL('Az ellenőrzés hibát talált, nem küldtem be. Javítsd, vagy kérd az AI-segítséget.', 'err'); return; }
        const r = await api('/api/send', { method: 'POST', body: { xml: x, caseId: $('#eg-case').value.trim() || 'EGYEDI', label: 'Egyedi teszt' } });
        snd.disabled = false; loadLog();
        if (!r.ok) { egMsgL(esc(r.data.error || `Nem ment el (HTTP ${r.status}).`), 'err'); return; }
        egMsgL(`Elküldve. status.ID=${r.data.upload.statusId}. Újabb beküldéshez nyomd meg az „Új GUID és LRN” gombot.`, 't-ok'); follow(h);
      });
    }
    // Számlából XML élesben: a képernyőn mindig a ténylegesen beküldendő, teljes XML látszik, és a szerver valódi XSD-ellenőrzése fut rajta
    { const orig = invDraw; let seq = 0;
      invDraw = function () {
        orig.apply(this, arguments);
        const pre = $('#inv-xml'); pre.dataset.full = '';
        const miss = (FIELDS[curInv.ag] || []).filter(f => !fieldOk(f));
        if (miss.length) { pre.textContent = `<!-- Hiányzó mezők: ${miss.map(f => f[0]).join(', ')}. Kitöltés után itt a teljes, beküldhető XML jelenik meg. -->\n` + pre.textContent; return; }
        const x = invXml(); pre.textContent = x; pre.dataset.full = '1';
        const li = document.querySelector('#inv-checks li'); const my = ++seq;
        if (li) li.innerHTML = '<span class="t-warn"><b>…</b></span><span><b>XSD</b> · ellenőrzés a szerveren…</span>';
        const badE = (LIVE.clients || []).filter(c => c.verdict === 'érvénytelen' && x.includes(c.eori)).map(c => c.eori);
        if (badE.length) { const ul = $('#inv-checks'); const li = document.createElement('li'); li.innerHTML = `<span class="t-bad"><b>✗</b></span><span><b>Ügyfelek</b> · A NAV korábban elutasította: ${esc(badE.join(', '))}. Cseréld működő azonosítóra (Ügyfelek oldal).</span>`; ul.appendChild(li); }
        api('/api/validate', { method: 'POST', body: { xml: x } }).then(r => {
          if (my !== seq) return; const l = document.querySelector('#inv-checks li'); if (!l) return;
          const v = r.data || {}; const ok = r.ok && v.valid;
          l.innerHTML = `<span class="${ok ? 't-ok' : 't-bad'}"><b>${ok ? '✓' : '✗'}</b></span><span><b>XSD (szerver, ${esc(v.message || curInv.msg)})</b> · ${ok ? 'Érvényes.' : esc(((v.errors || []).slice(0, 3).map(e => e.message).join(' | ')) || v.error || 'Hiba.')}</span>`;
        }).catch(() => {});
      };
      const curXml = () => { const pre = $('#inv-xml'); return pre.dataset.full === '1' ? pre.textContent : invXml(); };
      window.__invCurXml = curXml; window.__invRedraw = () => invDraw();
      invDraw();
    }
    // MCP-kapcsolat leírása a Beállításokban
    { const host = document.getElementById('v-beallitasok'); if (host && !document.getElementById('st-mcp')) {
        const on = !!(LIVE.status && LIVE.status.mcp); const url = location.origin + '/mcp';
        const d = document.createElement('div'); d.className = 'panel'; d.id = 'st-mcp'; d.style.marginTop = '16px';
        d.innerHTML = `<h3 style="margin-top:0">MCP-kapcsolat (AI-kliensek)</h3><p>Állapot: ${on ? '<span class="tag t-ok">bekapcsolva</span>' : '<span class="tag t-mut">kikapcsolva</span> – a Netlify-on az <code>MCP_TOKEN</code> környezeti változó (legalább 32 véletlen karakter) kapcsolja be.'}</p>
          <p>Cím: <code>${esc(url)}</code> <button type="button" id="st-mcp-copy">Másolás</button></p>
          <ul class="note" style="margin:6px 0;padding-left:18px"><li><b>Claude Code / Claude Desktop</b>: távoli MCP-szerver ezzel a címmel, <code>Authorization: Bearer &lt;MCP_TOKEN&gt;</code> fejléccel.</li><li><b>Claude (claude.ai) egyéni connector</b>: cím <code>${esc(url)}/&lt;MCP_TOKEN&gt;</code> – a token a címben van, ezért a címet titokként kezeld.</li></ul>
          <p class="note">Eszközök: állapot, kapcsolatteszt, bejövő üzenetek, üzenet GUID-ra, napló, futások, teendők, XML-minta, XSD-ellenőrzés, beküldés, futás indítása és leállítása, teendő-válasz, ellenőri döntés. Minden beküldés a tesztzáron és az XSD-kapun megy át; a hívások a naplóba [MCP] jelöléssel kerülnek.</p>`;
        host.appendChild(d);
        d.querySelector('#st-mcp-copy').addEventListener('click', async e => { try { await navigator.clipboard.writeText(url); e.target.textContent = 'Másolva'; } catch (_) { e.target.textContent = 'Nem sikerült'; } });
    } }
    window.__tpQueue = QUEUE;                              // tesztekhez
    window.__invXmlFor = (id, set = {}) => { curInv = INV.find(v => v.id === id); for (const [k, v] of Object.entries(set)) vals[curInv.id + ':' + k] = v; return invXml(); };

    // Élő mód: a prototípus-feliratok cseréje
    document.querySelectorAll('.foot').forEach(f => { if (/Prototípus/.test(f.textContent)) f.textContent = 'A beküldés csak a NAV KKK2 ügyfél-tesztkörnyezetébe megy (tesztzár).'; });

    // Regressziós futás
    const rg = swap('run-go');
    if (rg) rg.addEventListener('click', () => startRun(+$('#run-n').value));

    // Terheléses teszt: több sablon, arányok, élő feladatlista
    { const h = $('#ld-bars-h'); if (h) h.hidden = true; const bb = $('#ld-bars'); if (bb) bb.hidden = true; }
    window.SKIPLD = SKIP; LD.validate = async xml => { const r = await api('/api/validate', { method: 'POST', body: { xml } }); if (!r.ok) throw new Error(r.data.error); return r.data; };
    ldCasesDraw();
    const lf = swap('ld-form');
    if (lf) lf.addEventListener('submit', async e => {
      e.preventDefault();
      const st = $('#ld-state'); const v = {}; let bad = false;
      for (const id of ldIds) { const s0 = $('#ld-' + id).value.trim(), [lo, hi] = ldLim[id]; $('#ld-' + id + '-e').textContent = ''; if (!/^\d+$/.test(s0) || +s0 < lo || +s0 > hi) { $('#ld-' + id + '-e').textContent = `Adj meg egész számot ${lo} és ${hi.toLocaleString('hu-HU')} között.`; bad = true; } else v[id] = +s0; }
      if (bad) return;
      if (!LD.items.length) { st.innerHTML = '<span class="err">Válassz legalább egy sablont (1. Sablonok kiválasztása).</span>'; return; }
      if (LD.items.some(t => t.xsd === 'run')) { st.textContent = 'Az XSD-ellenőrzés még fut, várj egy pillanatot.'; return; }
      const badT = LD.items.filter(t => t.xsd === 'bad');
      if (badT.length) { st.innerHTML = `<span class="err">XSD-hibás sablon: ${esc(badT.map(t => t.name).join(', '))}. Javítsd vagy vedd ki a listából.</span>`; return; }
      const items = [];
      for (const t of LD.items) {
        if (t.src === 'case') { const c = CASES.find(x => x.id === t.caseId); const r0 = liveXml(c, uuid().toUpperCase(), lrn('LD')); if (r0.skip) { st.innerHTML = `<span class="err">${esc(t.name)}: ${esc(r0.skip)}</span>`; return; } items.push({ caseId: c.id, name: c.id, xml: r0.xml, weight: t.weight, ...(LD.manual ? { count: t.count || 0 } : {}) }); }
        else items.push({ caseId: t.caseId, name: t.name, xml: t.xml, weight: t.weight, ...(LD.manual ? { count: t.count || 0 } : {}) });
      }
      st.textContent = `Indítás: ${items.length} sablon szerveroldali XSD-ellenőrzése…`;
      const r = await api('/api/load', { method: 'POST', body: { items, n: v.n, every: v.int, batch: v.batch, brake: v.brake } });
      const iv = ldR5(v.int);
      st.innerHTML = r.ok ? `<span class="t-ok">Elindítva (${esc(r.data.id)}): ${v.n.toLocaleString('hu-HU')} db, ${v.batch} db/köteg, ${items.length} sablon (${LD.manual ? 'darab ' + items.map(i => i.count).join(' + ') : 'arány ' + items.map(i => i.weight).join(':')}). Az első köteg most indul, a többi ${iv} percenként${iv !== v.int ? ' (5 perc többszörösére kerekítve)' : ''}.</span>` : `<span class="err">${esc(r.data.error || 'Nem indult el.')}</span>`;
      ldJobs();
    });
    const ls = swap('ld-stop');
    if (ls) ls.addEventListener('click', async () => {
      const r = await api('/api/load'); const run = (r.ok ? r.data.jobs : []).filter(j => j.status === 'fut');
      if (!run.length) { $('#ld-state').textContent = 'Nincs futó terheléses teszt.'; return; }
      for (const j of run) await api('/api/load/' + j.id, { method: 'DELETE' });
      $('#ld-state').textContent = `Leállítva: ${run.map(j => j.id).join(', ')}. A már elindított köteg még végigmegy.`; ldJobs();
    });
    async function ldJobs() {
      const host = $('#ld-jobs'); if (!host) return;
      const r = await api('/api/load').catch(() => null); if (!r || !r.ok) return;
      const js = r.data.jobs.slice(0, 10);
      if (!js.length) { host.innerHTML = ''; return; }
      const cur = js.find(j => j.status === 'fut') || js[0];
      $('#ld-bar').style.width = Math.min(100, cur.sent / cur.total * 100) + '%';
      host.innerHTML = `<h3 class="sec" style="margin-top:16px">Terheléses tesztek (szerver)</h3><div style="overflow-x:auto"><table class="stack"><thead><tr><th>Indítva</th><th>Sablonok (elküldve)</th><th>Haladás</th><th>Állapot</th><th></th></tr></thead><tbody>${js.map(j => `<tr><td data-l="Indítva">${esc(new Date(j.createdAt).toLocaleString('hu-HU'))}<br><small class="note mono">${esc(j.id)}</small></td><td data-l="Sablonok">${j.tpls.map(t => `${esc(t.name)} ×${t.weight}: ${(t.sent || 0).toLocaleString('hu-HU')}`).join('<br>')}</td><td data-l="Haladás">${j.sent.toLocaleString('hu-HU')} / ${j.total.toLocaleString('hu-HU')} · ${j.runs.length} köteg</td><td data-l="Állapot"><span class="tag ${j.status === 'fut' ? 't-ok' : j.status === 'kész' ? 't-mut' : 't-bad'}">${esc(j.status)}</span></td><td>${j.status === 'fut' ? `<button type="button" data-ldstop="${esc(j.id)}">Leállítás</button>` : ''}</td></tr>`).join('')}</tbody></table></div><p class="note">A kötegek a Regresszió › Futtatás alatt külön futásként is látszanak; a válaszok a Bejövő üzenetek oldalon.</p>`;
      host.querySelectorAll('[data-ldstop]').forEach(b => b.addEventListener('click', async () => { await api('/api/load/' + b.dataset.ldstop, { method: 'DELETE' }); ldJobs(); }));
    }
    window.addEventListener('hashchange', () => { if (location.hash === '#terheles') ldJobs(); });
    if (location.hash === '#terheles') ldJobs();
    setInterval(() => { if (location.hash === '#terheles' && !document.hidden) ldJobs(); }, 30000);

    // AI-értékelés a jegyzőkönyvhöz
    const at = swap('jk-aitry');
    if (at) at.addEventListener('click', async () => {
      if (!$('#jk-aion').checked) { say($('#jk-aistate'), 'Az AI-értékelés ki van kapcsolva.', 'err'); return; }
      say($('#jk-aistate'), 'Kérés a Gemini felé…');
      const model = $('#jk-model').value;
      try {
        const j = await aiJob('/api/ai-evaluate', { prompt: $('#jk-prompt').value, input: aiInput(), schema: SCHEMA, model: model || undefined }, s => say($('#jk-aistate'), `A Gemini dolgozik… ${s} mp`));
        AIRES = j.result; aiRespDraw();
        say($('#jk-aistate'), `Válasz megérkezett (${esc(j.model)}), a séma szerint érvényes.` + ((j.skipped || []).length ? ` Kihagyott modellek: ${esc(j.skipped.map(a => a.model + ' – ' + a.error).join('; '))}` : ''), 't-ok');
      } catch (e) { say($('#jk-aistate'), esc(e.message || 'Az AI-hívás nem sikerült; a jegyzőkönyv AI nélkül is elkészül.'), 'err'); }
    });

    // Ellenőri döntés mentése a szerverre is
    const obs = new MutationObserver(() => { const b = document.getElementById('rv-save'); if (b && !b.dataset.live) { b.dataset.live = '1'; b.addEventListener('click', () => setTimeout(() => { if (!LIVE.runId) return; for (const [caseId, r] of Object.entries(REV)) api('/api/reviews?runId=' + LIVE.runId, { method: 'POST', body: { caseId, ...r } }).catch(() => {}); }, 50)); } });
    obs.observe(document.getElementById('rv-form'), { childList: true, subtree: true });

    // Teendők: valódi beküldés a válaszra
    const origBind = bindTd;
    bindTd = function (t) {
      origBind(t);
      const sd = swap('td-send'); if (!sd) return;
      sd.addEventListener('click', async () => {
        const m = $('#td-msg');
        if (t.reply !== 'CCH07' && t.docs.some((d, i) => !t.files[i])) { m.textContent = 'Minden kért okmányhoz tölts fel fájlt, vagy generálj tesztokmányt.'; return; }
        window.FULLB64 = true; const x = replyXml(t); window.FULLB64 = false;
        m.textContent = 'Beküldés…';
        const r = await api('/api/send', { method: 'POST', body: { xml: x, caseId: t.c, label: `${t.reply} válasz (${t.in})`, allowInvalid: t.reply === 'CCH46' || t.reply === 'IM483' } });
        if (r.ok) { t.st = 'elküldve'; if (t.live) api('/api/inbox/' + t.id, { method: 'POST', body: { status: 'elküldve', replyRunId: r.data.runId } }); tdDraw(); say($('#td-msg'), `Elküldve, status.ID=${r.data.upload.statusId}. A CCH29/CD916 a letöltés után jelenik meg.`, 't-ok'); }
        else m.textContent = (r.data.error || 'Nem ment el.') + ' ' + (r.data.errors || []).slice(0, 3).map(e => e.message).join(' | ');
      });
    };

    // AI-számla a szerveren (Gemini), ha a böngészőben nincs Claude-kapcsolat
    if (!window.SMP_SERVER) window.SMP_SERVER = true;

    // Ütemezés panel a Beállításokban
    scheduleUI();

    // Navigáció: napló és teendők frissítése megnyitáskor
    window.addEventListener('hashchange', () => { if (location.hash === '#naplo') loadLog(); if (location.hash === '#teendok') loadInbox(); });
    loadLog(); loadInbox();
    const last = localStorageGet('lv-run'); if (last) { LIVE.runId = last; poll(); }
    else { $('#ov-title').textContent = 'Még nincs élő regressziós futás'; $('#ov-sub').textContent = 'Indíts regressziós futást a Futtatás fülön. Addig a lenti számok csak bemutató (demó) adatok, nem valódi NAV-eredmények.';
      drawRun([], 'Még nincs élő regressziós futás'); $('#run-state').textContent = 'Élő futás még nem volt; indítsd a „Regresszió indítása” gombbal.'; $('#run-report').innerHTML = '<p class="note">Az első élő futás után itt jelenik meg az összegzés, az eltérések és az AI-értékelés.</p>'; }
  }

  async function scheduleUI() {
    const host = document.querySelector('#v-beallitasok .grid2 > div') || document.getElementById('v-beallitasok');
    if (!host || document.getElementById('sc-panel')) return;
    const p = document.createElement('div'); p.className = 'panel'; p.id = 'sc-panel';
    const days = ['V', 'H', 'K', 'Sze', 'Cs', 'P', 'Szo'];
    p.innerHTML = `<h3>Ütemezett regressziós futás</h3><p class="note">A szerver ötpercenként nézi, esedékes-e a futás (budapesti idő).</p>
      <div class="row" style="margin-top:8px">${days.map((d, i) => `<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" data-d="${i}">${d}</label>`).join('')}</div>
      <div class="row" style="margin-top:8px"><label class="f">Időpont<input id="sc-time" value="06:30" style="width:6em"></label><label class="f">Esetszám<select id="sc-n"><option>10</option><option selected>100</option></select></label><label style="display:flex;gap:6px;align-items:center;margin-top:18px"><input type="checkbox" id="sc-on"> bekapcsolva</label></div>
      <div class="row" style="margin-top:10px"><button id="sc-save">Mentés</button><span class="note" id="sc-r"></span></div>`;
    host.appendChild(p);
    const cur = await api('/api/schedule').catch(() => null);
    if (cur && cur.ok) { const d = cur.data; (d.days || []).forEach(i => { const c = p.querySelector(`[data-d="${i}"]`); if (c) c.checked = true; }); if (d.time) $('#sc-time').value = d.time; if (d.n) $('#sc-n').value = d.n; $('#sc-on').checked = !!d.enabled; }
    $('#sc-save').addEventListener('click', async () => {
      const ds = [...p.querySelectorAll('[data-d]')].filter(c => c.checked).map(c => +c.dataset.d);
      const cases = []; for (const c of CASES) { const r = liveXml(c, uuid().toUpperCase(), lrn('SC')); if (!r.skip && c.id !== 'NEG-01') cases.push({ caseId: c.id, xml: r.xml, allowInvalid: !!r.allowInvalid, asUser: r.asUser || null }); }
      const r = await api('/api/schedule', { method: 'POST', body: { enabled: $('#sc-on').checked, days: ds, time: $('#sc-time').value.trim(), n: +$('#sc-n').value, cases } });
      say($('#sc-r'), r.ok ? `Mentve (${r.data.cases} teszteset sablonja).` : esc(r.data.error), r.ok ? 't-ok' : 'err');
    });
  }

  /* ---------- Indulás ---------- */
  async function boot() {
    let r;
    try { r = await fetch('/api/status', { credentials: 'same-origin' }); } catch (_) { r = null; }
    if (!r || r.status === 404 || !(r.headers.get('content-type') || '').includes('json')) { badge('Demó mód: szimuláció, nincs szerver', 't-mut'); return; }
    if (r.status === 401) { badge('Élő mód: belépés szükséges', 't-warn'); showLogin(); return; }
    const s = await r.json().catch(() => null);
    if (!s || !s.live) { badge('Demó mód', 't-mut'); return; }
    if (!s.testLock) { badge('TESZTZÁR HIBA: a végpont nem a NAV tesztkörnyezete', 't-bad'); return; }
    LIVE.on = true; LIVE.status = s;
    badge('Élő mód', 't-ok');
    const lo = document.createElement('button'); lo.textContent = 'Kilépés'; lo.style.cssText = 'min-height:34px;padding:0 12px;font-size:13px';
    lo.addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.reload(); });
    document.getElementById('lv-mode').appendChild(lo);
    wire();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
