/* ==========================================================================
   All marks — canvas scatter (date × WA points) with zoom/pan, legend,
   PR tracking and a stats panel.
   ========================================================================== */
(function () {
  'use strict';
  const T = window.Track;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const HOUR = 36e5, DAY = 864e5, YEAR = 365.2425 * DAY;
  const SURFACE = '#0c0c0c';
  const MONO = "'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
  const SANS = "Geist, Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  const FONT = MONO;
  const BONE = '#ebe9e2', ACCENT = '#d2ff3c';
  const ink = a => `rgba(235,233,226,${a})`;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mq = window.matchMedia('(max-width: 720px)');
  const isMobile = () => mq.matches;

  const SOURCES = [
    { key: 'hs', file: 'high_school_marks.json', label: 'High School' },
    { key: 'college', file: 'college_marks.json', label: 'College' },
    { key: 'unattached', file: 'unnattached_marks.json', label: 'Unattached' },
  ];
  const SOURCE_LABEL = Object.fromEntries(SOURCES.map(s => [s.key, s.label]));
  const TWO_DAY = new Set(['decathlon', 'heptathlon', 'indoor_hep']);
  const OPTS = [
    { key: 'prLabels', label: 'Label PRs', sub: 'Name each event’s best mark on the chart', def: true },
    { key: 'markLabels', label: 'Label marks up close', sub: 'Mark beside every dot when one event is on screen, or once zoomed in', def: true },
    { key: 'prLines', label: 'PR progressions', sub: 'Step line tracing each event’s PR', def: false },
    { key: 'prsOnly', label: 'PRs only', sub: 'Only marks that were a PR when set', def: false },
    { key: 'noRelays', label: 'Hide relays', sub: 'Remove relays from the chart, legend & stats', def: false },
    { key: 'eras', label: 'Era bands', sub: 'Shade high school & college years', def: true },
    { key: 'shapes', label: 'Marker shapes', sub: 'A distinct shape per event in a family', def: true },
  ];

  const LS = 'nr-track-marks-v1';
  const saved = T.store.get(LS, {});
  const state = {
    all: [], marks: [], eraSet: [], vis: [], visSet: new Set(), visEvents: 0, chain: new Set(), best: new Map(), counts: new Map(), meets: new Map(),
    eventsPresent: [], eras: [], tables: null,
    hidden: new Set(saved.hidden || []),
    era: saved.era || 'all',
    opts: Object.assign(Object.fromEntries(OPTS.map(o => [o.key, o.def])), saved.opts || {}),
    legendOpen: saved.legendOpen != null ? saved.legendOpen : !isMobile(),
    statsOpen: false,
    statsTab: saved.statsTab || 'overview',
    scope: 'all', topN: saved.topN || 3, evSort: saved.evSort || 'topn', topMode: saved.topMode || 'all', topYear: null, topCount: saved.topCount || 25, openEvent: null,
    view: null, full: null, cursor: null,
    hover: null, pinned: null, hlEvent: null, box: null,
    bandHits: [],
  };
  const persist = () => T.store.set(LS, {
    hidden: [...state.hidden], era: state.era, opts: state.opts, legendOpen: state.legendOpen,
    statsTab: state.statsTab, topN: state.topN, evSort: state.evSort, topCount: state.topCount, topMode: state.topMode,
  });

  /* ---------- DOM ---------- */
  const cv = $('#chart'), ctx = cv.getContext('2d');
  const nv = $('#nav'), nctx = nv.getContext('2d');
  const plotEl = $('#plot'), tip = $('#tooltip'), legendEl = $('#legend'), legendPane = $('#legendPane');
  const stage = $('#stage'), statsEl = $('#stats'), statsBody = $('#statsBody');
  let dpr = Math.max(1, window.devicePixelRatio || 1);
  let eraSegs = [];

  /* ---------- Formatting ---------- */
  const dfLong = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const dfMed = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const dfMonth = new Intl.DateTimeFormat('en-US', { month: 'short' });
  const dfDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  const dfMonYr = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
  const esc = T.esc;
  const iso = t => T.isoDate(t);
  const up = s => String(s).toUpperCase();
  function ago(ms) {
    const d = ms / DAY;
    if (d < 1.5) return 'today';
    if (d < 45) return Math.round(d) + ' days';
    const mo = d / 30.44;
    if (mo < 18) return Math.round(mo) + ' months';
    return (d / 365.25).toFixed(1).replace(/\.0$/, '') + ' years';
  }
  function markText(m, withUnit) {
    const k = m.meta.kind;
    if (k === 'score') return T.fmtInt(m.value);
    if (k === 'dist') return m.value.toFixed(2) + (withUnit ? 'm' : '');
    return m.markStr;
  }
  function fmtMarkValue(x, ev) { // averaged marks
    const k = T.eventMeta(ev).kind;
    if (k === 'dist') return x.toFixed(2) + 'm';
    if (k === 'score') return T.fmtInt(x);
    return T.formatTime(x, 0.01);
  }
  function markDiff(a, b, ev) { // a better than b, as a signed improvement string
    const k = T.eventMeta(ev).kind;
    const d = a - b;
    if (k === 'dist') return (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(2) + 'm';
    if (k === 'score') return (d >= 0 ? '+' : '−') + T.fmtInt(Math.abs(d));
    return (d <= 0 ? '−' : '+') + T.formatTime(Math.abs(d), 0.01) + 's';
  }
  // Ranking: points first; equal points fall back to the mark itself (same event only),
  // so a 1-point-better decathlon that scores the same WA points is still a PR.
  const mkey = m => Math.round(m.value * 1000);
  const markBeats = (a, b) => (a.meta.kind === 'time' ? mkey(a) < mkey(b) : mkey(a) > mkey(b));
  const better = (a, b) => a.pts > b.pts || (a.pts === b.pts && a.event === b.event && markBeats(a, b));
  const sameMark = (a, b) => a.pts === b.pts && mkey(a) === mkey(b);
  function cmpBest(a, b) {
    if (b.pts !== a.pts) return b.pts - a.pts;
    if (a.event === b.event && mkey(a) !== mkey(b)) return markBeats(a, b) ? -1 : 1;
    return a.t - b.t;
  }
  const calcLink = m => `points.html?s=m&e=${encodeURIComponent(m.event)}&m=${encodeURIComponent(m.meta.kind === 'score' ? String(m.value) : m.markStr)}`;

  /* ==========================================================================
     Data
     ========================================================================== */
  async function loadAll() {
    const fetchJSON = f => fetch(f).then(r => { if (!r.ok) throw new Error(f + ' (' + r.status + ')'); return r.json(); });
    const [tables, ...lists] = await Promise.all([T.loadTables('conversion.csv'), ...SOURCES.map(s => fetchJSON(s.file))]);
    state.tables = tables;
    build(lists);
  }

  function build(lists) {
    const tbl = state.tables.m;
    const rows = [];
    lists.forEach((list, si) => (list || []).forEach((r, i) => rows.push(Object.assign({}, r, { si, ord: i, source: SOURCES[si].key }))));
    const byDate = new Map();
    for (const r of rows) {
      const k = String(r.date || '').trim();
      if (!byDate.has(k)) byDate.set(k, []);
      byDate.get(k).push(r);
    }
    const marks = [];
    for (const [ds, group] of byDate) {
      const p = ds.split('-').map(Number);
      const day0 = new Date(p[0], (p[1] || 1) - 1, p[2] || 1).getTime();
      if (!isFinite(day0)) { console.warn('Bad date', group); continue; }
      group.sort((a, b) => a.si - b.si || a.ord - b.ord);
      group.forEach((r, i) => {
        const value = T.parseMark(r.mark, r.event);
        const pts = T.points(tbl[r.event], value);
        if (pts == null || !isFinite(value)) { console.warn('Skipping unscorable mark', r); return; }
        marks.push({
          event: r.event, meta: T.eventMeta(r.event), color: T.eventColor(r.event),
          markStr: String(r.mark).trim(), value, pts,
          dateStr: ds, day0, year: p[0],
          // spread a meet's marks across the day so deep zoom separates them
          t: day0 + 7 * HOUR + (i + 0.5) * (10 * HOUR / group.length),
          location: (r.location || '').trim(), source: r.source,
        });
      });
    }
    marks.sort((a, b) => a.t - b.t);
    marks.forEach((m, i) => { m.id = i; m.meetKey = m.dateStr + '|' + m.location; });
    // Two-day multis: the day before a decathlon / heptathlon at the same venue is the same meet
    const byDay = groupBy(marks, m => m.day0);
    for (const mm of marks) {
      if (!TWO_DAY.has(mm.event)) continue;
      const d = new Date(mm.day0); d.setDate(d.getDate() - 1);
      for (const o of byDay.get(d.getTime()) || []) if (!o.location || !mm.location || o.location === mm.location) o.meetKey = mm.meetKey;
    }

    // Global facts per event (on every mark, relays included)
    const byEv = groupBy(marks, m => m.event);
    for (const arr of byEv.values()) {
      let best = null;
      for (const m of arr) {
        m.wasPR = !best || better(m, best);
        if (m.wasPR) { m.prevPR = best; best = m; }
      }
      const sorted = [...arr].sort(cmpBest);
      let rank = 0, last = null;
      sorted.forEach((m, i) => { if (!last || !sameMark(m, last)) { rank = i + 1; last = m; } m.rank = rank; });
      const pr = sorted[0];
      const sbByYear = new Map();
      for (const m of sorted) if (!sbByYear.has(m.year)) sbByYear.set(m.year, m);
      for (const m of arr) {
        m.isPR = m === pr; m.eqPR = !m.isPR && sameMark(m, pr); m.pr = pr; m.nEvent = arr.length;
        m.isSB = sbByYear.get(m.year) === m;
      }
    }
    state.all = marks;
    applyBase();
  }

  // The working set every view reads from: all marks, minus relays when hidden
  function applyBase() {
    const marks = state.opts.noRelays ? state.all.filter(m => m.meta.fam !== 'relay') : state.all;
    state.marks = marks;
    state.meets = groupBy(marks, m => m.meetKey);
    state.eventsPresent = [...new Set(marks.map(m => m.event))].sort((a, b) => T.eventMeta(a).order - T.eventMeta(b).order);

    // Era bands
    const ext = key => { const a = marks.filter(m => m.source === key); return a.length ? [a[0].day0, a[a.length - 1].day0] : null; };
    const hs = ext('hs'), col = ext('college');
    const pad = 21 * DAY;
    state.eras = [];
    if (hs) state.eras.push({ key: 'hs', label: 'High School', x0: hs[0] - pad, x1: hs[1] + pad });
    if (col) state.eras.push({ key: 'college', label: 'College', x0: col[0] - pad, x1: col[1] + pad });
    const lastDay = marks.length ? marks[marks.length - 1].day0 : 0;
    if (col && lastDay > col[1] + 60 * DAY) state.eras.push({ key: 'post', label: 'Post-collegiate', x0: col[1] + 45 * DAY, x1: lastDay + pad });

    state.full = fitDomain(marks);
  }

  function groupBy(arr, fn) {
    const m = new Map();
    for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
    return m;
  }

  function refilter() {
    const eraSet = state.era === 'all' ? state.marks : state.marks.filter(m => m.source === state.era);
    const chain = new Set(), best = new Map(), counts = new Map();
    for (const m of eraSet) {
      counts.set(m.event, (counts.get(m.event) || 0) + 1);
      const b = best.get(m.event);
      if (!b || better(m, b)) { chain.add(m); best.set(m.event, m); }
    }
    state.eraSet = eraSet; state.chain = chain; state.best = best; state.counts = counts;
    state.vis = eraSet.filter(m => !state.hidden.has(m.event) && (!state.opts.prsOnly || chain.has(m)));
    const visSet = state.visSet = new Set(state.vis);
    state.visEvents = new Set(state.vis.map(m => m.event)).size;
    if (state.pinned && !visSet.has(state.pinned)) unpin();
    if (state.hover && !visSet.has(state.hover)) state.hover = null;
    updateSubtitle();
  }

  function fitDomain(list) {
    if (!list || !list.length) return state.full || { x0: Date.now() - YEAR, x1: Date.now(), y0: 0, y1: 1000 };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const m of list) { x0 = Math.min(x0, m.t); x1 = Math.max(x1, m.t); y0 = Math.min(y0, m.pts); y1 = Math.max(y1, m.pts); }
    const xs = Math.max(x1 - x0, 24 * DAY), xc = (x0 + x1) / 2;
    const ys = Math.max(y1 - y0, 60), yc = (y0 + y1) / 2;
    return {
      x0: xc - xs / 2 - xs * 0.045, x1: xc + xs / 2 + xs * 0.045,
      y0: Math.max(yc - ys / 2 - ys * 0.07, Math.min(y0 - 8, -8)), y1: yc + ys / 2 + ys * 0.11,
    };
  }

  /* ==========================================================================
     Geometry & view
     ========================================================================== */
  function geom() {
    const W = cv.clientWidth, H = cv.clientHeight, m = isMobile();
    const top = state.opts.eras && state.eras.length ? (m ? 30 : 36) : (m ? 14 : 18);
    return { W, H, m, l: m ? 40 : 54, r: W - (m ? 10 : 16), t: top, b: H - (m ? 24 : 28) };
  }
  const sx = (G, x) => G.l + (x - state.view.x0) / (state.view.x1 - state.view.x0) * (G.r - G.l);
  const sy = (G, y) => G.b - (y - state.view.y0) / (state.view.y1 - state.view.y0) * (G.b - G.t);
  const ix = (G, px) => state.view.x0 + (px - G.l) / (G.r - G.l) * (state.view.x1 - state.view.x0);
  const iy = (G, py) => state.view.y0 + (G.b - py) / (G.b - G.t) * (state.view.y1 - state.view.y0);

  const LIM = { minX: 5 * HOUR, maxX: 90 * YEAR, minY: 0.25, maxY: 5000 };
  function setView(v) {
    let { x0, x1, y0, y1 } = v;
    const xs = clamp(x1 - x0, LIM.minX, LIM.maxX), xc = (x0 + x1) / 2;
    const ys = clamp(y1 - y0, LIM.minY, LIM.maxY), yc = (y0 + y1) / 2;
    state.view = { x0: xc - xs / 2, x1: xc + xs / 2, y0: yc - ys / 2, y1: yc + ys / 2 };
  }
  function zoomAround(px, py, kx, ky) {
    const G = geom(), v = state.view;
    const dx = ix(G, px), dy = iy(G, py);
    setView({
      x0: dx - (dx - v.x0) * kx, x1: dx + (v.x1 - dx) * kx,
      y0: dy - (dy - v.y0) * ky, y1: dy + (v.y1 - dy) * ky,
    });
    // keep the anchor exactly under the cursor even after clamping
    const G2 = geom(), ddx = ix(G2, px) - dx, ddy = iy(G2, py) - dy;
    state.view.x0 -= ddx; state.view.x1 -= ddx; state.view.y0 -= ddy; state.view.y1 -= ddy;
    requestDraw(); onViewChanged();
  }

  // Animated transitions: centre moves linearly, span moves geometrically (feels like a camera)
  let anim = null;
  function animateTo(target, dur) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !state.view) { setView(target); requestDraw(); onViewChanged(); return; }
    anim = { from: Object.assign({}, state.view), to: target, t0: performance.now(), dur: dur || 560 };
    requestDraw();
  }
  function stepAnim(now) {
    if (!anim) return false;
    const p = clamp((now - anim.t0) / anim.dur, 0, 1);
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const f = anim.from, t = anim.to;
    const lerp = (a, b) => a + (b - a) * e;
    const geo = (a, b) => a * Math.pow(b / a, e);
    const xc = lerp((f.x0 + f.x1) / 2, (t.x0 + t.x1) / 2), xs = geo(f.x1 - f.x0, t.x1 - t.x0);
    const yc = lerp((f.y0 + f.y1) / 2, (t.y0 + t.y1) / 2), ys = geo(f.y1 - f.y0, t.y1 - t.y0);
    setView({ x0: xc - xs / 2, x1: xc + xs / 2, y0: yc - ys / 2, y1: yc + ys / 2 });
    if (p >= 1) { anim = null; onViewChanged(); return false; }
    return true;
  }
  // room above a top mark so its label and reticle clear the frame
  const headroom = p => p + Math.max(24, p * 0.07);
  function fitTarget() {
    const list = state.vis.length ? state.vis : state.marks;
    const d = fitDomain(list);
    // a single event: zero the base, top just over that event's best
    if (list.length && new Set(list.map(m => m.event)).size === 1) {
      d.y0 = 0; d.y1 = headroom(Math.max(...list.map(m => m.pts)));
    }
    return d;
  }
  const fitVisible = () => animateTo(fitTarget());

  /* ==========================================================================
     Rendering — flat, hairline, mono
     ========================================================================== */
  let raf = 0;
  function requestDraw() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    const more = stepAnim(now);
    draw();
    drawNav();
    positionTip();
    updateStatus();
    if (more) requestDraw();
  }

  function resize() {
    dpr = Math.max(1, window.devicePixelRatio || 1);
    let changed = false;
    for (const c of [cv, nv]) {
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; changed = true; }
    }
    // resizing clears the canvas: repaint now so panel transitions never flash blank
    if (changed && state.view) { draw(); drawNav(); positionTip(); }
    requestDraw();
  }

  function draw() {
    if (!state.view) return;
    const G = geom();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, G.W, G.H);
    if (G.r - G.l < 20 || G.b - G.t < 20) return;

    drawBands(G);
    drawYGrid(G);
    drawXGrid(G);

    ctx.save();
    ctx.beginPath(); ctx.rect(G.l + 1, G.t - 2, G.r - G.l - 1, G.b - G.t + 2); ctx.clip();
    drawPRLines(G);
    drawMarks(G);
    drawLabels(G);
    drawFocus(G);
    ctx.restore();

    drawAxisBadges(G);
    if (state.box) {
      const b = state.box;
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
      ctx.fillStyle = 'rgba(210,255,60,0.045)'; ctx.fillRect(x, y, w, h);
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(210,255,60,0.75)'; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h)); ctx.setLineDash([]);
      if (w > 60 && h > 24) {
        const a = ix(G, x), c = ix(G, x + w), lo = iy(G, y + h), hi = iy(G, y);
        ctx.font = `500 10px ${MONO}`; ctx.fillStyle = ACCENT; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(`${iso(a)} → ${iso(c)}`, x + 5, y + 5);
        ctx.fillText(`${lo.toFixed(0)} → ${hi.toFixed(0)} PTS`, x + 5, y + 18);
      }
    }
  }

  function drawBands(G) {
    state.bandHits = [];
    if (!state.opts.eras) return;
    const py = Math.round(G.t - (G.m ? 15 : 18)) + 0.5;
    state.eras.forEach((e, i) => {
      const a = sx(G, e.x0), b = sx(G, e.x1);
      if (b < G.l || a > G.r) return;
      const x0 = Math.max(a, G.l + 1), x1 = Math.min(b, G.r);
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.010)' : 'rgba(255,255,255,0.020)';
      ctx.fillRect(x0, G.t, x1 - x0, G.b - G.t);
      // dimension line  |—— HIGH SCHOOL ——|
      ctx.lineWidth = 1; ctx.strokeStyle = ink(0.3);
      ctx.beginPath();
      if (a >= G.l) { const x = Math.round(a) + 0.5; ctx.moveTo(x, py - 4); ctx.lineTo(x, py + 4); }
      if (b <= G.r) { const x = Math.round(b) - 0.5; ctx.moveTo(x, py - 4); ctx.lineTo(x, py + 4); }
      ctx.stroke();
      ctx.font = `500 ${G.m ? 9 : 9.5}px ${MONO}`;
      const label = up(e.label);
      const tw = measureSpaced(label, 1.4);
      let g0 = x1, g1 = x1;
      if (x1 - x0 > tw + 28) {
        const cx = clamp((x0 + x1) / 2, x0 + tw / 2 + 12, x1 - tw / 2 - 12);
        g0 = cx - tw / 2 - 8; g1 = cx + tw / 2 + 8;
        ctx.fillStyle = ink(0.5);
        fillSpaced(label, cx - tw / 2, py + 0.5, 1.4);
        state.bandHits.push({ era: e, x0: g0, x1: g1, y0: py - 10, y1: py + 10 });
      }
      ctx.strokeStyle = ink(0.14);
      ctx.beginPath();
      ctx.moveTo(x0 + 2, py); ctx.lineTo(Math.max(x0 + 2, g0), py);
      if (g1 < x1 - 2) { ctx.moveTo(g1, py); ctx.lineTo(x1 - 2, py); }
      ctx.stroke();
    });
  }
  function measureSpaced(s, sp) { return ctx.measureText(s).width + sp * (s.length - 1); }
  function fillSpaced(s, x, y, sp, c) {
    c = c || ctx;
    c.textAlign = 'left'; c.textBaseline = 'middle';
    if ('letterSpacing' in c) { c.letterSpacing = sp + 'px'; c.fillText(s, x, y); c.letterSpacing = '0px'; return; }
    for (const ch of s) { c.fillText(ch, x, y); x += c.measureText(ch).width + sp; }
  }

  function drawYGrid(G) {
    const v = state.view, ppp = (G.b - G.t) / (v.y1 - v.y0);
    const s50 = 50 * ppp;
    const steps = [0.5, 1, 2, 5, 10, 25, 50, 100, 200, 250, 500, 1000];
    const need = G.m ? 22 : 26;
    const step = steps.find(s => s * ppp >= need) || 1000;
    ctx.lineWidth = 1;
    // minor lines at the label step when zoomed in past 50s
    if (step < 50) {
      ctx.strokeStyle = 'rgba(255,255,255,0.028)';
      ctx.setLineDash([1, 3]);
      ctx.beginPath();
      for (let y = Math.ceil(v.y0 / step) * step; y <= v.y1; y += step) {
        if (Math.abs(y % 50) < 1e-9) continue;
        const py = Math.round(sy(G, y)) + 0.5; ctx.moveTo(G.l, py); ctx.lineTo(G.r, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // the 50-point guides: 100s solid, 50s dashed (fade out when too dense)
    if (s50 >= 2.5) {
      const fade = clamp((s50 - 2.5) / 10, 0, 1);
      for (let y = Math.ceil(v.y0 / 50) * 50; y <= v.y1; y += 50) {
        const major = y % 100 === 0;
        ctx.strokeStyle = `rgba(255,255,255,${(major ? 0.07 : 0.06) * fade})`;
        ctx.setLineDash(major ? [] : [2, 4]);
        const py = Math.round(sy(G, y)) + 0.5;
        ctx.beginPath(); ctx.moveTo(G.l, py); ctx.lineTo(G.r, py); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // labels + tick marks on the spine
    ctx.font = `400 ${G.m ? 10 : 10.5}px ${MONO}`;
    ctx.fillStyle = ink(0.42);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const dec = step < 1 ? 1 : 0;
    ctx.beginPath();
    for (let y = Math.ceil(v.y0 / step) * step; y <= v.y1 + 1e-9; y += step) {
      const py = sy(G, y);
      if (py < G.t - 1 || py > G.b + 1 || y < -1e-9) continue;
      ctx.fillText(y.toFixed(dec), G.l - 10, py);
      const ry = Math.round(py) + 0.5;
      ctx.moveTo(G.l - 5, ry); ctx.lineTo(G.l, ry);
    }
    ctx.strokeStyle = ink(0.3); ctx.stroke();
    ctx.strokeStyle = ink(0.16);
    ctx.beginPath(); ctx.moveTo(Math.round(G.l) + 0.5, G.t); ctx.lineTo(Math.round(G.l) + 0.5, G.b); ctx.stroke();
    // axis title
    ctx.font = `500 9px ${MONO}`;
    ctx.fillStyle = ink(0.32);
    const tw = measureSpaced('PTS', 1.4);
    fillSpaced('PTS', G.l - 10 - tw, state.opts.eras && state.eras.length ? G.t - (G.m ? 15 : 18) : G.t - 8, 1.4);
  }

  function xTicks(G) {
    const v = state.view, span = v.x1 - v.x0, ppm = (G.r - G.l) / span;
    const minPx = G.m ? 58 : 78;
    const cands = [
      ['d', 1], ['d', 2], ['d', 7], ['d', 14], ['M', 1], ['M', 2], ['M', 3], ['M', 6],
      ['y', 1], ['y', 2], ['y', 5], ['y', 10], ['y', 25],
    ];
    const approx = ([u, n]) => n * (u === 'd' ? DAY : u === 'M' ? 30.44 * DAY : YEAR);
    const [unit, n] = cands.find(c => approx(c) * ppm >= minPx) || ['y', 50];
    const ticks = [];
    const d0 = new Date(v.x0);
    const MON = d => up(dfMonth.format(d));
    if (unit === 'y') {
      for (let y = Math.floor(d0.getFullYear() / n) * n; ; y += n) {
        const t = new Date(y, 0, 1).getTime(); if (t > v.x1) break; ticks.push({ t, label: String(y), strong: true });
      }
    } else if (unit === 'M') {
      let y = d0.getFullYear(), mo = Math.floor(d0.getMonth() / n) * n;
      for (;;) {
        const t = new Date(y, mo, 1).getTime(); if (t > v.x1) break;
        const date = new Date(t);
        ticks.push({ t, label: date.getMonth() === 0 ? String(date.getFullYear()) : MON(date), strong: date.getMonth() === 0, date });
        mo += n; if (mo > 11) { y += Math.floor(mo / 12); mo %= 12; }
      }
    } else {
      const days = n === 7 ? [1, 8, 15, 22] : n === 14 ? [1, 15] : null;
      let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate());
      for (let guard = 0; guard < 3000; guard++) {
        const t = d.getTime(); if (t > v.x1) break;
        const dom = d.getDate();
        const ok = days ? days.includes(dom) : n === 1 || (dom - 1) % n === 0;
        if (ok) ticks.push({ t, label: dom === 1 && d.getMonth() === 0 ? String(d.getFullYear()) : `${MON(d)} ${T.pad(dom)}`, strong: dom === 1, date: new Date(t), day: true });
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      }
    }
    // give the first visible label year context when no year marker is visible
    if (unit !== 'y') {
      const vis = ticks.filter(k => k.t >= v.x0);
      if (vis.length && !vis.some(k => /^\d{4}$/.test(k.label))) {
        const k = vis[0];
        k.label = (unit === 'M' ? MON(k.date) : `${MON(k.date)} ${T.pad(k.date.getDate())}`) + " '" + String(k.date.getFullYear()).slice(2);
      }
    }
    return { ticks, unit, n };
  }

  function drawXGrid(G) {
    const { ticks, unit } = xTicks(G);
    const span = state.view.x1 - state.view.x0;
    ctx.lineWidth = 1;
    for (const k of ticks) {
      const px = Math.round(sx(G, k.t)) + 0.5;
      if (px <= G.l + 1 || px > G.r) continue;
      ctx.strokeStyle = k.strong && unit !== 'y' ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.035)';
      ctx.beginPath(); ctx.moveTo(px, G.t); ctx.lineTo(px, G.b); ctx.stroke();
    }
    // within-day zoom: shade alternate days so a meet's marks read as one day
    if (unit === 'd' && span < 4 * DAY) {
      for (const k of ticks) {
        if (!(new Date(k.t).getDate() % 2)) continue;
        const a = Math.max(sx(G, k.t), G.l), b = Math.min(sx(G, k.t + DAY), G.r);
        if (b > a) { ctx.fillStyle = 'rgba(255,255,255,0.014)'; ctx.fillRect(a, G.t, b - a, G.b - G.t); }
      }
    }
    // baseline + ticks
    const by = Math.round(G.b) + 0.5;
    ctx.strokeStyle = ink(0.16);
    ctx.beginPath(); ctx.moveTo(G.l, by); ctx.lineTo(G.r, by); ctx.stroke();
    ctx.strokeStyle = ink(0.3);
    ctx.beginPath();
    for (const k of ticks) {
      const px = Math.round(sx(G, k.t)) + 0.5;
      if (px < G.l || px > G.r) continue;
      ctx.moveTo(px, by); ctx.lineTo(px, by + 5);
    }
    ctx.stroke();
    // labels
    ctx.textBaseline = 'top';
    let lastRight = -Infinity;
    for (const k of ticks) {
      let px = sx(G, k.t);
      if (k.day && span < 4 * DAY) {
        // centre the label on the visible part of the day
        const a0 = Math.max(k.t, state.view.x0), b0 = Math.min(k.t + DAY, state.view.x1);
        if (b0 <= a0) continue;
        px = sx(G, (a0 + b0) / 2);
        if (span < 1.6 * DAY) k.label = iso(k.t) + ' ' + up(dfLong.format(new Date(k.t)).slice(0, 3));
      }
      if (px < G.l - 2 || px > G.r + 2) continue;
      ctx.font = `${k.strong ? 500 : 400} ${G.m ? 10 : 10.5}px ${MONO}`;
      ctx.fillStyle = k.strong ? ink(0.72) : ink(0.42);
      const w = ctx.measureText(k.label).width;
      const x = clamp(px, G.l + w / 2, G.r - w / 2);
      if (x - w / 2 < lastRight + 8) continue;
      ctx.textAlign = 'center';
      ctx.fillText(k.label, x, G.b + 9);
      lastRight = x + w / 2;
    }
  }

  function markRadius(G) {
    const base = 3.2 + 1.0 * clamp((G.r - G.l - 300) / 700, 0, 1);
    const z = state.full ? (state.full.x1 - state.full.x0) / (state.view.x1 - state.view.x0) : 1;
    return base * clamp(Math.pow(z, 0.11), 1, 1.9);
  }

  function drawPRLines(G) {
    const hl = state.hlEvent;
    if (!state.opts.prLines && !hl) return;
    const lastByEvent = new Map();
    for (const m of state.eraSet) lastByEvent.set(m.event, m);
    const chains = new Map();
    for (const m of state.eraSet) {
      if (!state.chain.has(m) || state.hidden.has(m.event)) continue;
      if (!state.opts.prLines && m.event !== hl) continue;
      if (!chains.has(m.event)) chains.set(m.event, []);
      chains.get(m.event).push(m);
    }
    ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    for (const [ev, arr] of chains) {
      const dim = hl && ev !== hl;
      ctx.strokeStyle = T.hexToRgba(T.eventColor(ev), dim ? 0.1 : hl === ev ? 0.9 : 0.5);
      ctx.lineWidth = hl === ev ? 1.5 : 1.2;
      ctx.beginPath();
      let py = sy(G, arr[0].pts);
      ctx.moveTo(sx(G, arr[0].t), py);
      for (let i = 1; i < arr.length; i++) {
        const x = sx(G, arr[i].t), y = sy(G, arr[i].pts);
        ctx.lineTo(x, py); ctx.lineTo(x, y); py = y;
      }
      const last = lastByEvent.get(ev);
      if (last && last.t > arr[arr.length - 1].t) ctx.lineTo(sx(G, last.t), py);
      ctx.stroke();
    }
  }

  function drawMarks(G) {
    const r = markRadius(G), hl = state.hlEvent;
    const shapes = state.opts.shapes;
    const pad = r * 2;
    const drawOne = (m, alpha) => {
      const x = sx(G, m.t), y = sy(G, m.pts);
      if (x < G.l - pad || x > G.r + pad || y < G.t - pad || y > G.b + pad) return;
      const shape = shapes ? m.meta.shape : 'circle';
      ctx.globalAlpha = alpha;
      T.traceShape(ctx, shape, x, y, r + 1.5);
      ctx.fillStyle = SURFACE; ctx.fill();
      T.traceShape(ctx, shape, x, y, r);
      ctx.fillStyle = m.color; ctx.fill();
      if (state.best.get(m.event) === m && !state.hidden.has(m.event)) {
        T.traceShape(ctx, shape, x, y, r + 3.2);
        ctx.lineWidth = 1.1; ctx.strokeStyle = ink(0.85); ctx.stroke();
      }
    };
    // screen positions (used by label placement to avoid covering marks)
    const scr = state.scr = [];
    for (const m of state.vis) {
      const x = sx(G, m.t), y = sy(G, m.pts);
      if (x >= G.l - pad && x <= G.r + pad && y >= G.t - pad && y <= G.b + pad) scr.push({ x, y, m });
    }
    for (const m of state.vis) if (!hl || m.event !== hl) drawOne(m, hl ? 0.14 : 1);
    if (hl) for (const m of state.vis) if (m.event === hl) drawOne(m, 1);
    ctx.globalAlpha = 1;
  }

  // Labels: each event's PR (option), then every other mark:
  //   · only one event on screen (soloed, or zoomed onto one event) → always shown
  //   · several events → fade in once zoomed past LABEL_PPD px/day
  // Labels never cover another dot or label; ones that don't fit are skipped.
  const LABEL_PPD = [3.5, 7];
  function drawLabels(G) {
    const r = markRadius(G), placed = [], scr = state.scr || [], hl = state.hlEvent;
    const ppd = (G.r - G.l) / ((state.view.x1 - state.view.x0) / DAY);
    const oneEvent = scr.length > 0 && scr.every(p => p.m.event === scr[0].m.event);
    const fade = !state.opts.markLabels ? 0 : oneEvent ? 1
      : clamp((ppd - LABEL_PPD[0]) / (LABEL_PPD[1] - LABEL_PPD[0]), 0, 1);
    const rr = r + 1.5;
    const put = (m, x, y, text, font, color, alpha) => {
      ctx.font = font;
      const w = ctx.measureText(text).width, h = 13, gap = r + 6, dg = r + 2.5;
      const cands = [
        [x + gap, y - h / 2], [x - gap - w, y - h / 2],
        [x - w / 2, y - gap - h], [x - w / 2, y + gap],
        [x + dg, y - dg - h], [x + dg, y + dg], [x - dg - w, y - dg - h], [x - dg - w, y + dg],
      ];
      for (const [lx, ly] of cands) {
        if (lx < G.l + 3 || lx + w > G.r - 2 || ly < G.t || ly + h > G.b - 2) continue;
        const box = { x0: lx - 3, y0: ly - 1, x1: lx + w + 3, y1: ly + h + 1 };
        if (placed.some(p => !(box.x1 < p.x0 || box.x0 > p.x1 || box.y1 < p.y0 || box.y0 > p.y1))) continue;
        if (scr.some(p => p.m !== m && p.x > box.x0 - rr && p.x < box.x1 + rr && p.y > box.y0 - rr && p.y < box.y1 + rr &&
          (!hl || p.m.event === hl))) continue;
        placed.push(box);
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,12,12,0.94)'; ctx.lineJoin = 'round';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.strokeText(text, lx, ly + h / 2);
        ctx.fillStyle = color; ctx.fillText(text, lx, ly + h / 2);
        ctx.globalAlpha = 1;
        return true;
      }
      return false;
    };
    const inPlot = (x, y) => x >= G.l && x <= G.r && y >= G.t && y <= G.b;
    const done = new Set();
    if (state.opts.prLabels) {
      const prFont = `500 ${G.m ? 10 : 10.5}px ${MONO}`;
      const list = [...state.best.values()].filter(m => !state.hidden.has(m.event) && state.visSet.has(m) && (!hl || m.event === hl))
        .sort((a, b) => b.pts - a.pts);
      for (const m of list) {
        const x = sx(G, m.t), y = sy(G, m.pts);
        if (!inPlot(x, y)) continue;
        done.add(m);
        put(m, x, y, `${m.meta.short} ${markText(m, true)}`, prFont, ink(0.88), 1);
      }
    }
    if (fade <= 0.01) return;
    const font = `400 ${G.m ? 9.5 : 10}px ${MONO}`;
    const rest = scr.filter(p => !done.has(p.m) && (!hl || p.m.event === hl) && inPlot(p.x, p.y))
      .sort((a, b) => (b.m.wasPR - a.m.wasPR) || b.m.pts - a.m.pts);
    for (const p of rest) put(p.m, p.x, p.y, markText(p.m, true), font, p.m.wasPR ? ink(0.78) : ink(0.58), fade);
  }

  // HUD reticle: dashed leaders to both axes + corner brackets around the mark
  function drawFocus(G) {
    const m = state.pinned || state.hover;
    if (!m) return;
    const r = markRadius(G), x = sx(G, m.t), y = sy(G, m.pts);
    const R = r * 1.5 + 6, L = 4;
    const col = state.pinned ? ACCENT : BONE;
    ctx.save();
    ctx.setLineDash([2, 3]); ctx.lineWidth = 1; ctx.strokeStyle = state.pinned ? 'rgba(210,255,60,0.4)' : ink(0.28);
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, y + R + 2); ctx.lineTo(Math.round(x) + 0.5, G.b);
    ctx.moveTo(x - R - 2, Math.round(y) + 0.5); ctx.lineTo(G.l, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    const shape = state.opts.shapes ? m.meta.shape : 'circle';
    T.traceShape(ctx, shape, x, y, r * 1.5 + 1.5); ctx.fillStyle = SURFACE; ctx.fill();
    T.traceShape(ctx, shape, x, y, r * 1.5); ctx.fillStyle = m.color; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.25; ctx.lineCap = 'square';
    ctx.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const cx = x + dx * R, cy = y + dy * R;
      ctx.moveTo(cx, cy - dy * L); ctx.lineTo(cx, cy); ctx.lineTo(cx - dx * L, cy);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawAxisBadges(G) {
    const m = state.pinned || state.hover;
    if (!m) return;
    const x = sx(G, m.t), y = sy(G, m.pts);
    ctx.font = `500 ${G.m ? 10 : 10.5}px ${MONO}`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const bg = state.pinned ? ACCENT : BONE;
    const tag = (text, cx, cy, minX, maxX) => {
      const w = Math.ceil(ctx.measureText(text).width) + 10, h = 17;
      const px = Math.round(clamp(cx - w / 2, minX, maxX - w));
      ctx.fillStyle = bg; ctx.fillRect(px, Math.round(cy - h / 2), w, h);
      ctx.fillStyle = '#0a0a0a'; ctx.fillText(text, px + w / 2, Math.round(cy) + 0.5);
    };
    if (x >= G.l && x <= G.r) tag(iso(m.day0), x, G.b + 14, 2, G.W - 2);
    if (y >= G.t && y <= G.b) tag(String(m.pts), (G.l - 6) / 2 + 1, y, 1, G.l - 2);
  }

  /* ---------- Navigator (overview strip) ---------- */
  let navDom = null;
  const navDomain = () => Object.assign({}, state.full);
  function drawNav() {
    if (!state.full || !state.view) return;
    const W = nv.clientWidth, H = nv.clientHeight;
    if (W < 20 || H < 10) return;
    nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    nctx.clearRect(0, 0, W, H);
    const d = navDom = navDomain();
    const padX = isMobile() ? 10 : 16;
    const nx = x => padX + (x - d.x0) / (d.x1 - d.x0) * (W - padX * 2);
    const ny = y => H - 6 - (y - d.y0) / (d.y1 - d.y0) * (H - 12);
    navDom.nx = nx; navDom.padX = padX; navDom.W = W;
    // year ticks
    nctx.font = `400 9px ${MONO}`; nctx.textBaseline = 'top'; nctx.textAlign = 'left';
    const y0 = new Date(d.x0).getFullYear(), y1 = new Date(d.x1).getFullYear();
    const every = (W / Math.max(1, y1 - y0)) < 34 ? 2 : 1;
    nctx.lineWidth = 1;
    for (let y = y0; y <= y1 + 1; y++) {
      const px = Math.round(nx(new Date(y, 0, 1).getTime())) + 0.5;
      if (px < padX || px > W - padX) continue;
      nctx.strokeStyle = 'rgba(255,255,255,0.05)';
      nctx.beginPath(); nctx.moveTo(px, 0); nctx.lineTo(px, H); nctx.stroke();
      if (y % every === 0) { nctx.fillStyle = ink(0.32); nctx.fillText("'" + String(y).slice(2), px + 3, 3); }
    }
    for (const m of state.vis) {
      nctx.fillStyle = T.hexToRgba(m.color, 0.8);
      nctx.fillRect(Math.round(nx(m.t)) - 1, Math.round(ny(m.pts)) - 1, 2, 2);
    }
    // window
    const v = state.view;
    const a = Math.round(clamp(nx(v.x0), 0, W)), b = Math.round(clamp(nx(v.x1), 0, W));
    nctx.fillStyle = 'rgba(8,8,8,0.66)';
    nctx.fillRect(0, 0, a, H); nctx.fillRect(b, 0, W - b, H);
    nctx.strokeStyle = ink(0.5);
    nctx.strokeRect(a + 0.5, 0.5, Math.max(1, b - a - 1), H - 1);
    nctx.fillStyle = BONE;
    for (const hx of [a, b]) nctx.fillRect(hx - 1.5, H / 2 - 6, 3, 12);
  }

  /* ---------- Status bar: cursor readout, typed view bounds, count ---------- */
  const vin = { x0: $('#vx0'), x1: $('#vx1'), y0: $('#vy0'), y1: $('#vy1') };
  const sbCursor = $('#sbCursor'), sbCount = $('#sbCount');
  let sbCursorHTML = '', sbCountHTML = '';
  function updateStatus() {
    const v = state.view; if (!v) return;
    const ys = v.y1 - v.y0;
    const fy = y => ys < 20 ? y.toFixed(1) : String(Math.round(y));
    const vals = { x0: iso(v.x0), x1: iso(v.x1), y0: fy(v.y0), y1: fy(v.y1) };
    for (const k in vals) {
      const el = vin[k];
      if (document.activeElement === el) continue;
      if (el.value !== vals[k]) el.value = vals[k];
      el.dataset.shown = vals[k];
      el.classList.remove('bad');
    }
    let n = 0;
    for (const m of state.vis) if (m.t >= v.x0 && m.t <= v.x1 && m.pts >= v.y0 && m.pts <= v.y1) n++;
    const ch = `<b>${n}</b>/${state.vis.length} in view`;
    if (ch !== sbCountHTML) sbCount.innerHTML = sbCountHTML = ch;
    const cur = cursorHTML();
    if (cur !== sbCursorHTML) sbCursor.innerHTML = sbCursorHTML = cur;
  }
  function cursorHTML() {
    const m = state.pinned || state.hover;
    if (m) return `<span class="acc">${state.pinned ? '■ PIN' : '▸'}</span> <b>${esc(m.meta.short)} ${esc(markText(m, true))}</b> · ${m.pts} pts · ${iso(m.day0)} · ${esc(m.location || '')}`;
    if (state.cursor) return `XY <b>${iso(state.cursor.x)}</b> · <b>${state.cursor.y.toFixed(1)}</b> pts`;
    return 'Scroll zoom · Shift/Alt+scroll one axis · Drag pan · Shift-drag box · ? keys';
  }
  function parseDateIn(s, end) {
    const m = String(s).trim().match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$/);
    if (!m) return null;
    const y = +m[1], mo = m[2] ? +m[2] - 1 : null, d = m[3] ? +m[3] : null;
    if (mo != null && (mo < 0 || mo > 11)) return null;
    if (d != null && (d < 1 || d > 31)) return null;
    if (d != null) return new Date(y, mo, d + (end ? 1 : 0)).getTime();
    if (mo != null) return new Date(y, mo + (end ? 1 : 0), 1).getTime();
    return new Date(y + (end ? 1 : 0), 0, 1).getTime();
  }
  function applyRange() {
    const v = state.view, out = {};
    let ok = true;
    for (const k of ['x0', 'x1', 'y0', 'y1']) {
      const el = vin[k], txt = el.value.trim();
      if (txt === el.dataset.shown) { out[k] = v[k]; continue; }
      const val = k[0] === 'x' ? parseDateIn(txt, k === 'x1') : (txt === '' ? NaN : Number(txt));
      if (val == null || !isFinite(val)) { el.classList.add('bad'); ok = false; } else { out[k] = val; el.classList.remove('bad'); }
    }
    if (!ok) return;
    if (out.x1 <= out.x0) { vin.x1.classList.add('bad'); return; }
    if (out.y1 <= out.y0) { vin.y1.classList.add('bad'); return; }
    markInteracted();
    animateTo(out, 420);
  }
  function bindRange() {
    for (const k in vin) {
      const el = vin[k];
      el.addEventListener('focus', () => el.select());
      el.addEventListener('change', applyRange);
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
        else if (e.key === 'Escape') { el.value = el.dataset.shown || ''; el.classList.remove('bad'); el.blur(); }
        else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && k[0] === 'y') {
          e.preventDefault();
          const n = Number(el.value);
          if (!isFinite(n)) return;
          el.value = String(+(n + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 50 : 10)).toFixed(1));
          applyRange();
        }
      });
    }
  }

  /* ==========================================================================
     Hit testing & tooltip
     ========================================================================== */
  function nearest(px, py, radius) {
    const G = geom();
    if (px < G.l - 8 || px > G.r + 8 || py < G.t - 8 || py > G.b + 8) return null;
    let best = null, bd = radius * radius;
    for (const m of state.vis) {
      if (state.hlEvent && m.event !== state.hlEvent) continue;
      const dx = sx(G, m.t) - px, dy = sy(G, m.pts) - py, d = dx * dx + dy * dy;
      if (d <= bd) { bd = d; best = m; }
    }
    return best;
  }

  const kvRow = (k, v, cls) => `<div class="kv"><span class="k">${k}</span><span class="dots"></span><span class="v${cls ? ' ' + cls : ''}">${v}</span></div>`;
  function tipHTML(m, pinned) {
    const e = m.meta;
    const badges = [];
    if (m.isPR) badges.push('<span class="badge pr">PR</span>');
    else if (m.eqPR) badges.push('<span class="badge pr">=PR</span>');
    else if (m.wasPR) badges.push('<span class="badge">Was PR</span>');
    if (m.isSB && !m.isPR) badges.push(`<span class="badge sb">SB'${String(m.year).slice(2)}</span>`);
    const unit = e.kind === 'dist' ? '<span class="u">m</span>' : '';
    const sub = e.kind === 'dist' ? T.feetInches(m.value) : e.kind === 'score' ? 'Multi-event score' : '';
    const rows = [
      kvRow('Date', `${iso(m.day0)} ${up(dfLong.format(new Date(m.day0)).slice(0, 3))}`),
      kvRow('Venue', esc(m.location || '—')),
      kvRow('Era', esc(SOURCE_LABEL[m.source])),
      kvRow('Rank', `#${m.rank} / ${m.nEvent}`),
    ];
    if (!m.isPR && !m.eqPR) {
      const dp = m.pr.pts - m.pts;
      rows.push(kvRow('Δ PR', `${dp ? '−' + dp : '±0'} pts · ${esc(markDiff(m.value, m.pr.value, m.event))}`, 'neg'));
    }
    if (m.wasPR && m.prevPR) rows.push(kvRow('Δ prev PR', esc(markDiff(m.value, m.prevPR.value, m.event)), 'pos'));
    if (m.wasPR && !m.prevPR) rows.push(kvRow('Note', 'First mark'));
    let html = `
      <div class="tt-bar">${T.eventIcon(m.event, 12)}<span class="tt-code">${esc(e.short)}</span><span class="tt-name">${esc(e.name)}</span><span class="tt-badges">${badges.join('')}</span>
        <button class="tt-close" data-act="unpin" aria-label="Close"><svg width="10" height="10"><use href="#i-close"/></svg></button></div>
      <div class="tt-main">
        <div><div class="tt-mark">${esc(markText(m))}${unit}</div>${sub ? `<div class="tt-imp">${esc(sub)}</div>` : ''}</div>
        <div class="tt-pts"><b>${m.pts}</b><span>WA PTS</span></div>
      </div>
      <div class="tt-kv">${rows.join('')}</div>`;
    if (pinned) {
      const meet = (state.meets.get(m.meetKey) || []);
      if (meet.length > 1) {
        html += `<div class="tt-sec lbl">// Same meet · ${meet.length} marks${meet[0].day0 !== meet[meet.length - 1].day0 ? ' · 2 days' : ''}</div><div class="tt-meet scroll">` +
          meet.map(o => `<button data-mark="${o.id}" class="${o === m ? 'cur' : ''}">${T.eventIcon(o.event, 10)}<span>${esc(o.meta.short)}</span><span class="m">${esc(markText(o, true))}</span><span class="p">${o.pts}</span></button>`).join('') +
          `</div>`;
      }
      html += `<div class="tt-actions">
        <button class="btn" data-act="solo" data-ev="${esc(m.event)}"><svg width="12" height="12"><use href="#i-target"/></svg>Only ${esc(e.short)}</button>
        <a class="btn" href="${calcLink(m)}"><svg width="12" height="12"><use href="#i-calc"/></svg>Convert</a>
      </div>`;
    }
    return html;
  }

  let tipFor = null, tipPinned = false;
  function showTip(m, pinned) {
    if (!m) { tip.hidden = true; tipFor = null; return; }
    if (tipFor !== m || tipPinned !== pinned) {
      tip.innerHTML = tipHTML(m, pinned);
      tip.classList.toggle('pinned', pinned);
      tipFor = m; tipPinned = pinned;
    }
    tip.hidden = false;
    positionTip();
  }
  function positionTip() {
    const m = tipFor;
    if (!m || tip.hidden) return;
    if (isMobile()) { tip.style.left = ''; tip.style.top = ''; return; }
    const G = geom(), x = sx(G, m.t), y = sy(G, m.pts);
    if (x < G.l - 4 || x > G.r + 4 || y < G.t - 4 || y > G.b + 4) { tip.style.visibility = 'hidden'; return; }
    tip.style.visibility = '';
    const w = tip.offsetWidth, h = tip.offsetHeight, gap = 18;
    let left = x + gap, top = y - h - 10;
    if (left + w > G.W - 8) left = x - gap - w;
    if (top < 8) top = y + gap;
    if (top + h > G.H - 8) top = G.H - 8 - h;
    tip.style.left = clamp(left, 8, G.W - w - 8) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }
  function pin(m) {
    state.pinned = m; state.hover = null;
    showTip(m, true);
    requestDraw();
  }
  function unpin() {
    state.pinned = null;
    showTip(state.hover, false);
    requestDraw();
  }
  function focusMark(m) {
    if (!m) return;
    if (state.hidden.has(m.event)) { state.hidden.delete(m.event); afterFilterChange(false); }
    if (state.era !== 'all' && m.source !== state.era) setEra('all', false);
    if (state.opts.prsOnly && !state.chain.has(m)) { state.opts.prsOnly = false; afterFilterChange(false); renderOptions(); }
    const v = state.view;
    const xs = Math.min(v.x1 - v.x0, 1.2 * YEAR), ys = Math.min(v.y1 - v.y0, 260);
    animateTo({ x0: m.t - xs / 2, x1: m.t + xs / 2, y0: m.pts - ys / 2, y1: m.pts + ys / 2 });
    pin(m);
    if (isMobile()) closeStats();
  }

  /* ==========================================================================
     Interaction — main canvas
     ========================================================================== */
  const pointers = new Map();
  let gesture = null, lastTap = null, interacted = false;

  function localXY(e, el) { const r = (el || cv).getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function markInteracted() {
    if (interacted) return;
    interacted = true;
  }

  function bindCanvas() {
    cv.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      try { cv.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      const p = localXY(e);
      pointers.set(e.pointerId, p);
      anim = null;
      if (pointers.size === 1) {
        // era band label click → zoom to era
        const band = state.bandHits.find(b => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1);
        gesture = {
          type: e.shiftKey && e.pointerType === 'mouse' ? 'box' : 'pan',
          start: p, view: Object.assign({}, state.view), moved: false, t0: performance.now(), band, ptype: e.pointerType,
        };
        if (gesture.type === 'box') { state.box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; cv.classList.add('boxing'); }
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        gesture = { type: 'pinch', a0: a, b0: b, view: Object.assign({}, state.view), moved: true };
        state.hover = null;
      }
    });

    cv.addEventListener('pointermove', e => {
      const p = localXY(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (!gesture) {
        if (e.pointerType === 'mouse') hoverAt(p);
        return;
      }
      const G = geom();
      if (gesture.type === 'pan' && pointers.size === 1) {
        const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
        if (!gesture.moved && Math.hypot(dx, dy) < (gesture.ptype === 'mouse' ? 3 : 7)) return;
        if (!gesture.moved) { gesture.moved = true; markInteracted(); cv.classList.add('grabbing'); state.hover = null; if (!state.pinned) showTip(null); }
        const v = gesture.view;
        const mx = (v.x1 - v.x0) / (G.r - G.l), my = (v.y1 - v.y0) / (G.b - G.t);
        setView({ x0: v.x0 - dx * mx, x1: v.x1 - dx * mx, y0: v.y0 + dy * my, y1: v.y1 + dy * my });
        requestDraw(); onViewChanged();
      } else if (gesture.type === 'box') {
        state.box.x1 = clamp(p.x, G.l, G.r); state.box.y1 = clamp(p.y, G.t, G.b);
        gesture.moved = true; requestDraw();
      } else if (gesture.type === 'pinch' && pointers.size >= 2) {
        markInteracted();
        const [a, b] = [...pointers.values()];
        const { a0, b0, view: v } = gesture;
        const c0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, c1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
        const sx0 = Math.abs(a0.x - b0.x), sx1 = Math.abs(a.x - b.x), sy0 = Math.abs(a0.y - b0.y), sy1 = Math.abs(a.y - b.y);
        const uni = d1 > 0 ? d0 / d1 : 1;
        // anisotropic pinch: spread fingers sideways → time, vertically → points
        const kx = sx0 > 60 && sx1 > 20 ? sx0 / sx1 : uni;
        const ky = sy0 > 60 && sy1 > 20 ? sy0 / sy1 : uni;
        const W = G.r - G.l, H = G.b - G.t;
        const ax = v.x0 + (c0.x - G.l) / W * (v.x1 - v.x0), ay = v.y0 + (G.b - c0.y) / H * (v.y1 - v.y0);
        const nxs = clamp((v.x1 - v.x0) * kx, LIM.minX, LIM.maxX), nys = clamp((v.y1 - v.y0) * ky, LIM.minY, LIM.maxY);
        const x0 = ax - (c1.x - G.l) / W * nxs, y0 = ay - (G.b - c1.y) / H * nys;
        setView({ x0, x1: x0 + nxs, y0, y1: y0 + nys });
        requestDraw(); onViewChanged();
      }
    });

    const end = e => {
      if (!pointers.has(e.pointerId)) return;
      const p = localXY(e);
      pointers.delete(e.pointerId);
      cv.classList.remove('grabbing');
      if (!gesture) return;
      if (gesture.type === 'pinch') {
        if (pointers.size === 1) {
          const [rest] = [...pointers.values()];
          gesture = { type: 'pan', start: rest, view: Object.assign({}, state.view), moved: true, t0: performance.now(), ptype: 'touch' };
        } else gesture = null;
        return;
      }
      if (gesture.type === 'box') {
        const b = state.box; state.box = null; cv.classList.remove('boxing');
        if (Math.abs(b.x1 - b.x0) > 8 && Math.abs(b.y1 - b.y0) > 8) {
          const G = geom();
          animateTo({ x0: ix(G, Math.min(b.x0, b.x1)), x1: ix(G, Math.max(b.x0, b.x1)), y0: iy(G, Math.max(b.y0, b.y1)), y1: iy(G, Math.min(b.y0, b.y1)) }, 420);
          markInteracted();
        }
        requestDraw();
        gesture = null; return;
      }
      if (gesture.type === 'pan' && !gesture.moved && e.type === 'pointerup') {
        const now = performance.now();
        if (gesture.band) { animateTo(fitEra(gesture.band.era)); gesture = null; return; }
        const dbl = lastTap && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30;
        if (dbl) {
          lastTap = null;
          markInteracted();
          const G = geom(), k = 0.4, cx = ix(G, p.x), cy = iy(G, p.y), v = state.view;
          animateTo({ x0: cx - (cx - v.x0) * k, x1: cx + (v.x1 - cx) * k, y0: cy - (cy - v.y0) * k, y1: cy + (v.y1 - cy) * k }, 380);
        } else {
          lastTap = { t: now, x: p.x, y: p.y };
          const hit = nearest(p.x, p.y, e.pointerType === 'mouse' ? 16 : 26);
          if (hit) { if (hit === state.pinned) unpin(); else pin(hit); }
          else if (state.pinned) unpin();
          if (hit === null && state.hlEvent && e.pointerType !== 'mouse') { state.hlEvent = null; requestDraw(); }
        }
      }
      gesture = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', e => {
      if (e.pointerType === 'mouse') { state.cursor = null; updateStatus(); }
      if (e.pointerType === 'mouse' && !gesture && state.hover) { state.hover = null; if (!state.pinned) showTip(null); cv.classList.remove('hovering'); requestDraw(); }
    });

    cv.addEventListener('wheel', e => {
      e.preventDefault();
      anim = null; markInteracted();
      let dx = e.deltaX, dy = e.deltaY;
      const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      dx *= mult; dy *= mult;
      if (e.shiftKey && !dy) { dy = dx; dx = 0; } // Shift+wheel becomes horizontal on some platforms
      const p = localXY(e);
      if (!e.ctrlKey && !e.shiftKey && !e.altKey && Math.abs(dx) > Math.abs(dy) * 1.2) {
        const G = geom(), v = state.view, mx = (v.x1 - v.x0) / (G.r - G.l);
        setView({ x0: v.x0 + dx * mx, x1: v.x1 + dx * mx, y0: v.y0, y1: v.y1 });
        requestDraw(); onViewChanged(); return;
      }
      const k = Math.exp(clamp(dy, -300, 300) * (e.ctrlKey ? 0.012 : 0.0022));
      zoomAround(p.x, p.y, e.altKey ? 1 : k, e.shiftKey ? 1 : k);
      if (state.hover && !state.pinned) positionTip();
    }, { passive: false });
  }

  function hoverAt(p) {
    if (state.box) return;
    const G = geom();
    state.cursor = p.x >= G.l && p.x <= G.r && p.y >= G.t && p.y <= G.b ? { x: ix(G, p.x), y: iy(G, p.y) } : null;
    updateStatus();
    const band = state.bandHits.find(b => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1);
    const hit = band ? null : nearest(p.x, p.y, 16);
    cv.classList.toggle('hovering', !!hit || !!band);
    cv.title = band ? `Zoom to ${band.era.label}` : '';
    if (hit !== state.hover) {
      state.hover = hit;
      if (!state.pinned) showTip(hit, false);
      requestDraw();
    }
  }

  function fitEra(era) {
    const list = state.vis.filter(m => m.t >= era.x0 && m.t <= era.x1);
    const d = fitDomain(list.length ? list : state.vis);
    return { x0: era.x0, x1: era.x1, y0: d.y0, y1: d.y1 };
  }

  /* ---------- Navigator interaction ---------- */
  function bindNav() {
    let drag = null;
    nv.addEventListener('pointerdown', e => {
      if (!navDom) return;
      try { nv.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      anim = null; markInteracted();
      const p = localXY(e, nv), d = navDom, v = state.view;
      const a = d.nx(v.x0), b = d.nx(v.x1);
      const perPx = (d.x1 - d.x0) / (d.W - d.padX * 2);
      const edge = e.pointerType === 'mouse' ? 7 : 14;
      let mode = 'move';
      if (Math.abs(p.x - a) < edge && b - a > edge * 2.2) mode = 'l';
      else if (Math.abs(p.x - b) < edge && b - a > edge * 2.2) mode = 'r';
      else if (p.x < a || p.x > b) {
        // jump: centre the window on the click
        const span = v.x1 - v.x0, c = d.x0 + (p.x - d.padX) * perPx;
        setView({ x0: c - span / 2, x1: c + span / 2, y0: v.y0, y1: v.y1 });
        requestDraw(); onViewChanged();
      }
      drag = { mode, x: p.x, view: Object.assign({}, state.view), perPx };
      nv.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
    });
    nv.addEventListener('pointermove', e => {
      const p = localXY(e, nv);
      if (!drag) {
        if (!navDom) return;
        const a = navDom.nx(state.view.x0), b = navDom.nx(state.view.x1);
        nv.style.cursor = (Math.abs(p.x - a) < 7 || Math.abs(p.x - b) < 7) ? 'ew-resize' : 'grab';
        return;
      }
      const dt = (p.x - drag.x) * drag.perPx, v = drag.view;
      if (drag.mode === 'move') setView({ x0: v.x0 + dt, x1: v.x1 + dt, y0: v.y0, y1: v.y1 });
      else if (drag.mode === 'l') setView({ x0: Math.min(v.x0 + dt, v.x1 - LIM.minX), x1: v.x1, y0: v.y0, y1: v.y1 });
      else setView({ x0: v.x0, x1: Math.max(v.x1 + dt, v.x0 + LIM.minX), y0: v.y0, y1: v.y1 });
      requestDraw(); onViewChanged();
    });
    const stop = () => { drag = null; nv.style.cursor = ''; };
    nv.addEventListener('pointerup', stop);
    nv.addEventListener('pointercancel', stop);
    nv.addEventListener('wheel', e => {
      e.preventDefault();
      const v = state.view, span = v.x1 - v.x0;
      const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
      const dt = d * span / 600;
      setView({ x0: v.x0 + dt, x1: v.x1 + dt, y0: v.y0, y1: v.y1 });
      requestDraw(); onViewChanged();
    }, { passive: false });
  }

  /* ==========================================================================
     Legend
     ========================================================================== */
  function renderLegend() {
    const fams = T.FAMILY_ORDER.map(f => ({ f, evs: state.eventsPresent.filter(ev => T.eventMeta(ev).fam === f) })).filter(g => g.evs.length);
    const best = new Map(); // global PRs for titles
    for (const m of state.marks) if (m.isPR) best.set(m.event, m);
    let html = `<div class="lg-head pane-head"><span class="lbl"><span class="idx">00</span>Events</span><div class="lg-tools"><button data-lg="all">All</button><button data-lg="none">None</button></div></div>`;
    for (const g of fams) {
      html += `<div class="lg-group"><button class="lg-fam" data-fam="${g.f}" title="Toggle all ${esc(T.FAMILIES[g.f].name)}"><i style="background:${T.familyColor(g.f)}"></i>${esc(T.FAMILIES[g.f].name)}</button>`;
      for (const ev of g.evs) {
        const meta = T.eventMeta(ev), n = state.counts.get(ev) || 0, pr = best.get(ev);
        const cls = ['lg-item', state.hidden.has(ev) ? 'off' : '', n ? '' : 'empty'].join(' ');
        const title = pr ? `${meta.name} — PR ${markText(pr, true)} (${pr.pts} pts)` : meta.name;
        html += `<button class="${cls}" data-ev="${esc(ev)}" title="${esc(title)}" aria-pressed="${!state.hidden.has(ev)}">${T.eventIcon(ev, 12)}<span class="code">${esc(meta.short)}</span><span class="nm">${esc(meta.name)}</span><span class="cnt">${T.pad(n)}</span></button>`;
      }
      html += `</div>`;
    }
    html += `<div class="lg-foot">Click &nbsp;→ toggle<br>Dbl &nbsp;&nbsp;&nbsp;→ solo<br>Hover &nbsp;→ highlight</div>`;
    legendEl.innerHTML = html;
  }
  function bindLegend() {
    let pressTimer = null, longPressed = false, clickTimer = null;
    legendEl.addEventListener('click', e => {
      const tool = e.target.closest('[data-lg]');
      if (tool) {
        if (tool.dataset.lg === 'all') state.hidden.clear();
        else state.eventsPresent.forEach(ev => state.hidden.add(ev));
        afterFilterChange(); return;
      }
      const fam = e.target.closest('.lg-fam');
      if (fam) {
        const evs = state.eventsPresent.filter(ev => T.eventMeta(ev).fam === fam.dataset.fam);
        const allOn = evs.every(ev => !state.hidden.has(ev));
        evs.forEach(ev => allOn ? state.hidden.add(ev) : state.hidden.delete(ev));
        afterFilterChange(); return;
      }
      const item = e.target.closest('.lg-item');
      if (!item) return;
      if (longPressed) { longPressed = false; return; }
      const ev = item.dataset.ev;
      if (e.detail >= 2) { clearTimeout(clickTimer); solo(ev); return; }
      // defer single click slightly on desktop so a double-click doesn't flash
      const run = () => { state.hidden.has(ev) ? state.hidden.delete(ev) : state.hidden.add(ev); afterFilterChange(); };
      if (e.pointerType === 'mouse' || (!e.pointerType && matchMedia('(hover: hover)').matches)) { clearTimeout(clickTimer); clickTimer = setTimeout(run, 210); }
      else run();
    });
    legendEl.addEventListener('pointerdown', e => {
      const item = e.target.closest('.lg-item');
      if (!item || e.pointerType === 'mouse') return;
      longPressed = false;
      pressTimer = setTimeout(() => { longPressed = true; solo(item.dataset.ev); if (navigator.vibrate) navigator.vibrate(12); }, 480);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => legendEl.addEventListener(t, () => clearTimeout(pressTimer)));
    legendEl.addEventListener('scroll', () => clearTimeout(pressTimer), { passive: true });
    legendEl.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse') return;
      const item = e.target.closest('.lg-item');
      const ev = item && !state.hidden.has(item.dataset.ev) ? item.dataset.ev : null;
      if (ev !== state.hlEvent) { state.hlEvent = ev; requestDraw(); }
    });
    legendEl.addEventListener('pointerleave', () => { if (state.hlEvent) { state.hlEvent = null; requestDraw(); } });
  }
  function solo(ev) {
    const only = state.eventsPresent.every(x => x === ev || state.hidden.has(x)) && !state.hidden.has(ev);
    if (only) state.hidden.clear();
    else { state.eventsPresent.forEach(x => state.hidden.add(x)); state.hidden.delete(ev); }
    state.hlEvent = null;
    afterFilterChange();
    fitVisible();
    T.toast(only ? 'Showing all events' : 'Showing only ' + T.eventMeta(ev).name);
  }
  function setLegendOpen(open) {
    state.legendOpen = open;
    legendPane.classList.toggle('closed', !open);
    legendPane.setAttribute('aria-hidden', String(!open));
    $('#btnLegend').setAttribute('aria-pressed', String(open));
    $('#tbLegend').setAttribute('aria-pressed', String(open));
    persist(); requestDraw();
  }

  /* ==========================================================================
     Filters, options, header
     ========================================================================== */
  function afterFilterChange(save) {
    refilter();
    renderLegend();
    if (save !== false) persist();
    requestDraw();
    scheduleStats();
  }
  function setEra(era, refit) {
    state.era = era;
    eraSegs.forEach(s => s.set(era));
    afterFilterChange();
    if (refit !== false) fitVisible();
  }
  function renderOptions() {
    $('#optToggles').innerHTML = OPTS.map(o => `
      <label class="check-row"><input type="checkbox" class="check" data-opt="${o.key}" ${state.opts[o.key] ? 'checked' : ''}>
        <span class="txt"><span>${esc(o.label)}</span><small>${esc(o.sub)}</small></span></label>`).join('');
  }
  function setOpt(key, val) {
    state.opts[key] = val;
    const box = $(`[data-opt="${key}"]`); if (box) box.checked = val;
    if (key === 'noRelays') { applyBase(); afterFilterChange(); T.toast(val ? 'Relays hidden' : 'Relays shown'); }
    else if (key === 'prsOnly') afterFilterChange(); else { persist(); requestDraw(); }
  }
  function updateSubtitle() {
    if (!state.marks.length) return;
    const list = state.vis;
    const evs = new Set(list.map(m => m.event)).size;
    const y0 = list.length ? new Date(list[0].day0).getFullYear() : '';
    const y1 = list.length ? new Date(list[list.length - 1].day0).getFullYear() : '';
    const filtered = list.length !== state.marks.length;
    $('#subtitle').textContent = `${list.length}${filtered ? ' of ' + state.marks.length : ''} marks · ${evs} event${evs === 1 ? '' : 's'} · ${y0}${y1 !== y0 ? '–' + y1 : ''} · World Athletics points`;
  }

  function togglePopover(force) {
    const pop = $('#optionsPop'), btn = $('#btnOptions');
    const open = force != null ? force : pop.hidden;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-pressed', String(open));
    if (open) eraSegs.forEach(s => s.place());
  }

  /* ==========================================================================
     Stats
     ========================================================================== */
  function openStats(open) {
    state.statsOpen = open;
    stage.classList.toggle('stats-open', open);
    statsEl.setAttribute('aria-hidden', String(!open));
    $('#btnStats').setAttribute('aria-pressed', String(open));
    $('#tbStats').setAttribute('aria-pressed', String(open));
    const scrim = $('#scrim');
    if (isMobile()) scrim.hidden = !open; else scrim.hidden = true;
    if (open) { renderStats(); requestAnimationFrame(() => scopeSeg && scopeSeg.place()); }
    // the chart resizes with the drawer on desktop — keep redrawing during the transition
    const t0 = performance.now();
    const tick = now => { resize(); if (now - t0 < 480) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  const closeStats = () => openStats(false);
  let statsTimer = null;
  function scheduleStats() {
    if (!state.statsOpen) return;
    clearTimeout(statsTimer);
    statsTimer = setTimeout(renderStats, 160);
  }
  function onViewChanged() {
    if (state.scope === 'chart') scheduleStats();
  }

  function scopeList() {
    if (state.scope === 'all') return state.marks;
    const v = state.view;
    return state.vis.filter(m => m.t >= v.x0 && m.t <= v.x1 && m.pts >= v.y0 && m.pts <= v.y1);
  }

  function computeStats(list) {
    const N = state.topN;
    const byEv = groupBy(list, m => m.event);
    const events = [];
    for (const [ev, arr] of byEv) {
      const sorted = [...arr].sort(cmpBest);
      const top = sorted.slice(0, N);
      const ptsArr = arr.map(m => m.pts).sort((a, b) => a - b);
      const mean = ptsArr.reduce((s, x) => s + x, 0) / ptsArr.length;
      const sd = Math.sqrt(ptsArr.reduce((s, x) => s + (x - mean) ** 2, 0) / ptsArr.length);
      const median = ptsArr.length % 2 ? ptsArr[(ptsArr.length - 1) / 2] : (ptsArr[ptsArr.length / 2 - 1] + ptsArr[ptsArr.length / 2]) / 2;
      let run = null, prs = 0; const chain = [];
      for (const m of arr) if (!run || better(m, run)) { run = m; prs++; chain.push(m); }
      const sbs = new Map();
      for (const m of sorted) if (!sbs.has(m.year)) sbs.set(m.year, m);
      events.push({
        ev, meta: T.eventMeta(ev), arr, n: arr.length, pr: sorted[0], top, topN: top.length,
        topAvg: top.reduce((s, m) => s + m.pts, 0) / top.length,
        topAvgMark: top.reduce((s, m) => s + m.value, 0) / top.length,
        mean, sd, median, prs, chain, first: arr[0], last: arr[arr.length - 1],
        sbs: [...sbs.entries()].sort((a, b) => a[0] - b[0]),
        gain: sorted[0].pts - arr[0].pts,
      });
    }
    events.sort((a, b) => a.meta.order - b.meta.order);
    const years = groupBy(list, m => m.year);
    const seasons = [...years.entries()].map(([year, arr]) => {
      const sorted = [...arr].sort(cmpBest);
      const top5 = sorted.slice(0, 5);
      const prs = arr.filter(m => m.wasPR).length;
      return { year, arr, n: arr.length, best: sorted[0], avg5: top5.reduce((s, m) => s + m.pts, 0) / top5.length, prs, events: new Set(arr.map(m => m.event)).size };
    }).sort((a, b) => b.year - a.year);
    const meets = groupBy(list, m => m.meetKey);
    return { list, events, seasons, meets };
  }

  function renderStats(refocus) {
    if (!state.marks.length) return;
    const list = scopeList();
    $('#scopeNote').innerHTML = `Scope <b>${state.scope === 'all' ? 'All marks' : 'Chart view'}</b> · n=<b>${list.length}</b>`;
    $$('.stats-tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === state.statsTab)));
    if (!list.length) { statsBody.innerHTML = `<div class="empty-note">[ No marks in view ]<br>Zoom out or set scope to All</div>`; return; }
    const S = computeStats(list);
    const scroll = statsBody.scrollTop;
    const before = new Map($$('[data-flip]', statsBody).map(el => [el.dataset.flip, el.getBoundingClientRect().top]));
    statsBody.innerHTML = state.statsTab === 'events' ? statsEvents(S)
      : state.statsTab === 'seasons' ? statsSeasons(S)
      : state.statsTab === 'top' ? statsTop(S) : statsOverview(S);
    statsBody.scrollTop = scroll;
    flip(before);
    $$('.seg[data-seg]', statsBody).forEach(seg => {
      const key = seg.dataset.seg;
      T.initSeg(seg, String(state[key]), v => { state[key] = isNaN(+v) ? v : +v; persist(); renderStats(); });
    });
    if (refocus && refocus.startsWith('yr:')) { const b = $(`[data-topyear="${refocus.slice(3)}"]`, statsBody); if (b) b.focus(); }
    else if (refocus) {
      const inp = $(`[data-nf="${refocus}"] input`, statsBody);
      if (inp) { inp.focus(); const n = inp.value.length; inp.setSelectionRange(n, n); }
    }
  }
  function flip(before) {
    if (!before.size || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const el of $$('[data-flip]', statsBody)) {
      const y0 = before.get(el.dataset.flip);
      if (y0 == null) continue;
      const dy = y0 - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.7,.2,1)' });
    }
  }

  const meetDates = arr => { const a = arr[0].day0, b = arr[arr.length - 1].day0; return a === b ? iso(a) : `${iso(a)} → ${iso(b).slice(5)}`; };
  const sec = (title, right) => `<div class="s-sec"><span class="lbl">${title}</span>${right || ''}</div>`;
  // segmented meter; widths snap to whole cells where CSS round() is supported
  const meterW = f => { const p = (clamp(f, 0, 1) * 100).toFixed(2); return `width:${p}%;width:round(down,${p}%,5px)`; };
  function numField(key, label, min, max) {
    return `<span class="num-field" data-nf="${key}" data-min="${min}" data-max="${max}"><span class="nf-l">${label}</span>` +
      `<button data-step="-1" aria-label="Decrease ${label}">−</button><input inputmode="numeric" value="${state[key]}" aria-label="${label}" autocomplete="off"><button data-step="1" aria-label="Increase ${label}">+</button></span>`;
  }
  const niceFloor = v => Math.max(0, Math.floor((v - 40) / 100) * 100);

  function statsOverview(S) {
    const { list, events, seasons, meets } = S;
    const best = [...list].sort(cmpBest)[0];
    const years = new Set(list.map(m => m.year));
    const most = [...events].sort((a, b) => b.n - a.n)[0];
    const seasonsWith = seasons.filter(s => s.arr.length >= 3);
    const peak = [...(seasonsWith.length ? seasonsWith : seasons)].sort((a, b) => b.avg5 - a.avg5)[0];
    const prSeason = [...seasons].sort((a, b) => b.prs - a.prs || b.year - a.year)[0];
    const busiest = [...meets.values()].sort((a, b) => b.length - a.length || b[0].t - a[0].t)[0];
    const improved = [...events].filter(e => e.n >= 3).sort((a, b) => b.gain - a.gain)[0];
    const oldestPR = [...events].filter(e => e.n >= 3).sort((a, b) => a.pr.t - b.pr.t)[0];
    const newestPR = [...list].filter(m => m.wasPR).sort((a, b) => b.t - a.t)[0];
    const core = events.filter(e => e.n >= 3);
    const avgPR = core.length ? core.reduce((s, e) => s + e.pr.pts, 0) / core.length : null;
    const ic = ev => T.eventIcon(ev, 10);
    const fact = (k, v, sub, mark) => `<div class="fact"${mark ? ` data-mark="${mark.id}"` : ''}>${kvRow(k, v)}${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;

    let h = sec('Summary') + `<div class="tiles">
      <div class="tile"><b>${list.length}</b><span class="lbl">Marks</span></div>
      <div class="tile"><b>${events.length}</b><span class="lbl">Events</span></div>
      <div class="tile"><b>${meets.size}</b><span class="lbl">Meets</span></div>
      <div class="tile"><b>${years.size}</b><span class="lbl">Seasons</span></div>
    </div>
    <button class="hero-row brk" data-mark="${best.id}">
      <span class="lbl">// Best performance</span>
      <div class="v"><span class="mk">${esc(markText(best, true))}</span><span class="ev">${ic(best.event)} ${esc(best.meta.name)}</span><span class="pt">${best.pts}<small>PTS</small></span></div>
      <div class="d">${iso(best.day0)} · ${esc(best.location)}</div>
    </button>`;

    h += sec('Highlights') + `<div class="facts">
      ${fact('Most contested', `${ic(most.ev)} ${esc(most.meta.short)} ×${most.n}`)}
      ${peak ? fact('Peak season', `${peak.year} · ${Math.round(peak.avg5)} avg`, `Best top-${Math.min(5, peak.n)} average in a calendar year`) : ''}
      ${prSeason && prSeason.prs ? fact('Most PRs / season', `${prSeason.year} · ${prSeason.prs}`) : ''}
      ${improved ? fact('Most improved', `${ic(improved.ev)} ${esc(improved.meta.short)} +${improved.gain} pts`, `${esc(markText(improved.first, true))} → ${esc(markText(improved.pr, true))}`) : ''}
      ${oldestPR ? fact('Oldest PR', `${ic(oldestPR.ev)} ${esc(oldestPR.meta.short)} ${esc(markText(oldestPR.pr, true))}`, `Set ${iso(oldestPR.pr.day0)} · ${ago(Date.now() - oldestPR.pr.day0)} ago`, oldestPR.pr) : ''}
      ${newestPR ? fact('Latest PR', `${ic(newestPR.event)} ${esc(newestPR.meta.short)} ${esc(markText(newestPR, true))}`, `${iso(newestPR.day0)} · ${newestPR.pts} pts`, newestPR) : ''}
      ${busiest && busiest.length > 1 ? fact('Busiest meet', `${busiest.length} marks`, `${meetDates(busiest)} · ${esc(busiest[0].location)}`, busiest[0]) : ''}
      ${avgPR ? fact('Average PR', `${Math.round(avgPR)} pts`, `Across ${core.length} events with 3+ marks`) : ''}
    </div>`;

    const evByAvg = [...events].sort((a, b) => b.topAvg - a.topAvg || b.pr.pts - a.pr.pts || a.meta.order - b.meta.order);
    const hi = Math.ceil(Math.max(...evByAvg.map(e => e.pr.pts), 1) / 100) * 100;
    const lo = niceFloor(Math.min(...evByAvg.map(e => e.topAvg)));
    const f = p => (p - lo) / Math.max(1, hi - lo);
    h += sec('Top-N avg · PR by event', numField('topN', 'Top N', 1, 50)) + `<div class="bars">${evByAvg.map(e => `
        <button class="bar-row" data-flip="ov:${esc(e.ev)}" data-solo="${esc(e.ev)}" title="${esc(e.meta.name)} · PR ${e.pr.pts} · top-${e.topN} avg ${Math.round(e.topAvg)}">
          ${ic(e.ev)}<span class="nm">${esc(e.meta.short)}</span>
          <span class="meter" style="color:${T.eventColor(e.ev)}"><i class="b" style="${meterW(f(e.pr.pts))}"></i><i style="${meterW(f(e.topAvg))}"></i></span>
          <span class="val">${Math.round(e.topAvg)}</span>
        </button>`).join('')}</div>
      <div class="legend-note"><span class="sw"></span>Top-${state.topN} avg (value) &nbsp; <span class="sw b"></span>PR &nbsp; · scale ${lo}–${hi} · click to solo</div>`;

    const yearsAsc = [...seasons].sort((a, b) => a.year - b.year);
    if (yearsAsc.length > 1) {
      const maxN = Math.max(...yearsAsc.map(s => s.n));
      h += sec('Marks per season') + `<div class="bars">${yearsAsc.map(s => `
          <button class="bar-row yr" data-year="${s.year}" title="Zoom to ${s.year}">
            <span class="nm">${s.year}</span>
            <span class="meter" style="color:${s.n === maxN ? ACCENT : ink(0.55)}"><i style="${meterW(s.n / maxN)}"></i></span>
            <span class="val">${s.n}</span>
          </button>`).join('')}</div>`;
    }
    return h;
  }

  function segHTML(key, values, label) {
    return `<div class="seg small" data-seg="${key}">${values.map(v => `<button data-v="${v}">${label(v)}</button>`).join('')}</div>`;
  }

  function statsEvents(S) {
    const sorters = {
      topn: (a, b) => b.topAvg - a.topAvg, pr: (a, b) => b.pr.pts - a.pr.pts,
      count: (a, b) => b.n - a.n, recent: (a, b) => b.last.t - a.last.t, order: (a, b) => a.meta.order - b.meta.order,
    };
    const evs = [...S.events].sort(sorters[state.evSort] || sorters.topn);
    let h = `<div class="ev-controls">${numField('topN', 'Top N', 1, 50)}
      <select class="select" id="evSort" aria-label="Sort events">
        ${[['topn', 'Sort: Top-N avg'], ['pr', 'Sort: PR pts'], ['count', 'Sort: Count'], ['recent', 'Sort: Recent'], ['order', 'Sort: Event']]
          .map(([v, l]) => `<option value="${v}" ${state.evSort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></div><div class="ev-list">`;
    for (const e of evs) {
      const open = state.openEvent === e.ev;
      const short = e.topN < state.topN ? `·n=${e.topN}` : '';
      h += `<div class="ev-row${open ? ' open' : ''}" data-flip="ev:${esc(e.ev)}" data-row="${esc(e.ev)}">
        <button class="ev-sum" data-toggle="${esc(e.ev)}" aria-expanded="${open}">
          ${T.eventIcon(e.ev, 12)}
          <div style="min-width:0"><div class="ev-name"><span class="code">${esc(e.meta.short)}</span><span class="full">${esc(e.meta.name)}</span></div>
            <div class="ev-line">n=${e.n} · PR <b>${esc(markText(e.pr, true))}</b> · avg <b>${esc(fmtMarkValue(e.topAvgMark, e.ev))}</b></div>
            <span class="ev-spark" style="color:${T.eventColor(e.ev)}" title="Every mark, oldest → newest">${T.blockSpark(e.arr.map(m => m.pts), 34)}</span></div>
          <div class="ev-score"><b>${Math.round(e.topAvg)}</b><span>Top-${state.topN}${short}</span></div>
          <svg class="ev-chev" width="12" height="12"><use href="#i-chev"/></svg>
        </button>
        <div class="ev-detail">${open ? eventDetail(e) : ''}</div>
      </div>`;
    }
    return h + '</div>';
  }

  function eventDetail(e) {
    const now = Date.now();
    const mini = (k, v, s) => `<div class="mini"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
    return `${sparkSVG(e)}
      <div class="mini-grid">
        ${mini('PR', esc(markText(e.pr, true)), `${e.pr.pts} pts · ${e.pr.year}`)}
        ${mini('First', esc(markText(e.first, true)), `${e.first.pts} pts · ${e.first.year}`)}
        ${mini('Gain', `+${e.gain} pts`, esc(markDiff(e.pr.value, e.first.value, e.ev)))}
        ${mini('Median', `${Math.round(e.median)} pts`, `σ ${e.sd.toFixed(0)} pts`)}
        ${mini('PRs set', String(e.prs), `${(e.prs / e.n * 100).toFixed(0)}% of marks`)}
        ${mini('Since PR', ago(now - e.pr.day0), `Last ${esc(markText(e.last, true))}`)}
      </div>
      ${e.sbs.length > 1 ? `<div class="sb-strip scroll">${e.sbs.map(([y, m]) => `<span class="sb-chip${m === e.pr ? ' best' : ''}" title="${m.pts} pts"><span>${y}</span>${esc(markText(m, true))}</span>`).join('')}</div>` : ''}
      <div class="ev-actions">
        <button class="btn" data-solo="${esc(e.ev)}"><svg width="12" height="12"><use href="#i-target"/></svg>Solo</button>
        <button class="btn" data-mark="${e.pr.id}">Go to PR</button>
        <a class="btn" href="${calcLink(e.pr)}"><svg width="12" height="12"><use href="#i-calc"/></svg>Convert</a>
      </div>`;
  }

  function sparkSVG(e) {
    const W = 380, H = 84, P = 6, PB = 16;
    const arr = e.arr;
    let x0 = arr[0].t, x1 = arr[arr.length - 1].t;
    if (x1 - x0 < DAY) { x0 -= 30 * DAY; x1 += 30 * DAY; }
    let y0 = Math.min(...arr.map(m => m.pts)), y1 = Math.max(...arr.map(m => m.pts));
    if (y1 - y0 < 20) { y0 -= 10; y1 += 10; }
    const X = t => P + (t - x0) / (x1 - x0) * (W - 2 * P);
    const Y = p => H - PB - (p - y0) / (y1 - y0) * (H - PB - P - 4);
    const c = T.eventColor(e.ev);
    let path = '';
    e.chain.forEach((m, i) => { path += i ? `H${X(m.t).toFixed(1)}V${Y(m.pts).toFixed(1)}` : `M${X(m.t).toFixed(1)} ${Y(m.pts).toFixed(1)}`; });
    path += `H${X(arr[arr.length - 1].t).toFixed(1)}`;
    const dots = arr.map(m => {
      const x = X(m.t), y = Y(m.pts), s = m === e.pr ? 5 : 3.6;
      return `<rect x="${(x - s / 2).toFixed(1)}" y="${(y - s / 2).toFixed(1)}" width="${s}" height="${s}" fill="${c}" fill-opacity="${m.wasPR ? 1 : 0.45}"/>`;
    }).join('');
    const px = X(e.pr.t), py = Y(e.pr.pts), R = 6, L = 3;
    const brk = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => {
      const cx = px + dx * R, cy = py + dy * R;
      return `M${cx} ${cy - dy * L}V${cy}H${cx - dx * L}`;
    }).join('');
    const fy = new Date(arr[0].day0).getFullYear(), ly = new Date(arr[arr.length - 1].day0).getFullYear();
    const tx = `font-family="${MONO.replace(/"/g, '&quot;')}" font-size="9.5"`;
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(e.meta.name)} progression">
      <line x1="${P}" x2="${W - P}" y1="${py}" y2="${py}" stroke="rgba(255,255,255,.12)" stroke-dasharray="2 3"/>
      <line x1="${P}" x2="${W - P}" y1="${H - PB + 4}" y2="${H - PB + 4}" stroke="rgba(255,255,255,.1)"/>
      <path d="${path}" fill="none" stroke="${c}" stroke-opacity=".6" stroke-width="1.2"/>
      ${dots}
      <path d="${brk}" fill="none" stroke="${BONE}" stroke-width="1.1"/>
      <text x="${P}" y="${H - 2}" fill="#6c6b65" ${tx}>${fy}</text>
      <text x="${W - P}" y="${H - 2}" fill="#6c6b65" ${tx} text-anchor="end">${ly}</text>
      <text x="${W - P}" y="${Math.max(10, py - 5)}" fill="#a3a199" ${tx} text-anchor="end">PR ${e.pr.pts}</text>
    </svg>`;
  }

  function statsSeasons(S) {
    const hi = Math.max(...S.seasons.map(s => s.avg5));
    const lo = niceFloor(Math.min(...S.seasons.map(s => s.avg5)));
    return sec('Seasons // newest first') + `<div class="list">${S.seasons.map(s => `
      <button class="list-row season-row" data-year="${s.year}" title="Zoom chart to ${s.year}">
        <span class="yr">${s.year}</span>
        <div style="min-width:0"><div class="meta">${s.n} marks · ${s.events} ev${s.prs ? ` · ${s.prs} PR${s.prs === 1 ? '' : 's'}` : ''}</div>
          <div class="best">${T.eventIcon(s.best.event, 10)} <b>${esc(s.best.meta.short)} ${esc(markText(s.best, true))}</b> · ${s.best.pts}</div></div>
        <div class="avg"><b>${Math.round(s.avg5)}</b><span>TOP-${Math.min(5, s.n)}</span></div>
        <span class="meter" style="color:${s.avg5 === hi ? ACCENT : ink(0.5)}"><i style="${meterW((s.avg5 - lo) / Math.max(1, hi - lo))}"></i></span>
      </button>`).join('')}</div>
      <div class="foot-note">Top-5 avg of WA pts per calendar year · scale ${lo}–${Math.round(hi)} · PRs = lifetime bests when set · click a season to pan the chart to it</div>`;
  }

  function statsTop(S) {
    const years = [...new Set(S.list.map(m => m.year))].sort((a, b) => a - b);
    let rows = [...S.list].sort(cmpBest), pick = '', foot;
    const onePer = list => { const seen = new Set(); return list.filter(m => !seen.has(m.event) && seen.add(m.event)); };
    if (state.topMode === 'event') rows = onePer(rows);
    if (state.topMode === 'year') {
      if (!years.includes(state.topYear)) state.topYear = years[years.length - 1];
      rows = onePer(rows.filter(m => m.year === state.topYear));
      pick = `<div class="yr-pick" role="group" aria-label="Season">${years.map(y =>
        `<button data-topyear="${y}" aria-pressed="${y === state.topYear}">${y}</button>`).join('')}</div>`;
    }
    const total = rows.length;
    rows = rows.slice(0, state.topCount);
    if (state.topMode === 'year') foot = `${state.topYear} season bests · ${rows.length} of ${total} events · PR = a lifetime best when set · ← → to change year`;
    else foot = `Showing ${rows.length} of ${total}`;
    const tag = m => state.topMode !== 'year' || !m.wasPR ? '' : `<span class="badge${m.isPR ? ' pr' : ''}">${m.isPR ? 'PR' : 'Was PR'}</span>`;
    const w = String(rows.length).length;
    return `<div class="ev-controls">${segHTML('topMode', ['all', 'event', 'year'], v => v === 'all' ? 'All marks' : v === 'event' ? 'Best / event' : 'Best / year')}${numField('topCount', 'Show', 1, 999)}</div>
      ${pick}<div class="list">${rows.map((m, i) => `
        <button class="list-row top-row" data-flip="tp:${m.id}" data-mark="${m.id}">
          <span class="rk">${String(i + 1).padStart(Math.max(2, w), '0')}</span>${T.eventIcon(m.event, 12)}
          <div class="what"><b>${esc(markText(m, true))}</b><small>${esc(m.meta.name)}</small>${tag(m)}<div>${iso(m.day0)} · ${esc(m.location)}</div></div>
          <span class="pts">${m.pts}</span>
        </button>`).join('')}</div>
      <div class="foot-note">${foot}</div>`;
  }

  function bindStats() {
    $$('.stats-tabs button').forEach(b => b.addEventListener('click', () => {
      state.statsTab = b.dataset.tab; persist(); statsBody.scrollTop = 0; renderStats();
    }));
    // precise number fields (Top N, Show N): type, arrow keys, or − / +
    const nfSet = (nf, v, refocus) => {
      const key = nf.dataset.nf, min = +nf.dataset.min, max = +nf.dataset.max;
      v = clamp(Math.round(v), min, max);
      if (!isFinite(v)) return;
      if (v !== state[key]) { state[key] = v; persist(); }
      renderStats(refocus ? key : null);
    };
    let nfTimer = null;
    statsBody.addEventListener('input', e => {
      const nf = e.target.closest('.num-field');
      if (!nf) return;
      e.target.value = e.target.value.replace(/[^\d]/g, '');
      clearTimeout(nfTimer);
      const v = parseInt(e.target.value, 10);
      if (isFinite(v)) nfTimer = setTimeout(() => nfSet(nf, v, true), 350);
    });
    statsBody.addEventListener('keydown', e => {
      const yb = e.target.closest('[data-topyear]');
      if (yb && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault(); e.stopPropagation();
        const btns = $$('[data-topyear]', statsBody), i = btns.indexOf(yb) + (e.key === 'ArrowRight' ? 1 : -1);
        if (btns[i]) { state.topYear = +btns[i].dataset.topyear; renderStats('yr:' + btns[i].dataset.topyear); }
        return;
      }
      const nf = e.target.closest('.num-field');
      if (!nf || e.target.tagName !== 'INPUT') return;
      if (e.key === 'Enter') { clearTimeout(nfTimer); const v = parseInt(e.target.value, 10); if (isFinite(v)) nfSet(nf, v, true); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); clearTimeout(nfTimer);
        nfSet(nf, (state[nf.dataset.nf] || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1), true);
      }
    });
    statsBody.addEventListener('focusout', e => {
      const nf = e.target.closest && e.target.closest('.num-field');
      if (!nf || e.target.tagName !== 'INPUT' || String(state[nf.dataset.nf]) === e.target.value) return;
      clearTimeout(nfTimer);
      const v = parseInt(e.target.value, 10);
      if (isFinite(v)) nfSet(nf, v, false); else e.target.value = state[nf.dataset.nf];
    });
    statsBody.addEventListener('click', e => {
      const st = e.target.closest('.num-field [data-step]');
      if (st) { const nf = st.closest('.num-field'); clearTimeout(nfTimer); nfSet(nf, (state[nf.dataset.nf] || 0) + +st.dataset.step); return; }
      const ty = e.target.closest('[data-topyear]');
      if (ty) { state.topYear = +ty.dataset.topyear; renderStats(); return; }
      const tog = e.target.closest('[data-toggle]');
      if (tog) { state.openEvent = state.openEvent === tog.dataset.toggle ? null : tog.dataset.toggle; renderStats(); return; }
      const s = e.target.closest('[data-solo]');
      if (s) {
        const ev = s.dataset.solo;
        state.eventsPresent.forEach(x => state.hidden.add(x)); state.hidden.delete(ev);
        if (state.era !== 'all' && !state.marks.some(m => m.event === ev && m.source === state.era)) { state.era = 'all'; eraSegs.forEach(x => x.set('all')); }
        afterFilterChange(); fitVisible();
        if (isMobile()) closeStats();
        T.toast('Showing only ' + T.eventMeta(ev).name);
        return;
      }
      const mk = e.target.closest('[data-mark]');
      if (mk) { focusMark(state.all[+mk.dataset.mark]); return; }
      const yr = e.target.closest('[data-year]');
      if (yr) {
        const y = +yr.dataset.year;
        const t0 = new Date(y, 0, 1).getTime(), t1 = new Date(y + 1, 0, 1).getTime();
        if (!state.vis.some(m => m.t >= t0 && m.t < t1)) { setEra('all', false); state.hidden.clear(); afterFilterChange(); }
        // fixed camera: every season is the same width, 0 → just over the best visible mark of any year,
        // so stepping through seasons pans instead of rescaling
        const top = state.vis.length ? Math.max(...state.vis.map(m => m.pts)) : 1000;
        const x0 = t0 - 10 * DAY;
        animateTo({ x0, x1: x0 + 385 * DAY, y0: 0, y1: headroom(top) });
        if (isMobile()) closeStats();
      }
    });
    statsBody.addEventListener('change', e => {
      if (e.target.id === 'evSort') { state.evSort = e.target.value; persist(); renderStats(); }
    });
    // Mobile: drag the sheet down to dismiss
    let drag = null;
    const start = e => {
      if (!isMobile() || e.target.closest('button, select, input, .seg, .num-field')) return;
      drag = { y: e.clientY, dy: 0, t: performance.now() };
      statsEl.classList.add('dragging');
    };
    const move = e => {
      if (!drag) return;
      drag.dy = Math.max(0, e.clientY - drag.y);
      statsEl.style.transform = `translateY(${drag.dy}px)`;
    };
    const stop = () => {
      if (!drag) return;
      const v = drag.dy / Math.max(1, performance.now() - drag.t);
      statsEl.classList.remove('dragging');
      statsEl.style.transform = '';
      if (drag.dy > 110 || v > 0.6) closeStats();
      drag = null;
    };
    for (const el of [$('#statsGrip'), $('.stats-head')]) {
      el.addEventListener('pointerdown', e => { start(e); if (drag) { try { el.setPointerCapture(e.pointerId); } catch (_) { /* noop */ } } });
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
    }
  }

  /* ==========================================================================
     Export
     ========================================================================== */
  async function savePNG() {
    const G = geom();
    const scale = 2, head = 80, foot = 30, pad = 14;
    const vis = state.eventsPresent.filter(ev => !state.hidden.has(ev) && state.vis.some(m => m.event === ev));
    const out = document.createElement('canvas');
    const oc = out.getContext('2d');
    oc.font = `500 11px ${MONO}`;
    const items = vis.map(ev => ({ ev, w: 20 + oc.measureText(T.eventMeta(ev).short).width + 18 }));
    const rows = []; let row = [], rw = 0;
    for (const it of items) { if (rw + it.w > G.W - 24 && row.length) { rows.push(row); row = []; rw = 0; } row.push(it); rw += it.w; }
    if (row.length) rows.push(row);
    const legH = rows.length * 20 + 16;
    const TW = G.W + pad * 2, TH = head + G.H + legH + foot;
    out.width = TW * scale; out.height = TH * scale;
    oc.scale(scale, scale);
    oc.fillStyle = '#080808'; oc.fillRect(0, 0, TW, TH);
    // plot pane with HUD corner brackets
    const px = pad, py = head - 12, pw = G.W, ph = G.H + 12;
    oc.fillStyle = SURFACE; oc.fillRect(px, py, pw, ph);
    oc.strokeStyle = '#1c1c1c'; oc.lineWidth = 1; oc.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
    oc.strokeStyle = '#5c5b55'; oc.beginPath();
    for (const [cx, cy, dx, dy] of [[px, py, 1, 1], [px + pw, py, -1, 1], [px + pw, py + ph, -1, -1], [px, py + ph, 1, -1]]) {
      const x = cx + dx * 0.5, y = cy + dy * 0.5;
      oc.moveTo(x, y + dy * 9); oc.lineTo(x, y); oc.lineTo(x + dx * 9, y);
    }
    oc.stroke();
    oc.fillStyle = BONE; oc.font = `600 20px ${SANS}`; oc.textBaseline = 'alphabetic'; oc.textAlign = 'left';
    oc.fillText("Nathaniel Russell's Track Marks", pad + 2, 36);
    oc.fillStyle = '#6c6b65'; oc.font = `500 10.5px ${MONO}`;
    fillSpaced(up($('#subtitle').textContent), pad + 2, 54, 0.9, oc);
    // redraw the chart without hover state into the export
    const keep = { hover: state.hover, pinned: state.pinned };
    state.hover = null; state.pinned = null; draw();
    oc.drawImage(cv, 0, 0, cv.width, cv.height, pad, head, G.W, G.H);
    Object.assign(state, keep); draw();
    let y = head + G.H + 18;
    for (const r of rows) {
      let x = pad + 4;
      for (const it of r) {
        T.traceShape(oc, T.eventMeta(it.ev).shape, x + 5, y, 4); oc.fillStyle = T.eventColor(it.ev); oc.fill();
        oc.fillStyle = '#a3a199'; oc.font = `500 11px ${MONO}`; oc.textBaseline = 'middle'; oc.textAlign = 'left';
        oc.fillText(T.eventMeta(it.ev).short, x + 15, y + 0.5);
        x += it.w;
      }
      y += 20;
    }
    oc.font = `500 9.5px ${MONO}`; oc.fillStyle = '#45443f';
    fillSpaced('WORLD ATHLETICS SCORING TABLES // 2017 FIT', pad + 2, TH - 14, 0.9, oc);
    const stamp = 'EXPORTED ' + iso(Date.now());
    oc.letterSpacing = '0px';
    fillSpaced(stamp, TW - pad - 2 - (oc.measureText(stamp).width + 0.9 * (stamp.length - 1)), TH - 14, 0.9, oc);
    const blob = await new Promise(res => out.toBlob(res, 'image/png'));
    if (!blob) return;
    const file = new File([blob], 'nathaniel-russell-track-marks.png', { type: 'image/png' });
    if (isMobile() && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Nathaniel Russell's Track Marks" }); return; } catch (_) { /* fall back to download */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    T.toast('Image saved');
  }

  /* ==========================================================================
     Wiring
     ========================================================================== */
  let scopeSeg = null;
  function bindUI() {
    eraSegs = $$('.era-seg').map(seg => T.initSeg(seg, state.era, v => setEra(v)));
    scopeSeg = T.initSeg($('#scopeSeg'), state.scope, v => { state.scope = v; renderStats(); });

    $('#btnLegend').addEventListener('click', () => setLegendOpen(!state.legendOpen));
    $('#tbLegend').addEventListener('click', () => setLegendOpen(!state.legendOpen));
    $('#btnStats').addEventListener('click', () => openStats(!state.statsOpen));
    $('#tbStats').addEventListener('click', () => openStats(!state.statsOpen));
    $('#statsClose').addEventListener('click', closeStats);
    $('#scrim').addEventListener('click', () => { closeStats(); closeModal(); });
    $('#tbFit').addEventListener('click', () => { unpin(); fitVisible(); });
    $('#zIn').addEventListener('click', () => zoomCenter(0.6));
    $('#zOut').addEventListener('click', () => zoomCenter(1 / 0.6));
    $('#zFit').addEventListener('click', fitVisible);
    $('#btnOptions').addEventListener('click', e => { e.stopPropagation(); togglePopover(); });
    $('#optionsPop').addEventListener('click', e => e.stopPropagation());
    $('#optionsPop').addEventListener('change', e => { const k = e.target.dataset.opt; if (k) setOpt(k, e.target.checked); });
    document.addEventListener('click', () => togglePopover(false));
    $('#btnPng').addEventListener('click', () => { togglePopover(false); savePNG(); });
    $('#btnKeys').addEventListener('click', () => { togglePopover(false); openModal(); });
    $('#keysModal [data-close]').addEventListener('click', closeModal);

    tip.addEventListener('click', e => {
      const b = e.target.closest('[data-act], [data-mark]');
      if (!b) return;
      if (b.dataset.act === 'unpin') unpin();
      else if (b.dataset.act === 'solo') { const ev = b.dataset.ev; unpin(); solo(ev); }
      else if (b.dataset.mark) pin(state.all[+b.dataset.mark]);
    });

    document.addEventListener('keydown', onKey);
    renderOptions();
    bindCanvas(); bindNav(); bindLegend(); bindStats();
    bindRange();
    legendPane.classList.toggle('closed', !state.legendOpen);
    $('#btnLegend').setAttribute('aria-pressed', String(state.legendOpen));
    $('#tbLegend').setAttribute('aria-pressed', String(state.legendOpen));

    const ro = new ResizeObserver(() => resize());
    ro.observe(plotEl); ro.observe(nv);
    mq.addEventListener ? mq.addEventListener('change', onLayoutChange) : mq.addListener(onLayoutChange);
    window.addEventListener('resize', () => { eraSegs.forEach(s => s.place()); });
  }
  function onLayoutChange() {
    $('#scrim').hidden = !(isMobile() && state.statsOpen);
    showTip(state.pinned || state.hover, !!state.pinned); requestDraw();
  }
  function zoomCenter(k) {
    const v = state.view, xc = (v.x0 + v.x1) / 2, yc = (v.y0 + v.y1) / 2;
    const xs = (v.x1 - v.x0) * k, ys = (v.y1 - v.y0) * k;
    animateTo({ x0: xc - xs / 2, x1: xc + xs / 2, y0: yc - ys / 2, y1: yc + ys / 2 }, 300);
  }
  function openModal() { $('#keysModal').hidden = false; $('#scrim').hidden = false; }
  function closeModal() { $('#keysModal').hidden = true; if (!(isMobile() && state.statsOpen)) $('#scrim').hidden = true; }

  function onKey(e) {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    if (e.metaKey || e.ctrlKey) return;
    const v = state.view; if (!v) return;
    const panX = (v.x1 - v.x0) * 0.15, panY = (v.y1 - v.y0) * 0.15;
    const pan = (dx, dy) => animateTo({ x0: v.x0 + dx, x1: v.x1 + dx, y0: v.y0 + dy, y1: v.y1 + dy }, 220);
    switch (e.key) {
      case 'Escape':
        if (!$('#keysModal').hidden) closeModal();
        else if (!$('#optionsPop').hidden) togglePopover(false);
        else if (state.pinned) unpin();
        else if (state.statsOpen) closeStats();
        else if (state.hlEvent) { state.hlEvent = null; requestDraw(); }
        return;
      case '+': case '=': zoomCenter(0.6); break;
      case '-': case '_': zoomCenter(1 / 0.6); break;
      case 'ArrowLeft': pan(-panX, 0); break;
      case 'ArrowRight': pan(panX, 0); break;
      case 'ArrowUp': pan(0, panY); break;
      case 'ArrowDown': pan(0, -panY); break;
      case 'f': case 'F': case '0': fitVisible(); break;
      case 'l': case 'L': setLegendOpen(!state.legendOpen); break;
      case 's': case 'S': openStats(!state.statsOpen); break;
      case 'o': case 'O': togglePopover(); break;
      case 'p': case 'P': setOpt('prLines', !state.opts.prLines); T.toast('PR progressions ' + (state.opts.prLines ? 'on' : 'off')); break;
      case '?': openModal(); break;
      default: return;
    }
    e.preventDefault();
  }

  function showHint() {
    if (!(isMobile() || matchMedia('(pointer: coarse)').matches)) return; // desktop: the status bar carries the hint
    const n = T.store.get('nr-track-hint', 0);
    if (n >= 3) return;
    T.store.set('nr-track-hint', n + 1);
    setTimeout(() => { if (!interacted) T.toast('Pinch zoom · drag pan · tap a mark'); }, 900);
  }

  async function init() {
    bindUI();
    resize();
    const lt = $('#loadingTxt'), spin = '|/-\\';
    let k = 0;
    const spinT = setInterval(() => { lt.textContent = `[ ${spin[k++ % 4]} ] LOADING MARKS`; }, 90);
    try {
      await loadAll();
    } catch (err) {
      console.error(err);
      clearInterval(spinT);
      $('#loading').classList.add('error');
      lt.textContent = `[ ERR ] COULD NOT LOAD MARKS
${err.message}`;
      return;
    }
    clearInterval(spinT);
    refilter();
    renderLegend();
    state.view = fitTarget();
    $('#loading').classList.add('done');
    resize();
    requestDraw();
    showHint();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { requestDraw(); eraSegs.forEach(s => s.place()); });
  }

  init();
})();
