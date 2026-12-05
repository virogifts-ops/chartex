// draw.js — drawing layer over the price chart. Points are stored as {t, p}
// (time and price), so drawings stay put when the timeframe or screen changes.

const Draw = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const KEY = 'chartex-drawings';
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

  let c, svg, onTool;
  let times = [];
  let bars = [];        // the candles on the chart, for snapping
  let magnet = true;
  try { magnet = localStorage.getItem('chartex-magnet') !== 'off'; } catch { /* storage unavailable */ }
  let symbol = '';
  let tool = null;      // null | 'hline' | 'trend' | 'fib' | 'free' | 'move'
  let draft = null;     // drawing being created
  let drag = null;      // drawing being moved
  const history = {};   // symbol -> earlier snapshots, for undo
  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage unavailable */ }

  const list = () => store[symbol] || [];
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage unavailable */ }
  };
  function remember(snapshot = copy(list())) {
    (history[symbol] ||= []).push(snapshot);
    if (history[symbol].length > 50) history[symbol].shift();
  }

  // ---------- Time and price <-> pixels ----------
  const series = () => (c.type === 'candles' ? c.candles : c.line);
  const ready = () => times.length > 1;

  function axis() {
    const scale = c.chart.timeScale();
    const x0 = scale.logicalToCoordinate(0);
    const x1 = scale.logicalToCoordinate(1);
    return x0 === null || x1 === null || x1 === x0 ? null : { x0, step: x1 - x0 };
  }

  // Index of the candle pair used to interpolate (or extrapolate) from.
  function segment(test) {
    let lo = 0, hi = times.length - 2;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (test(mid)) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  function toXY(point) {
    const a = axis();
    const y = series().priceToCoordinate(point.p);
    if (!a || y === null) return null;
    const i = segment((m) => times[m] <= point.t);
    const logical = i + (point.t - times[i]) / (times[i + 1] - times[i]);
    return { x: a.x0 + logical * a.step, y };
  }

  function fromXY(x, y) {
    const a = axis();
    const p = series().coordinateToPrice(y);
    if (!a || p === null) return null;
    const logical = (x - a.x0) / a.step;
    const i = Math.max(0, Math.min(times.length - 2, Math.floor(logical)));
    return { t: times[i] + (logical - i) * (times[i + 1] - times[i]), p };
  }

  // ---------- Magnet ----------
  const REACH = 18; // pixels

  // The nearest candle price to a screen position, or null if none is close.
  function nearest(x, y) {
    const a = axis();
    if (!magnet || !a) return null;
    const centre = Math.round((x - a.x0) / a.step);
    const span = Math.ceil(REACH / Math.abs(a.step));
    const keys = c.type === 'candles' ? ['open', 'high', 'low', 'close'] : ['close']; // only what's visible
    let best = null;
    for (let i = Math.max(0, centre - span); i <= Math.min(bars.length - 1, centre + span); i++) {
      for (const key of keys) {
        const py = series().priceToCoordinate(bars[i][key]);
        if (py === null) continue;
        const px = a.x0 + i * a.step;
        const distance = Math.hypot(px - x, py - y);
        if (distance <= REACH && (!best || distance < best.distance)) {
          best = { distance, dx: px - x, dy: py - y, point: { t: times[i], p: bars[i][key] } };
        }
      }
    }
    return best;
  }

  const snapped = (x, y) => nearest(x, y)?.point || fromXY(x, y);

  function setMagnet(on) {
    magnet = on;
    try { localStorage.setItem('chartex-magnet', on ? 'on' : 'off'); } catch { /* storage unavailable */ }
  }

  // ---------- Rendering ----------
  function el(name, attrs, text) {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text) node.textContent = text;
    svg.append(node);
  }

  function shape(d, width) {
    const pts = d.points.map(toXY);
    if (pts.some((p) => !p)) return;
    const [a, b] = pts;
    if (d.type === 'hline') {
      el('line', { x1: 0, x2: width, y1: a.y, y2: a.y, stroke: '#d9ad6c' });
      el('text', { x: 4, y: a.y - 4, fill: '#d9ad6c' }, String(+d.points[0].p.toPrecision(6)));
    } else if (d.type === 'trend' && b) {
      el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#7e9ce6' });
    } else if (d.type === 'fib' && b) {
      const left = Math.min(a.x, b.x);
      for (const level of FIB) {
        // 0% sits at the second point (end of the move), 100% at the first.
        const price = d.points[1].p + (d.points[0].p - d.points[1].p) * level;
        const y = series().priceToCoordinate(price);
        el('line', { x1: left, x2: width, y1: y, y2: y, stroke: '#a592e0', 'stroke-opacity': 0.7 });
        el('text', { x: left + 4, y: y - 3, fill: '#a592e0' }, `${(level * 100).toFixed(1)}%`);
      }
      el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#a592e0', 'stroke-dasharray': '4 4' });
    } else if (d.type === 'free') {
      el('polyline', { points: pts.map((p) => `${p.x},${p.y}`).join(' '), stroke: '#dcdef2', fill: 'none' });
    }
    // Handles show what can be dragged.
    if (tool === 'move' || d === draft) {
      const handles = d.type === 'free' ? [a] : pts;
      handles.forEach((p) => el('circle', { cx: d.type === 'hline' ? width / 2 : p.x, cy: p.y, r: 6, fill: '#14162b', stroke: '#a9d676' }));
    }
  }

  function render() {
    svg.replaceChildren();
    if (!ready()) return;
    // Measured from the container: the library's timeScale().width() is 0 when the time axis is hidden.
    const width = svg.parentElement.clientWidth - c.chart.priceScale('right').width();
    svg.style.width = `${width}px`; // keeps drawings off the price axis
    list().forEach((d) => shape(d, width));
    if (draft) shape(draft, width);
  }

  // The chart updates its scales on the next frame, so draw after that.
  const refresh = () => requestAnimationFrame(() => requestAnimationFrame(render));

  // ---------- Pointer handling ----------
  const local = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }

  // Finds the drawing under a finger. handle = index of one end point, or null for the whole shape.
  function hit(pos) {
    for (let i = list().length - 1; i >= 0; i--) {
      const d = list()[i];
      const pts = d.points.map(toXY);
      if (pts.some((p) => !p)) continue;
      if (d.type === 'hline') {
        if (Math.abs(pos.y - pts[0].y) < 18) return { i, handle: null };
        continue;
      }
      if (d.type !== 'free') {
        const handle = pts.findIndex((p) => Math.hypot(pos.x - p.x, pos.y - p.y) < 20);
        if (handle >= 0) return { i, handle };
      }
      if (d.type === 'fib') {
        const onLevel = FIB.some((level) => {
          const y = series().priceToCoordinate(d.points[1].p + (d.points[0].p - d.points[1].p) * level);
          return Math.abs(pos.y - y) < 10 && pos.x >= Math.min(pts[0].x, pts[1].x);
        });
        if (onLevel) return { i, handle: null };
      }
      if (pts.some((p, k) => k > 0 && distToSegment(pos, pts[k - 1], p) < 16)) return { i, handle: null };
    }
    return null;
  }

  function commit(drawing) {
    remember();
    store[symbol] = [...list(), drawing];
    persist();
  }

  function down(e) {
    if (!tool || !ready() || !e.isPrimary) return;
    const pos = local(e);
    const point = tool === 'free' ? fromXY(pos.x, pos.y) : snapped(pos.x, pos.y);
    if (!point) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);

    if (tool === 'hline') {
      commit({ type: 'hline', points: [point] });
    } else if (tool === 'free') {
      draft = { type: 'free', points: [point] };
    } else if (tool === 'trend' || tool === 'fib') {
      // Two taps: start, then end.
      if (!draft) {
        draft = { type: tool, points: [point] };
        onTool(tool, 'Now tap the end point.');
      } else {
        commit({ type: tool, points: [draft.points[0], point] });
        draft = null;
        onTool(tool);
      }
    } else if (tool === 'move') {
      const found = hit(pos);
      if (found) drag = { ...found, start: pos, before: copy(list()), moved: false };
    }
    render();
  }

  function move(e) {
    if (!e.isPrimary) return;
    const pos = local(e);
    if (draft?.type === 'free' && e.buttons) {
      const point = fromXY(pos.x, pos.y);
      if (point) draft.points.push(point);
      render();
    } else if (drag) {
      const dx = pos.x - drag.start.x, dy = pos.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      const original = drag.before[drag.i];
      const moving = (k) => drag.handle === null || k === drag.handle;
      const targets = original.points.map((point) => {
        const xy = toXY(point);
        return { x: xy.x + dx, y: xy.y + dy };
      });
      // When a whole line moves, its closest end snaps and the rest follows by the same amount.
      const snap = original.type === 'free' ? null : targets
        .filter((_, k) => moving(k))
        // A horizontal line has no meaningful x, so it snaps near the finger.
        .map((t) => nearest(original.type === 'hline' ? pos.x : t.x, t.y))
        .filter(Boolean)
        .sort((a, b) => a.distance - b.distance)[0];
      const points = original.points.map((point, k) => {
        if (!moving(k)) return point;
        return fromXY(targets[k].x + (snap?.dx || 0), targets[k].y + (snap?.dy || 0));
      });
      if (points.every(Boolean)) list()[drag.i] = { ...original, points };
      render();
    }
  }

  function up() {
    if (draft?.type === 'free') {
      if (draft.points.length > 1) commit(draft);
      draft = null;
    }
    if (drag?.moved) {
      remember(drag.before);
      persist();
    }
    drag = null;
    render();
  }

  // ---------- Public ----------
  const HINTS = {
    hline: 'Tap the chart to place a horizontal line.',
    trend: 'Tap the start point.',
    fib: 'Tap where the move starts, then where it ends.',
    free: 'Draw with your finger.',
    move: 'Drag a line, or one of its end points.',
  };

  function setTool(next) {
    tool = next === tool ? null : next;
    draft = null;
    drag = null;
    svg.classList.toggle('drawing', Boolean(tool));
    onTool(tool, HINTS[tool]);
    render();
  }

  function setContext(nextSymbol, candles) {
    if (nextSymbol !== symbol) {
      symbol = nextSymbol;
      draft = null;
      drag = null;
    }
    times = candles.map((x) => x.time);
    bars = candles;
    refresh();
  }

  function undo() {
    if (draft) draft = null;
    else if (history[symbol]?.length) {
      store[symbol] = history[symbol].pop();
      persist();
    }
    render();
  }

  function clear() {
    draft = null;
    if (list().length) {
      remember();
      store[symbol] = [];
      persist();
    }
    render();
  }

  function init(chart, element, toolChanged) {
    c = chart;
    svg = element;
    onTool = (t, hint) => toolChanged(t, hint || HINTS[t] || '');
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    new ResizeObserver(refresh).observe(svg.parentElement);
    // Swiping, zooming and stretching an axis all move the drawings, so watch for it.
    let last = '';
    (function watch() {
      if (ready() && list().length) {
        const a = axis();
        const p = list()[0].points[0].p;
        const now = `${a?.x0},${a?.step},${series().priceToCoordinate(p)},${series().priceToCoordinate(p * 1.01)}`;
        if (now !== last) {
          last = now;
          render();
        }
      }
      requestAnimationFrame(watch);
    })();
  }

  return { init, setTool, setContext, refresh, undo, clear, setMagnet, isMagnet: () => magnet };
})();
