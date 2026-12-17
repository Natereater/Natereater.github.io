/* ==========================================================================
   Track common — World Athletics scoring, event metadata, formatting, shapes
   Shared by all_marks.html and points.html
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- Event families (OKLCH ramps) ---------- */
  // Each family is a ramp from `a` (t = -1) to `b` (t = +1) in OKLCH [L, C, H];
  // an event's colour sits on its family ramp at its `t`. Shapes separate
  // neighbours within a family. Every event on the men's list has a fixed slot,
  // so colours never shift when a new event first appears.
  const FAMILIES = {
    sprint:   { name: 'Sprints',       a: [0.84, 0.095, 268], b: [0.62, 0.130, 228] }, // periwinkle → teal-blue
    hurdle:   { name: 'Hurdles',       a: [0.82, 0.110, 324], b: [0.60, 0.190, 362] }, // orchid → raspberry
    distance: { name: 'Middle & Long', a: [0.87, 0.105, 178], b: [0.60, 0.165, 112] }, // aqua-green → lime
    road:     { name: 'Road',          a: [0.70, 0.085, 58],  b: [0.54, 0.095, 44] },  // sand → clay
    jump:     { name: 'Jumps',         a: [0.635, 0.205, 27], b: [0.81, 0.155, 64] },  // red → golden orange
    throw:    { name: 'Throws',        a: [0.92, 0.100, 88],  b: [0.78, 0.165, 108] }, // cream → citron
    multi:    { name: 'Combined',      a: [0.95, 0.012, 95],  b: [0.82, 0.020, 95] },  // bone
    relay:    { name: 'Relays',        a: [0.76, 0.065, 296], b: [0.56, 0.090, 290] }, // steel violet
  };
  const FAMILY_ORDER = ['sprint', 'hurdle', 'distance', 'road', 'jump', 'throw', 'multi', 'relay'];

  // kind: time | dist | score.  prec: rounding step for marks (seconds/metres/points)
  const E = (key, name, short, fam, shape, t, kind, extra) =>
    Object.assign({ key, name, short, fam, shape, t, kind, prec: kind === 'score' ? 1 : 0.01 }, extra || {});

  const EVENTS = [
    E('60m',  '60 Metres',   '60m',  'sprint', 'triangle', -1.0, 'time', { indoor: true }),
    E('100m', '100 Metres',  '100m', 'sprint', 'circle',   -0.5, 'time'),
    E('200m', '200 Metres',  '200m', 'sprint', 'square',    0.0, 'time'),
    E('300m', '300 Metres',  '300m', 'sprint', 'hex',       0.5, 'time'),
    E('400m', '400 Metres',  '400m', 'sprint', 'diamond',   1.0, 'time'),

    E('60mH',  '60m Hurdles',  '60mH',  'hurdle', 'triangle', -1.0, 'time', { indoor: true }),
    E('100mH', '100m Hurdles', '100mH', 'hurdle', 'circle',   -0.5, 'time'),
    E('110mH', '110m Hurdles', '110mH', 'hurdle', 'circle',   -0.35, 'time'),
    E('300mH', '300m Hurdles', '300mH', 'hurdle', 'square',    0.35, 'time'),
    E('400mH', '400m Hurdles', '400mH', 'hurdle', 'diamond',   1.0, 'time'),

    E('500m',    '500 Metres',          '500m',   'distance', 'hex',     -1.0, 'time'),
    E('600m',    '600 Metres',          '600m',   'distance', 'tridown', -0.85, 'time'),
    E('800m',    '800 Metres',          '800m',   'distance', 'circle',  -0.6, 'time'),
    E('1000m',   '1000 Metres',         '1000m',  'distance', 'cross',   -0.42, 'time'),
    E('1500m',   '1500 Metres',         '1500m',  'distance', 'square',  -0.22, 'time'),
    E('mile',    'Mile',                'Mile',   'distance', 'hex',     -0.05, 'time'),
    E('2K',      '2000 Metres',         '2000m',  'distance', 'triangle', 0.1, 'time'),
    E('3K',      '3000 Metres',         '3000m',  'distance', 'star',     0.25, 'time'),
    E('2_mile',  'Two Miles',           '2 Mile', 'distance', 'tridown',  0.4, 'time'),
    E('5K',      '5000 Metres',         '5000m',  'distance', 'diamond',  0.6, 'time'),
    E('10K',     '10,000 Metres',       '10,000m','distance', 'circle',   0.8, 'time'),
    E('2000mSC', '2000m Steeplechase',  '2000mSC','distance', 'cross',    0.5, 'time'),
    E('3000mSC', '3000m Steeplechase',  '3000mSC','distance', 'square',   1.0, 'time'),

    E('half_marathon', 'Half Marathon', 'Half',     'road', 'circle',  -1.0, 'time', { prec: 1 }),
    E('marathon',      'Marathon',      'Marathon', 'road', 'square',   0.0, 'time', { prec: 1 }),
    E('100K',          '100 km',        '100km',    'road', 'diamond',  1.0, 'time', { prec: 1 }),

    E('PV', 'Pole Vault',  'PV', 'jump', 'circle',   -1.0, 'dist'),
    E('LJ', 'Long Jump',   'LJ', 'jump', 'square',   -0.33, 'dist'),
    E('TJ', 'Triple Jump', 'TJ', 'jump', 'diamond',   0.33, 'dist'),
    E('HJ', 'High Jump',   'HJ', 'jump', 'triangle',  1.0, 'dist'),

    E('SP', 'Shot Put',     'SP', 'throw', 'circle',   -1.0, 'dist'),
    E('DT', 'Discus Throw', 'DT', 'throw', 'square',   -0.33, 'dist'),
    E('HT', 'Hammer Throw', 'HT', 'throw', 'diamond',   0.33, 'dist'),
    E('JT', 'Javelin Throw','JT', 'throw', 'triangle',  1.0, 'dist'),

    E('decathlon',   'Decathlon',             'Dec',  'multi', 'star', 0.0, 'score'),
    E('heptathlon',  'Heptathlon',            'Hep',  'multi', 'star', 0.0, 'score'),
    E('indoor_hep',  'Heptathlon (indoor)',   'iHep', 'multi', 'hex',  1.0, 'score', { indoor: true }),
    E('indoor_pent', 'Pentathlon (indoor)',   'iPen', 'multi', 'hex',  1.0, 'score', { indoor: true }),

    E('4x1', '4×100m Relay', '4×100', 'relay', 'circle', -1.0, 'time'),
    E('4x2', '4×200m Relay', '4×200', 'relay', 'square',  0.0, 'time'),
    E('4x4', '4×400m Relay', '4×400', 'relay', 'hex',     1.0, 'time'),
  ];
  const EVENT_BY_KEY = new Map(EVENTS.map((e, i) => [e.key, Object.assign(e, { order: i })]));

  function eventMeta(key) {
    let e = EVENT_BY_KEY.get(key);
    if (!e) { // unknown event: neutral grey circle so nothing breaks
      e = E(key, key, key, 'multi', 'circle', 0, 'time', { order: 999, unknown: true });
      EVENT_BY_KEY.set(key, e);
    }
    return e;
  }

  /* ---------- Colour ---------- */
  function oklchToHex(L, C, H) {
    const h = H * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
    return '#' + rgb.map(x => {
      x = Math.max(0, Math.min(1, x));
      x = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(x * 255).toString(16).padStart(2, '0');
    }).join('');
  }
  const colorCache = new Map();
  function rampColor(fam, t) {
    const f = FAMILIES[fam], u = (Math.max(-1, Math.min(1, t)) + 1) / 2;
    const at = i => f.a[i] + (f.b[i] - f.a[i]) * u;
    return oklchToHex(at(0), at(1), at(2));
  }
  function eventColor(key) {
    if (colorCache.has(key)) return colorCache.get(key);
    const e = eventMeta(key);
    const c = EVENT_BY_KEY.has(key) && !e.unknown ? rampColor(e.fam, e.t) : '#8a8984';
    colorCache.set(key, c);
    return c;
  }
  function familyColor(fam) { return rampColor(fam, 0); }
  function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }

  /* ---------- Marker shapes (equal visual area to a circle of radius r) ---------- */
  function shapePoints(shape, cx, cy, r) {
    const poly = (n, R, rot) => Array.from({ length: n }, (_, i) => {
      const a = rot + i * 2 * Math.PI / n;
      return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    });
    switch (shape) {
      case 'square': { const s = r * 0.886; return [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]]; }
      case 'diamond': return poly(4, r * 1.253, -Math.PI / 2);
      case 'triangle': { const R = r * 1.555; return poly(3, R, -Math.PI / 2).map(([x, y]) => [x, y + R * 0.18]); }
      case 'tridown': { const R = r * 1.555; return poly(3, R, Math.PI / 2).map(([x, y]) => [x, y - R * 0.18]); }
      case 'hex': return poly(6, r * 1.1, 0);
      case 'cross': { // plus sign, equal area to the circle
        const R = r * 1.25, w = r * 0.4;
        return [[cx - w, cy - R], [cx + w, cy - R], [cx + w, cy - w], [cx + R, cy - w], [cx + R, cy + w], [cx + w, cy + w],
          [cx + w, cy + R], [cx - w, cy + R], [cx - w, cy + w], [cx - R, cy + w], [cx - R, cy - w], [cx - w, cy - w]];
      }
      case 'star': {
        const pts = [], R = r * 1.55, ri = R * 0.48;
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? ri : R;
          pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
        }
        return pts;
      }
      default: return null; // circle
    }
  }
  function traceShape(ctx, shape, cx, cy, r) {
    const pts = shapePoints(shape, cx, cy, r);
    ctx.beginPath();
    if (!pts) { ctx.arc(cx, cy, r, 0, Math.PI * 2); return; }
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function shapeSVG(shape, color, size, opts) {
    size = size || 14;
    const c = size / 2, r = size * 0.3;
    const pts = shapePoints(shape, c, c, r);
    const ring = opts && opts.ring ? ` stroke="${opts.ring}" stroke-width="1.5"` : '';
    const body = pts
      ? `<path d="M${pts.map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('L')}Z" fill="${color}"${ring}/>`
      : `<circle cx="${c}" cy="${c}" r="${r}" fill="${color}"${ring}/>`;
    return `<svg class="shape" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">${body}</svg>`;
  }
  function eventIcon(key, size, opts) { return shapeSVG(eventMeta(key).shape, eventColor(key), size, opts); }

  /* ---------- Scoring tables ---------- */
  function parseTables(csvText) {
    const tables = { m: {}, w: {} };
    const lines = csvText.trim().split(/\r?\n/);
    const head = lines[0].split(',').map(s => s.trim());
    const idx = k => head.indexOf(k);
    for (let i = 1; i < lines.length; i++) {
      const v = lines[i].split(',').map(s => s.trim());
      if (v.length < 5) continue;
      const sex = v[idx('sex')];
      tables[sex] = tables[sex] || {};
      tables[sex][v[idx('event')]] = {
        a: +v[idx('a')], b: +v[idx('b')], c: +v[idx('c')],
        time: v[idx('time')] === 'true', integer: v[idx('integer')] === 'true',
      };
    }
    return tables;
  }
  async function loadTables(url) {
    const res = await fetch(url || 'conversion.csv');
    if (!res.ok) throw new Error('Could not load scoring tables (' + res.status + ')');
    return parseTables(await res.text());
  }

  // Raw (unfloored) score; null when the mark is outside the table's useful side.
  function rawPoints(tbl, x) {
    if (!tbl || !isFinite(x) || x <= 0) return null;
    if (tbl.time ? x >= -tbl.b : x <= -tbl.b) return 0;
    return Math.max(0, tbl.a * (x + tbl.b) ** 2 + tbl.c);
  }
  function points(tbl, x) {
    const p = rawPoints(tbl, x);
    return p == null ? null : Math.floor(p + 1e-9);
  }
  // Mark needed to score at least `pts`, rounded to the event's precision the
  // way the official tables are: times rounded down, distances/scores up.
  function markFor(tbl, pts, prec) {
    if (!tbl || !isFinite(pts) || pts < 0) return null;
    const inside = (pts - tbl.c) / tbl.a;
    if (inside < 0) return tbl.time ? -tbl.b : -tbl.b;
    const root = Math.sqrt(inside);
    prec = prec || (tbl.integer ? 1 : 0.01);
    const k = Math.round(1 / prec);
    let x;
    if (tbl.time) {
      x = Math.floor((-tbl.b - root) * k + 1e-7) / k;
      while (points(tbl, x) < pts && x > 0) x = Math.round((x - prec) * k) / k;
    } else {
      x = Math.ceil((-tbl.b + root) * k - 1e-7) / k;
      while (points(tbl, x) < pts) x = Math.round((x + prec) * k) / k;
    }
    return x > 0 ? x : null;
  }

  /* ---------- Parsing & formatting marks ---------- */
  function parseTime(str) {
    str = String(str).trim().replace(/[hm]\s*/gi, ':').replace(/s$/i, '').replace(/,/g, '.');
    if (!str) return NaN;
    if (!/^[\d:.]+$/.test(str)) return NaN;
    const parts = str.split(':');
    if (parts.length > 3 || parts.some(p => p === '' )) return NaN;
    let s = 0;
    for (const p of parts) { const n = parseFloat(p); if (!isFinite(n)) return NaN; s = s * 60 + n; }
    return s;
  }
  // Field marks: metres ("4.75", "4,75 m") or feet-inches ("15-7", "15' 7.25\"", "15ft 7in", "15 7")
  function parseDistance(str) {
    const s = String(str).trim().toLowerCase().replace(/,/g, '.');
    if (!s) return { value: NaN };
    let m = s.match(/^(\d+(?:\.\d+)?)\s*m?$/);
    if (m) return { value: parseFloat(m[1]), imperial: false };
    m = s.match(/^(\d+)\s*(?:'|′|ft|feet|-|\s)\s*(\d+(?:\.\d+)?)?\s*(?:"|″|in|inches)?\s*$/);
    if (m) {
      const ft = parseInt(m[1], 10), inch = m[2] ? parseFloat(m[2]) : 0;
      if (inch >= 12) return { value: NaN };
      return { value: (ft * 12 + inch) * 0.0254, imperial: true };
    }
    m = s.match(/^(\d+(?:\.\d+)?)\s*(?:"|″|in)$/);
    if (m) return { value: parseFloat(m[1]) * 0.0254, imperial: true };
    return { value: NaN };
  }
  function parseMark(str, key) {
    const e = eventMeta(key);
    if (e.kind === 'time') return parseTime(str);
    if (e.kind === 'score') return parseFloat(String(str).replace(/[, ]/g, ''));
    return parseDistance(str).value;
  }

  function formatTime(sec, prec) {
    if (sec == null || !isFinite(sec)) return '—';
    const dec = prec >= 1 ? 0 : 2;
    const unit = dec ? 100 : 1;
    let n = Math.round(sec * unit);
    const frac = dec ? '.' + String(n % 100).padStart(2, '0') : '';
    let whole = Math.floor(n / unit);
    const h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
    if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${frac}`;
    if (m) return `${m}:${String(s).padStart(2, '0')}${frac}`;
    return `${s}${frac}`;
  }
  function formatMark(x, key) {
    const e = eventMeta(key);
    if (x == null || !isFinite(x)) return '—';
    if (e.kind === 'time') return formatTime(x, e.prec);
    if (e.kind === 'score') return Math.round(x).toLocaleString('en-US');
    return (Math.round(x * 100) / 100).toFixed(2);
  }
  function markUnit(key) {
    const k = eventMeta(key).kind;
    return k === 'dist' ? 'm' : k === 'score' ? 'pts' : '';
  }
  // Imperial, rounded down to the quarter inch (US convention)
  function feetInches(m) {
    if (m == null || !isFinite(m)) return '';
    const q = Math.floor(m / 0.0254 * 4 + 1e-6) / 4;
    const ft = Math.floor(q / 12), inch = q - ft * 12, whole = Math.floor(inch);
    const frac = ['', '¼', '½', '¾'][Math.round((inch - whole) * 4)];
    return `${ft}′ ${whole}${frac}″`;
  }
  function placeholderFor(key) {
    const e = eventMeta(key);
    if (e.kind === 'score') return 'e.g. 7000';
    if (e.kind === 'dist') return e.fam === 'throw' ? 'e.g. 45.20 or 148-3' : 'e.g. 4.75 or 15-7';
    const eg = { '60m': '7.05', '100m': '11.20', '200m': '22.80', '300m': '35.50', '400m': '49.80', '60mH': '8.40',
      '100mH': '14.20', '110mH': '15.10', '300mH': '40.20', '400mH': '55.00', '4x1': '42.50', '4x2': '1:29.00', '4x4': '3:20.00',
      half_marathon: '1:15:00', marathon: '2:45:00', '100K': '8:30:00' };
    return 'e.g. ' + (eg[key] || '4:05.30');
  }

  // Common hand-timing conversion (NCAA): +0.24s to 300m, +0.14s for 400-type events
  function handTimeAdjust(key) {
    const e = eventMeta(key);
    if (e.kind !== 'time' || !['sprint', 'hurdle', 'relay'].includes(e.fam)) return 0;
    return /400|4x4/.test(key) ? 0.14 : 0.24;
  }

  /* ---------- Misc ---------- */
  const fmtInt = n => (n == null || !isFinite(n)) ? '—' : Math.round(n).toLocaleString('en-US');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Text-mode helpers ---------- */
  const pad = (n, w) => String(Math.round(n)).padStart(w || 2, '0');
  const isoDate = d => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  // ASCII bar: segments [{n: fraction 0..1, color, ch}], remainder filled with ░
  function asciiBar(segs, width) {
    let used = 0, html = '';
    for (const s of segs) {
      const n = Math.max(0, Math.min(width - used, Math.round(s.n * width) - used));
      if (n) html += `<span style="color:${s.color}${s.opacity != null ? ';opacity:' + s.opacity : ''}">${s.ch.repeat(n)}</span>`;
      used += n;
    }
    if (width - used > 0) html += `<span class="ab-rest">${'·'.repeat(width - used)}</span>`;
    return `<span class="abar">${html}</span>`;
  }
  // Block sparkline ▁▂▃▄▅▆▇█ (bucketed to at most `max` characters, bucket = max value)
  function blockSpark(values, max, lo, hi) {
    const ch = '▁▂▃▄▅▆▇█';
    if (!values.length) return '';
    let v = values;
    if (max && v.length > max) {
      const out = [];
      for (let i = 0; i < max; i++) {
        const a = Math.floor(i * v.length / max), b = Math.max(a + 1, Math.floor((i + 1) * v.length / max));
        out.push(Math.max(...v.slice(a, b)));
      }
      v = out;
    }
    lo = lo != null ? lo : Math.min(...v); hi = hi != null ? hi : Math.max(...v);
    return v.map(x => ch[hi > lo ? Math.max(0, Math.min(7, Math.round((x - lo) / (hi - lo) * 7))) : 4]).join('');
  }

  /* ---------- Small UI helpers ---------- */
  // Segmented control: <div class="seg"><button data-v="a">A</button>…</div>
  function initSeg(seg, value, onChange) {
    let thumb = seg.querySelector('.seg-thumb');
    if (!thumb) { thumb = document.createElement('span'); thumb.className = 'seg-thumb'; seg.prepend(thumb); }
    const btns = () => [...seg.querySelectorAll('button[data-v]')];
    const place = () => {
      const on = btns().find(b => b.getAttribute('aria-pressed') === 'true');
      if (!on || !on.offsetWidth) { thumb.style.width = '0'; return; }
      thumb.style.width = on.offsetWidth + 'px';
      thumb.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    const set = (v, fire) => {
      btns().forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
      place();
      if (fire && onChange) onChange(v);
    };
    seg.addEventListener('click', e => {
      const b = e.target.closest('button[data-v]');
      if (b && b.getAttribute('aria-pressed') !== 'true') set(b.dataset.v, true);
    });
    if (window.ResizeObserver) new ResizeObserver(place).observe(seg);
    set(value, false);
    return { set: v => set(v, false), place };
  }
  let toastTimer;
  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode */ } },
  };

  window.Track = {
    FAMILIES, FAMILY_ORDER, EVENTS, eventMeta, eventColor, familyColor, hexToRgba,
    shapePoints, traceShape, shapeSVG, eventIcon,
    parseTables, loadTables, rawPoints, points, markFor,
    parseTime, parseDistance, parseMark, formatTime, formatMark, markUnit, feetInches, placeholderFor,
    handTimeAdjust, fmtInt, esc, initSeg, toast, store, pad, isoDate, asciiBar, blockSpark,
  };
})();
