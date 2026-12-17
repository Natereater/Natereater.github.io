/* ==========================================================================
   Points calculator — mark ⇄ points, equivalents, ladder, saved list
   ========================================================================== */
(function () {
  'use strict';
  const T = window.Track;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = T.esc;

  const LS = 'nr-points-v1';
  const saved = T.store.get(LS, {});
  const state = {
    tables: null,
    sex: saved.sex || 'm',
    event: saved.event || 'PV',
    mark: null,      // the mark as entered/displayed (hand time if hand-timed)
    pts: null,
    hand: false,
    tab: saved.tab || 'equiv',
    fam: saved.fam || 'all',
    step: saved.step || 25,
    recent: saved.recent || [],
    list: saved.list || [],
    myPRs: new Map(),
  };
  const persist = () => T.store.set(LS, {
    sex: state.sex, event: state.event, mark: state.mark, tab: state.tab, fam: state.fam,
    step: state.step, recent: state.recent, list: state.list,
  });

  // Event swaps when changing between men's and women's tables
  const COUNTERPART = {
    '110mH': '100mH', '100mH': '110mH', '300mH': '400mH',
    decathlon: 'heptathlon', heptathlon: 'decathlon', indoor_hep: 'indoor_pent', indoor_pent: 'indoor_hep',
  };
  const ALIASES = {
    PV: 'vault pole', HJ: 'high', LJ: 'long', TJ: 'triple hop', SP: 'shot', DT: 'discus disc', HT: 'hammer', JT: 'javelin jav',
    decathlon: 'dec multi combined', heptathlon: 'hep multi combined', indoor_hep: 'hep multi indoor', indoor_pent: 'pent multi indoor',
    '2000mSC': 'steeple steeplechase', '3000mSC': 'steeple steeplechase', '4x1': 'relay 4x100', '4x2': 'relay 4x200', '4x4': 'relay 4x400',
    half_marathon: 'road half 21k', marathon: 'road 42k', '100K': 'road ultra', mile: '1609', '2_mile': '3200 two', '5K': '5k', '10K': '10k',
    '60mH': 'hurdles indoor', '60m': 'indoor dash', '100m': 'dash', '110mH': 'hurdles highs', '300mH': 'hurdles', '400mH': 'hurdles intermediates',
  };

  /* ---------- Helpers ---------- */
  const tbl = (sex, ev) => state.tables && state.tables[sex || state.sex] && state.tables[sex || state.sex][ev || state.event];
  const meta = ev => T.eventMeta(ev || state.event);
  const eventsFor = sex => T.EVENTS.filter(e => state.tables && state.tables[sex] && state.tables[sex][e.key]);
  const handAdj = () => (state.hand ? T.handTimeAdjust(state.event) : 0);

  function distOf(key) {
    const special = { mile: 1609.344, '2_mile': 3218.688, '2K': 2000, '3K': 3000, '5K': 5000, '10K': 10000, '4x1': 400, '4x2': 800, '4x4': 1600,
      half_marathon: 21097.5, marathon: 42195, '100K': 100000 };
    if (special[key]) return special[key];
    const m = /^(\d+)m/.exec(key);
    return m ? +m[1] : null;
  }
  const fmtPace = s => { const t = T.formatTime(s, 1); return t.includes(':') ? t : '0:' + t.padStart(2, '0'); };
  function paceText(ev, x) {
    const d = distOf(ev);
    if (!d || !x) return '';
    if (d <= 400) return `${(d / x).toFixed(2)} m/s avg`;
    if (d < 5000) return `${(x / d * 400).toFixed(1)}s per 400m`;
    return `${fmtPace(x / d * 1000)}/km · ${fmtPace(x / d * 1609.344)}/mi`;
  }
  function fmtMark(x, ev, withUnit) {
    if (x == null || !isFinite(x)) return '—';
    const s = T.formatMark(x, ev);
    return withUnit && meta(ev).kind === 'dist' ? s + 'm' : s;
  }
  function inputMarkText(x, ev) {
    if (x == null || !isFinite(x)) return '';
    const k = meta(ev).kind;
    if (k === 'score') return String(Math.round(x));
    return T.formatMark(x, ev);
  }
  function auxFor(ev, x) {
    const k = meta(ev).kind;
    if (x == null) return '';
    if (k === 'dist') return T.feetInches(x);
    if (k === 'time') return paceText(ev, x);
    return '';
  }
  function diffText(a, b, ev) { // a - b, signed, in the event's units
    const k = meta(ev).kind, d = a - b;
    if (Math.abs(d) < 1e-9) return '±0';
    const sign = d > 0 ? '+' : '−';
    if (k === 'dist') return sign + Math.abs(d).toFixed(2);
    if (k === 'score') return sign + T.fmtInt(Math.abs(d));
    return sign + T.formatTime(Math.abs(d), meta(ev).prec);
  }

  /* ---------- Core conversions ---------- */
  function setFromMark(x, from) {
    state.mark = x;
    const eff = x == null ? null : x + handAdj();
    state.pts = eff == null ? null : T.points(tbl(), eff);
    render(from);
  }
  function setFromPts(p, from) {
    state.pts = p;
    if (p == null) { state.mark = null; render(from); return; }
    const x = T.markFor(tbl(), p, meta().prec);
    state.mark = x == null ? null : Math.max(0, +(x - handAdj()).toFixed(2));
    render(from);
  }
  function setEvent(ev) {
    if (!tbl(state.sex, ev)) return;
    state.event = ev;
    state.recent = [ev, ...state.recent.filter(e => e !== ev)].slice(0, 6);
    if (!T.handTimeAdjust(ev)) state.hand = false;
    $('#handIn').checked = state.hand;
    if (state.pts != null) setFromPts(state.pts); else render();
  }
  function setSex(sex) {
    const prevEvent = state.event;
    state.sex = sex;
    let ev = state.event;
    if (!tbl(sex, ev)) ev = COUNTERPART[ev] && tbl(sex, COUNTERPART[ev]) ? COUNTERPART[ev] : '100m';
    if (ev === prevEvent && state.mark != null) setFromMark(state.mark);
    else { state.event = ev; if (state.pts != null) setFromPts(state.pts); else render(); }
  }

  /* ---------- Rendering ---------- */
  let urlTimer = null;
  function render(skip) {
    const ev = state.event, m = meta(ev), t = tbl();
    // event button
    $('#evIco').innerHTML = T.eventIcon(ev, 12);
    $('#evCode').textContent = m.short;
    $('#evFam').textContent = T.FAMILIES[m.fam].name + (m.indoor ? ' · indoor' : '');
    $('#evName').textContent = m.name;
    const stepTxt = m.prec >= 1 ? '1' : '.01';
    $('#markMinus').textContent = '−' + stepTxt; $('#markPlus').textContent = '+' + stepTxt;
    // mark field
    const fmtHint = m.kind === 'dist' ? 'metres or ft-in' : m.kind === 'score' ? 'score' : (m.prec >= 1 ? 'h:mm:ss' : distOf(ev) >= 500 ? 'm:ss.xx' : 'seconds');
    $('#markFmt').textContent = fmtHint;
    $('#markUnit').textContent = m.kind === 'dist' ? 'm' : '';
    const markIn = $('#markIn'), ptsIn = $('#ptsIn');
    markIn.placeholder = T.placeholderFor(ev).replace('e.g. ', '');
    if (skip !== 'mark') { markIn.value = inputMarkText(state.mark, ev); markIn.classList.remove('bad'); }
    if (skip !== 'pts') { ptsIn.value = state.pts == null ? '' : String(state.pts); ptsIn.classList.remove('bad'); }
    ptsIn.placeholder = '0';
    // aux lines
    let aux = auxFor(ev, state.mark);
    if (state.hand && state.mark != null) aux = `FAT ${T.formatMark(state.mark + handAdj(), ev)}` + (aux ? ' · ' + aux : '');
    $('#markAux').innerHTML = aux ? esc(aux) : '&nbsp;';
    let paux = '&nbsp;';
    if (state.pts != null && state.mark != null && t) {
      const x = state.mark + handAdj();
      const slope = Math.abs(2 * t.a * (x + t.b));
      const unit = m.kind === 'dist' ? 'cm' : m.kind === 'score' ? 'point' : m.prec >= 1 ? 'second' : '0.01s';
      const per = m.kind === 'score' || m.prec >= 1 ? slope : slope * 0.01;
      if (state.pts > 0) paux = `≈ <b>${per < 10 ? per.toFixed(per < 1 ? 2 : 1) : Math.round(per)}</b> pts / ${unit}`;
    }
    $('#ptsAux').innerHTML = paux;
    // notes
    const note = $('#rangeNote');
    if (state.pts != null && state.pts > 1400) { note.hidden = false; note.textContent = 'Above 1400 pts: beyond the tables, extrapolated'; }
    else if (state.pts === 0 && state.mark != null) { note.hidden = false; note.textContent = 'Below the scoring floor of the table (0 pts)'; }
    else note.hidden = true;
    // hand timing
    const adj = T.handTimeAdjust(ev);
    $('#handRow').hidden = !adj;
    $('#handAdj').textContent = adj ? `+${adj.toFixed(2)}s` : '';
    renderPRChip();
    renderPanel();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => { syncURL(); persist(); }, 250);
  }

  function renderPRChip() {
    const ev = state.event;
    const pr = state.sex === 'm' ? state.myPRs.get(ev) : null;
    const chip = $('#myPR');
    if (pr) {
      chip.hidden = false;
      chip.innerHTML = `<svg width="11" height="11"><use href="#i-star"/></svg>PR ${esc(fmtMark(pr.value, ev, true))} · ${pr.pts}`;
      chip.title = `Nathaniel's PR — ${pr.date} · ${pr.location}. Click to load.`;
    } else chip.hidden = true;
  }

  const desk = window.matchMedia('(min-width: 981px)');

  // Precise ladder step: [STEP][−][ 25 ][+] — type a number, arrows, or click
  const STEP_MIN = 1, STEP_MAX = 500;
  const stepField = () => `<span class="num-field" data-nf="step"><span class="nf-l">Step</span><button data-nfstep="-1" aria-label="Smaller step">−</button><input inputmode="numeric" value="${state.step}" aria-label="Ladder step in points" autocomplete="off"><button data-nfstep="1" aria-label="Bigger step">+</button></span>`;
  function setStep(v, refocus) {
    v = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(v)));
    if (!isFinite(v)) return;
    state.step = v; persist();
    renderPanel(refocus);
  }
  function bindStepFields(root) {
    let timer = null;
    root.addEventListener('input', e => {
      if (!e.target.closest('[data-nf="step"]')) return;
      e.target.value = e.target.value.replace(/[^\d]/g, '');
      clearTimeout(timer);
      const v = parseInt(e.target.value, 10);
      if (isFinite(v) && v >= STEP_MIN) timer = setTimeout(() => setStep(v, root), 300);
    });
    root.addEventListener('keydown', e => {
      if (!e.target.closest('[data-nf="step"]') || e.target.tagName !== 'INPUT') return;
      if (e.key === 'Enter') { clearTimeout(timer); const v = parseInt(e.target.value, 10); if (isFinite(v)) setStep(v, root); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); clearTimeout(timer);
        setStep(state.step + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1), root);
      }
    });
    root.addEventListener('focusout', e => {
      if (!e.target.closest || !e.target.closest('[data-nf="step"]') || e.target.tagName !== 'INPUT') return;
      clearTimeout(timer);
      const v = parseInt(e.target.value, 10);
      if (isFinite(v) && v !== state.step) setStep(v); else e.target.value = state.step;
    });
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-nfstep]');
      if (b) { e.stopPropagation(); clearTimeout(timer); setStep(state.step + +b.dataset.nfstep); }
    });
  }

  function renderPanel(refocusRoot) {
    const tab = desk.matches && state.tab === 'ladder' ? 'equiv' : state.tab;
    $$('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('#savedCount').textContent = state.list.length ? String(state.list.length) : '';
    const body = $('#panelBody');
    body.innerHTML = tab === 'ladder' ? ladderHTML(8, true) : tab === 'saved' ? savedHTML() : equivHTML();
    const lb = $('#ladderBody'), ctl = $('#ladderCtl');
    if (desk.matches) {
      $('#ladderEv').textContent = '// ' + meta().short;
      if (!ctl.firstChild) ctl.innerHTML = stepField();
      const inp = ctl.querySelector('input');
      if (document.activeElement !== inp) inp.value = state.step;
      lb.innerHTML = ladderHTML(14, false);
      const cur = lb.querySelector('.lad-row.cur');
      if (cur) lb.scrollTop = cur.offsetTop - lb.clientHeight / 2 + cur.offsetHeight / 2;
    } else lb.innerHTML = '';
    if (refocusRoot === body) {
      const inp = body.querySelector('[data-nf="step"] input');
      if (inp) { inp.focus(); const n = inp.value.length; inp.setSelectionRange(n, n); }
    }
  }

  function equivHTML() {
    const evs = eventsFor(state.sex);
    const fams = T.FAMILY_ORDER.filter(f => evs.some(e => e.fam === f));
    if (state.fam !== 'all' && !fams.includes(state.fam)) state.fam = 'all';
    const p = state.pts;
    const showPR = state.sex === 'm' && state.myPRs.size > 0 && p != null;
    let h = `<div class="p-head"><p>${p == null ? 'Enter a mark or points to see equivalents' : `Marks worth <b>${p} pts</b> // ${state.sex === 'm' ? 'men’s' : 'women’s'} tables`}</p></div>`;
    h += `<div class="fam-chips">` + [['all', 'All', null], ...fams.map(f => [f, T.FAMILIES[f].name, T.familyColor(f)])]
      .map(([k, l, c]) => `<button class="fam-chip" data-fam="${k}" aria-pressed="${state.fam === k}">${c ? `<i style="background:${c}"></i>` : ''}${esc(l)}</button>`).join('') + `</div>`;
    for (const f of fams) {
      if (state.fam !== 'all' && state.fam !== f) continue;
      const list = evs.filter(e => e.fam === f);
      h += `<div class="eq-group"><h4 class="eq-title">${esc(T.FAMILIES[f].name)}</h4>`;
      for (const e of list) {
        const x = p == null ? null : T.markFor(tbl(state.sex, e.key), p, e.prec);
        const sub = auxFor(e.key, x);
        const pr = state.sex === 'm' ? state.myPRs.get(e.key) : null;
        let prCell = '<span class="pr"></span>';
        if (pr && p != null) {
          const d = pr.pts - p;
          prCell = `<span class="pr ${d > 0 ? 'up' : d < 0 ? 'down' : ''}" title="Your PR: ${esc(fmtMark(pr.value, e.key, true))} (${pr.pts} pts)">${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}</span>`;
        }
        h += `<button class="eq-row${e.key === state.event ? ' cur' : ''}" data-ev="${e.key}" title="Switch to ${esc(e.name)}">
          ${T.eventIcon(e.key, 10)}<span class="code">${esc(e.short)}</span><span class="nm">${esc(e.name)}</span>
          <span class="mk">${esc(x == null ? '—' : T.formatMark(x, e.key))}${x != null && e.kind === 'dist' ? '<small>m</small>' : ''}</span>
          <span class="aux">${esc(sub)}</span>${prCell}
        </button>`;
      }
      h += `</div>`;
    }
    if (showPR) h += `<div class="eq-legend">Right column: your PR minus ${p} pts · <span class="up">+ PR is better</span> · <span class="down">− PR is short</span></div>`;
    return h;
  }

  function ladderHTML(half, withHead) {
    const ev = state.event, m = meta(ev), t = tbl(), step = state.step;
    const p = state.pts == null ? 800 : state.pts;
    const center = Math.round(p / step) * step;
    const rows = new Set();
    for (let i = -half; i <= half; i++) { const v = center + i * step; if (v >= 0 && v <= 1400) rows.add(v); }
    if (state.pts != null && state.pts <= 1400) rows.add(state.pts);
    const curMark = state.mark != null ? state.mark + handAdj() : null;
    const list = [...rows].sort((a, b) => b - a);
    const auxHead = m.kind === 'dist' ? 'Imperial' : m.kind === 'time' && distOf(ev) ? 'Pace' : '';
    let h = withHead ? `<div class="p-head"><p><b>${esc(m.short)}</b> // marks by points</p>${stepField()}</div>` : '';
    h += `<div class="ladder"><div class="lad-head"><span>Pts</span><span>Mark</span><span>${auxHead}</span><span>Δ current</span></div>`;
    for (const v of list) {
      const x = T.markFor(t, v, m.prec);
      const isCur = state.pts != null && v === state.pts;
      let delta = '';
      if (curMark != null && x != null && !isCur) {
        const better = m.kind === 'time' ? x < curMark : x > curMark;
        delta = `<span class="ld${better ? ' better' : ''}">${esc(diffText(x, curMark, ev))}${m.kind === 'dist' ? 'm' : m.kind === 'time' ? 's' : ''}</span>`;
      } else delta = `<span class="ld">${isCur ? 'CURRENT' : ''}</span>`;
      h += `<button class="lad-row${isCur ? ' cur' : ''}${v % 100 === 0 ? ' milestone' : ''}" data-pts="${v}">
        <span class="lp">${v}</span><span class="lm">${esc(fmtMark(x, ev, true))}</span><span class="li">${esc(auxFor(ev, x))}</span>${delta}</button>`;
    }
    return h + `</div>`;
  }

  function savedHTML() {
    const L = state.list;
    if (!L.length) return `<div class="empty">[ Nothing saved ]<br>Press <b>Save</b> or <b>Enter</b> in a field to keep a conversion here<br>— handy for comparing marks across events</div>`;
    const total = L.reduce((s, e) => s + (e.pts || 0), 0);
    const best = Math.max(...L.map(e => e.pts || 0));
    let h = `<div class="saved-sum">
      <div class="sum-tile"><b>${L.length}</b><span class="lbl">Saved</span></div>
      <div class="sum-tile"><b>${T.fmtInt(total)}</b><span class="lbl">Total pts</span></div>
      <div class="sum-tile"><b>${Math.round(total / L.length)}</b><span class="lbl">Average</span></div>
      <div class="sum-tile"><b>${best}</b><span class="lbl">Best</span></div>
    </div><div class="saved-list">`;
    L.forEach((e, i) => {
      const m = T.eventMeta(e.event), c = T.eventColor(e.event);
      const f = best ? (e.pts / best) : 0;
      h += `<div class="sv-row">${T.eventIcon(e.event, 10)}
        <button class="sv-main" data-load="${i}" title="Load into calculator"><b>${esc(fmtMark(e.mark, e.event, true))}</b><small>${esc(m.name)}</small><span class="sex-tag">${e.sex === 'm' ? 'M' : 'W'}</span>
          <div>${e.hand ? 'Hand · ' : ''}${T.isoDate(e.t)}${best && e.pts !== best ? ` · ${e.pts - best} vs best` : ''}</div></button>
        <span class="meter" style="color:${c}"><i style="width:${(f * 100).toFixed(1)}%;width:round(down,${(f * 100).toFixed(1)}%,5px)"></i></span>
        <span class="sv-pts">${e.pts}</span>
        <button class="sv-del" data-del="${i}" aria-label="Remove"><svg width="11" height="11"><use href="#i-close"/></svg></button>
      </div>`;
    });
    return h + `</div><div class="sv-tools"><button class="btn btn-ghost" data-clear>Clear all</button></div>`;
  }

  /* ---------- Event picker ---------- */
  let kbIndex = -1;
  function openPicker() {
    $('#picker').hidden = false; $('#pickerScrim').hidden = false;
    const s = $('#pickerSearch'); s.value = ''; renderPicker();
    setTimeout(() => s.focus({ preventScroll: true }), 30);
  }
  function closePicker() { $('#picker').hidden = true; $('#pickerScrim').hidden = true; }
  function renderPicker() {
    const q = $('#pickerSearch').value.trim().toLowerCase();
    const evs = eventsFor(state.sex);
    const match = e => !q || [e.name, e.short, e.key, T.FAMILIES[e.fam].name, ALIASES[e.key] || ''].join(' ').toLowerCase().includes(q);
    const item = e => `<button class="pk-item${e.key === state.event ? ' cur' : ''}" data-ev="${e.key}">${T.eventIcon(e.key, 12)}<span class="code">${esc(e.short)}</span><span class="nm">${esc(e.name)}${e.indoor ? ' <small>(indoor)</small>' : ''}</span></button>`;
    let h = '';
    if (!q) {
      const rec = state.recent.map(k => evs.find(e => e.key === k)).filter(Boolean);
      if (rec.length) h += `<div class="pk-group"><h4 class="pk-title">Recent</h4><div class="pk-grid">${rec.map(item).join('')}</div></div>`;
    }
    for (const f of T.FAMILY_ORDER) {
      const list = evs.filter(e => e.fam === f && match(e));
      if (list.length) h += `<div class="pk-group"><h4 class="pk-title">${esc(T.FAMILIES[f].name)}</h4><div class="pk-grid">${list.map(item).join('')}</div></div>`;
    }
    $('#pickerBody').innerHTML = h || `<div class="pk-empty">[ No match for “${esc(q)}” ]</div>`;
    kbIndex = q ? 0 : -1;
    highlightKb();
  }
  function pickerItems() { return $$('#pickerBody .pk-item'); }
  function highlightKb() {
    const items = pickerItems();
    items.forEach((b, i) => b.classList.toggle('kb', i === kbIndex));
    if (items[kbIndex]) items[kbIndex].scrollIntoView({ block: 'nearest' });
  }

  /* ---------- Actions ---------- */
  function currentText() {
    const m = meta();
    return `${m.name} (${state.sex === 'm' ? 'Men' : 'Women'}): ${fmtMark(state.mark, state.event, true)}${state.hand ? ' (hand)' : ''} = ${state.pts} pts`;
  }
  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); T.toast(msg || 'Copied'); }
    catch (_) { T.toast('Copy not available'); }
  }
  function saveCurrent() {
    if (state.pts == null || state.mark == null) { T.toast('Enter a mark first'); return; }
    state.list.unshift({ sex: state.sex, event: state.event, mark: state.mark, pts: state.pts, hand: state.hand, t: Date.now() });
    state.list = state.list.slice(0, 100);
    persist();
    renderPanel();
    T.toast(`Saved · ${state.list.length} in list`);
  }
  function stepMark(dir, mult) {
    const m = meta();
    let x = state.mark;
    if (x == null) x = T.markFor(tbl(), 800, m.prec);
    const k = Math.round(1 / m.prec);
    x = Math.round((x + dir * m.prec * mult) * k) / k;
    if (x <= 0) return;
    setFromMark(x);
  }
  function stepPts(dir, mult) {
    const p = Math.max(0, (state.pts == null ? 800 : state.pts) + dir * mult);
    setFromPts(p);
  }

  function syncURL() {
    const p = new URLSearchParams();
    p.set('s', state.sex); p.set('e', state.event);
    if (state.mark != null) p.set('m', inputMarkText(state.mark, state.event));
    if (state.hand) p.set('h', '1');
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }

  /* ---------- Personal PRs from the marks page data ---------- */
  async function loadMyPRs() {
    try {
      const files = ['high_school_marks.json', 'college_marks.json', 'unnattached_marks.json'];
      const lists = await Promise.all(files.map(f => fetch(f).then(r => (r.ok ? r.json() : []))));
      const best = new Map();
      for (const r of lists.flat()) {
        const t = tbl('m', r.event); if (!t) continue;
        const value = T.parseMark(r.mark, r.event), pts = T.points(t, value);
        if (pts == null) continue;
        const b = best.get(r.event);
        if (!b || pts > b.pts) best.set(r.event, { value, pts, date: r.date, location: r.location || '' });
      }
      state.myPRs = best;
      renderPRChip();
      renderPanel();
    } catch (_) { /* optional */ }
  }

  /* ---------- Wiring ---------- */
  function bind() {
    const sexSeg = T.initSeg($('#sexSeg'), state.sex, v => setSex(v));
    bind.sexSeg = sexSeg;
    $('#eventBtn').addEventListener('click', openPicker);
    $('#pickerClose').addEventListener('click', closePicker);
    $('#pickerScrim').addEventListener('click', closePicker);
    $('#pickerSearch').addEventListener('input', renderPicker);
    $('#pickerSearch').addEventListener('keydown', e => {
      const items = pickerItems();
      if (e.key === 'ArrowDown') { kbIndex = Math.min(items.length - 1, kbIndex + 1); highlightKb(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { kbIndex = Math.max(0, kbIndex - 1); highlightKb(); e.preventDefault(); }
      else if (e.key === 'Enter') { const b = items[Math.max(0, kbIndex)]; if (b) { setEvent(b.dataset.ev); closePicker(); } e.preventDefault(); }
    });
    $('#pickerBody').addEventListener('click', e => {
      const b = e.target.closest('[data-ev]');
      if (b) { setEvent(b.dataset.ev); closePicker(); }
    });

    const markIn = $('#markIn'), ptsIn = $('#ptsIn');
    markIn.addEventListener('input', () => {
      const raw = markIn.value.trim();
      if (!raw) { state.mark = null; state.pts = null; render('mark'); return; }
      const x = T.parseMark(raw, state.event);
      if (!isFinite(x) || x <= 0) { markIn.classList.add('bad'); return; }
      markIn.classList.remove('bad');
      setFromMark(x, 'mark');
      if (meta().kind === 'dist' && T.parseDistance(raw).imperial) $('#markAux').innerHTML = `= <b>${x.toFixed(2)} m</b> · ${esc(T.feetInches(x))}`;
    });
    markIn.addEventListener('blur', () => { if (!markIn.classList.contains('bad')) markIn.value = inputMarkText(state.mark, state.event); });
    ptsIn.addEventListener('input', () => {
      const raw = ptsIn.value.replace(/[^\d]/g, '');
      if (raw !== ptsIn.value) ptsIn.value = raw;
      if (!raw) { state.pts = null; state.mark = null; render('pts'); return; }
      setFromPts(Math.min(9999, parseInt(raw, 10)), 'pts');
    });
    for (const [el, fn] of [[markIn, stepMark], [ptsIn, stepPts]]) {
      el.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          fn(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey ? 10 : 1);
        } else if (e.key === 'Enter') { e.preventDefault(); el.blur(); saveCurrent(); }
      });
      el.addEventListener('focus', () => setTimeout(() => el.select(), 0));
    }

    // steppers with press-and-hold repeat
    $$('.step').forEach(b => {
      let timer = null, iv = null;
      const fire = (ev) => (b.dataset.step === 'mark' ? stepMark : stepPts)(+b.dataset.dir, ev && ev.shiftKey ? 10 : 1);
      const stop = () => { clearTimeout(timer); clearInterval(iv); timer = iv = null; };
      b.addEventListener('pointerdown', ev => {
        ev.preventDefault(); fire(ev);
        timer = setTimeout(() => { iv = setInterval(() => fire(ev), 60); }, 380);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, stop));
      b.addEventListener('click', ev => { if (ev.detail === 0) fire(ev); }); // keyboard activation
    });

    $('#handIn').addEventListener('change', e => {
      state.hand = e.target.checked;
      if (state.mark != null) setFromMark(state.mark); else render();
    });
    $('#myPR').addEventListener('click', () => { const pr = state.myPRs.get(state.event); if (pr) { state.hand = false; $('#handIn').checked = false; setFromMark(pr.value); } });
    $('#copyBtn').addEventListener('click', () => state.pts == null ? T.toast('Enter a mark first') : copyText(currentText(), 'Result copied'));
    $('#shareBtn').addEventListener('click', async () => {
      syncURL();
      const url = location.href;
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ title: 'Points Calculator', text: state.pts != null ? currentText() : '', url }); return; } catch (_) { /* fall through */ }
      }
      copyText(url, 'Link copied');
    });
    $('#saveBtn').addEventListener('click', saveCurrent);

    $$('.tabs button').forEach(b => b.addEventListener('click', () => { state.tab = b.dataset.tab; persist(); renderPanel(); }));
    $('#ladderBody').addEventListener('click', e => {
      const row = e.target.closest('[data-pts]');
      if (row) setFromPts(+row.dataset.pts);
    });
    bindStepFields($('#ladderCtl'));
    bindStepFields($('#panelBody'));
    (desk.addEventListener ? desk.addEventListener.bind(desk, 'change') : desk.addListener.bind(desk))(() => renderPanel());
    $('#panelBody').addEventListener('click', e => {
      const fam = e.target.closest('[data-fam]');
      if (fam) { state.fam = fam.dataset.fam; persist(); renderPanel(); return; }
      const card = e.target.closest('.eq-row[data-ev]');
      if (card) {
        setEvent(card.dataset.ev);
        if (window.innerWidth <= 980) $('#hero').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const row = e.target.closest('[data-pts]');
      if (row) { setFromPts(+row.dataset.pts); return; }
      const load = e.target.closest('[data-load]');
      if (load) {
        const s = state.list[+load.dataset.load];
        if (s) {
          state.sex = s.sex; bind.sexSeg.set(s.sex);
          state.event = s.event; state.hand = !!s.hand; $('#handIn').checked = state.hand;
          setFromMark(s.mark);
          if (window.innerWidth <= 980) $('#hero').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      const del = e.target.closest('[data-del]');
      if (del) { state.list.splice(+del.dataset.del, 1); persist(); renderPanel(); return; }
      if (e.target.closest('[data-clear]')) {
        const old = state.list; state.list = []; persist(); renderPanel();
        T.toast(`Cleared ${old.length} saved`);
      }
    });

    document.addEventListener('keydown', e => {
      const typing = e.target.closest && e.target.closest('input, textarea, select');
      if (e.key === 'Escape' && !$('#picker').hidden) { closePicker(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); openPicker(); }
      else if (e.key === 'c' && state.pts != null) copyText(currentText(), 'Result copied');
      else if (e.key === 'm' || e.key === 'w') { if (state.sex !== e.key) { bind.sexSeg.set(e.key); setSex(e.key); } }
    });
  }

  async function init() {
    bind();
    try {
      state.tables = await T.loadTables('conversion.csv');
    } catch (err) {
      $('#panelBody').innerHTML = `<div class="empty">[ ERR ] Could not load the scoring tables<br>${esc(err.message)}</div>`;
      return;
    }
    // URL → state (falls back to the last session)
    const q = new URLSearchParams(location.search);
    const sex = q.get('s') === 'w' ? 'w' : q.get('s') === 'm' ? 'm' : state.sex;
    state.sex = state.tables[sex] ? sex : 'm';
    bind.sexSeg.set(state.sex);
    const ev = q.get('e');
    if (ev && tbl(state.sex, ev)) state.event = ev;
    if (!tbl()) state.event = COUNTERPART[state.event] && tbl(state.sex, COUNTERPART[state.event]) ? COUNTERPART[state.event] : 'PV';
    if (!T.handTimeAdjust(state.event)) state.hand = false;
    else state.hand = q.get('h') === '1';
    $('#handIn').checked = state.hand;
    const qm = q.get('m'), qp = q.get('p');
    if (qm != null) {
      const x = T.parseMark(qm, state.event);
      if (isFinite(x) && x > 0) setFromMark(x); else setFromPts(900);
    } else if (qp != null && isFinite(+qp)) setFromPts(Math.max(0, Math.round(+qp)));
    else if (saved.mark != null && isFinite(saved.mark)) setFromMark(saved.mark);
    else setFromPts(900);
    loadMyPRs();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => bind.sexSeg.place());
  }

  init();
})();
