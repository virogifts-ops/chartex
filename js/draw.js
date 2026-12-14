// draw.js — drawing layer over the price chart. Points are stored as {t, p}
// (time and price), so drawings stay put when the timeframe or screen changes.

const Draw = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const KEY = 'chartex-drawings';
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618];

  let c, svg, onTool;
  let times = [];
  let bars = [];        // the candles on the chart, for snapping
  let magnet = true;
  try { magnet = localStorage.getItem('chartex-magnet') !== 'off'; } catch { /* storage unavailable */ }
  let symbol = '';
  let tool = null;      // null, 'move' or a drawing type
  let draft = null;     // drawing being created
  let drag = null;      // drawing being moved
  let selected = -1;    // selected drawing for individual deletion
  let selectedAt = null;
  let editor = null;   // options bar for the selected drawing
  let preview = null;  // where the next point would go, following the pointer
  let zones = [];       // fair value gaps to show
  let marks = { levels: [], divergences: [] }; // support and resistance, divergence
  let patterns = [];    // harmonic patterns to show; found, not drawn by hand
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
  const series = () => ({ candles: c.candles, heikin: c.candles, bars: c.bars, area: c.area }[c.type] || c.line);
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
  const REACH = 12; // pixels; keep magnet precise around crowded candles

  // Snap to the closest visible price on the candle under the pointer.
  // Do not search neighbouring candles: their OHLC values can be only a few
  // pixels away and used to steal the snap from the candle the user targeted.
  function nearest(x, y) {
    const a = axis();
    if (!magnet || !a || !bars.length || !Number.isFinite(a.step) || !a.step) return null;
    const i = Math.max(0, Math.min(bars.length - 1, Math.round((x - a.x0) / a.step)));
    const px = a.x0 + i * a.step;
    const xDistance = Math.abs(px - x);
    if (xDistance > REACH) return null;
    const keys = ['candles', 'heikin', 'bars'].includes(c.type) ? ['open', 'high', 'low', 'close'] : ['close'];
    let best = null;
    for (const key of keys) {
      const price = bars[i]?.[key];
      if (!Number.isFinite(price)) continue;
      const py = series().priceToCoordinate(price);
      if (py === null) continue;
      const yDistance = Math.abs(py - y);
      // Vertical proximity decides which price level was intended; horizontal
      // distance is only a small tie-breaker when OHLC levels overlap.
      const score = yDistance + xDistance * 0.15;
      if (yDistance <= REACH && (!best || score < best.score)) {
        best = { score, distance: Math.hypot(xDistance, yDistance), dx: px - x, dy: py - y, point: { t: times[i], p: price } };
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
    // Make visible strokes/fills selectable while leaving empty chart space
    // transparent to the underlying chart's pan/zoom interactions.
    node.setAttribute('pointer-events', 'visiblePainted');
    if (text) node.textContent = text;
    svg.append(node);
  }

  // How many taps each two-or-more point drawing needs.
  const NEED = { fixedProfile: 2, trend: 2, ray: 2, extended: 2, arrow: 2, rect: 2, ellipse: 2, triangle: 3, long: 3, short: 3, fib: 2, measure: 2, channel: 3, pitchfork: 3, fibExt: 3 };
  const HOTKEYS = { KeyT: 'trend', KeyH: 'hline', KeyV: 'vline', KeyF: 'fib', KeyR: 'rect', KeyC: 'channel' };
  const COLOURS = { hray: '#d9ad6c', vray: '#d9ad6c', hline: '#d9ad6c', vline: '#d9ad6c', rect: '#6fc3c9', ellipse: '#6fc3c9', triangle: '#6fc3c9', channel: '#6fc3c9', fixedProfile: '#6fc3c9', anchoredVwap: '#f2c66d', fib: '#a592e0', fibExt: '#a592e0', pitchfork: '#e39a6f', free: '#dcdef2', text: '#dcdef2' };
  const FAR = 100; // how many segment lengths a ray runs on for

  const along = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  // The straight pieces of a drawing, used both to draw it and to find it under a finger.
  function segments(d, pts, width) {
    const [a, b, third] = pts;
    const height = svg.clientHeight;
    if (d.type === 'anchoredVwap') return [];
    if (d.type === 'hline') return [[{ x: 0, y: a.y }, { x: width, y: a.y }]];
    if (d.type === 'vline') return [[{ x: a.x, y: 0 }, { x: a.x, y: height }]];
    if (d.type === 'hray') return [[a, { x: width, y: a.y }]];
    if (d.type === 'vray') return [[a, { x: a.x, y: height }]];
    if (!b) return [];
    if (d.type === 'ray') return [[a, along(a, b, FAR)]];
    if (d.type === 'extended') return [[along(a, b, -FAR), along(a, b, FAR)]];
    if (d.type === 'ellipse' && b) {
      const cx=(a.x+b.x)/2, cy=(a.y+b.y)/2, rx=Math.abs(b.x-a.x)/2, ry=Math.abs(b.y-a.y)/2;
      const ring=Array.from({length:48},(_,i)=>({x:cx+rx*Math.cos(i*Math.PI/24),y:cy+ry*Math.sin(i*Math.PI/24)}));
      return ring.map((p,i)=>[p,ring[(i+1)%ring.length]]);
    }
    if (d.type === 'triangle' && b && third) return [[a,b],[b,third],[third,a]];
    if ((d.type === 'long' || d.type === 'short') && third) return [[a,{x:third.x,y:a.y}],[{x:third.x,y:a.y},third],[third,{x:a.x,y:third.y}],[{x:a.x,y:third.y},a],[a,{x:third.x,y:third.y}]];
    if (d.type === 'rect' || d.type === 'measure') {
      const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
      return corners.map((p, i) => [p, corners[(i + 1) % 4]]);
    }
    if (d.type === 'channel') {
      if (!third) return [[a, b]];
      // The second line is parallel, passing through the third point.
      const dy = b.x === a.x ? 0 : third.y - along(a, b, (third.x - a.x) / (b.x - a.x)).y;
      return [[a, b], [{ x: a.x, y: a.y + dy }, { x: b.x, y: b.y + dy }]];
    }
    if (d.type === 'pitchfork') {
      if (!third) return [[a, b]];
      // The median runs from the first point through the middle of the other two;
      // the outer prongs run parallel to it through those two points.
      const middle = along(b, third, 0.5);
      const run = { x: middle.x - a.x, y: middle.y - a.y };
      const prong = (p) => [p, { x: p.x + run.x * FAR, y: p.y + run.y * FAR }];
      return [prong(a), prong(b), prong(third), [b, third]];
    }
    if (d.type === 'fibExt') {
      if (!third) return [[a, b]];
      return [[a, b], [b, third], ...shownLevels(d).map(({ value }) => {
        const y = series().priceToCoordinate(extensionPrice(d, value));
        const xs = [a.x, b.x, third.x];
        return [{ x: Math.min(...xs), y }, { x: Math.max(...xs), y }];
      })];
    }
    if (d.type === 'free') return pts.slice(1).map((p, i) => [pts[i], p]);
    return [[a, b]]; // trend, arrow, fib
  }

  // Where a move of the first two points, repeated from the third, reaches at each ratio.
  const EXTENSIONS = [0.618, 1, 1.272, 1.618, 2, 2.618];
  // Each Fibonacci line has its own ratio, colour and visibility, which the settings dialog edits.
  const FIB_COLOURS = { 0: '#787b86', 0.236: '#f23645', 0.382: '#ff9800', 0.5: '#4caf50', 0.618: '#089981', 0.786: '#00bcd4', 1: '#787b86', 1.272: '#9c27b0', 1.618: '#2962ff', 2: '#e91e63', 2.618: '#f23645' };
  const levelsFor = (d) => d.levels || (d.type === 'fibExt' ? EXTENSIONS : FIB).map((value) => ({ value, color: FIB_COLOURS[value] || '#a592e0', show: true }));
  const shownLevels = (d) => levelsFor(d).filter((l) => l.show && Number.isFinite(l.value));
  // The colour picker still recolours every line until the lines have been set one by one.
  const levelColour = (d, l) => (d.color && d.color !== COLOURS[d.type] && !d.levels ? d.color : l.color);
  const extensionPrice = (d, level) => d.points[2].p + (d.points[1].p - d.points[0].p) * level;

  const fibY = (d, level) => series().priceToCoordinate(d.points[1].p + (d.points[0].p - d.points[1].p) * level);

  // Volume by price across the chosen candles, with the point of control (most volume)
  // and the value area (the prices holding most of it) marked.
  function fixedProfile(d, a, b, stroke, width) {
    const [from, to] = [Math.min(d.points[0].t, d.points[1].t), Math.max(d.points[0].t, d.points[1].t)];
    const first = Math.max(0, times.findIndex((t) => t >= from));
    const endIndex = times.findIndex((t) => t >= to);
    const last = Math.max(first, endIndex < 0 ? times.length - 1 : endIndex);
    const selectedBars = bars.slice(first, last + 1);
    if (!selectedBars.length) return;
    const low = Math.min(...selectedBars.map((x) => x.low)), high = Math.max(...selectedBars.map((x) => x.high));
    const count = Math.max(8, Math.min(120, Number(d.rows) || 28));
    const share = Math.max(0.3, Math.min(0.95, (Number(d.valueArea) || 70) / 100));
    const span = Math.max(high - low, Number.EPSILON);
    const bins = Array(count).fill(0);
    for (const bar of selectedBars) {
      const lo = Math.max(0, Math.min(count - 1, Math.floor(((bar.low - low) / span) * count)));
      const hi = Math.max(0, Math.min(count - 1, Math.floor(((bar.high - low) / span) * count)));
      for (let k = lo; k <= hi; k++) bins[k] += (Number(bar.volume) || 0) / (hi - lo + 1);
    }
    const max = Math.max(...bins, 1);
    const { poc, lower, upper } = Indicators.valueArea(bins, share);
    const y = (price) => series().priceToCoordinate(price);
    const edge = (k) => low + (k / count) * span;
    const x0 = Math.min(a.x, b.x), maxWidth = Math.max(20, Math.min(140, Math.abs(b.x - a.x)));
    const pocColour = d.pocColor || '#f2c66d', areaColour = d.areaColor || '#6fc3c9';
    const top = y(edge(upper + 1)), bottom = y(edge(lower));
    if (top !== null && bottom !== null) {
      el('rect', { x: x0, y: Math.min(top, bottom), width: Math.max(0, Math.abs(b.x - a.x)), height: Math.abs(bottom - top), fill: areaColour, 'fill-opacity': 0.07, stroke: 'none' });
    }
    bins.forEach((v, k) => {
      const p1 = y(edge(k)), p2 = y(edge(k + 1));
      if (p1 === null || p2 === null) return;
      const inside = k >= lower && k <= upper;
      el('rect', { x: x0, y: Math.min(p1, p2), width: (maxWidth * v) / max, height: Math.max(1, Math.abs(p2 - p1) - 0.5), fill: k === poc ? pocColour : inside ? stroke : areaColour, 'fill-opacity': k === poc ? 0.85 : inside ? 0.5 : 0.22, stroke: 'none' });
    });
    // Lines run on to the right edge so the levels can be traced across the chart.
    const mark = (price, colour, name, dash) => {
      const py = y(price);
      if (py === null) return;
      el('line', { x1: x0, x2: Math.max(width, x0), y1: py, y2: py, stroke: colour, 'stroke-width': 1.2, 'stroke-opacity': 0.9, ...(dash ? { 'stroke-dasharray': dash } : {}) });
      el('text', { x: Math.max(x0 + 4, width - 100), y: py - 3, fill: colour, 'font-size': 10 }, `${name} ${+price.toPrecision(6)}`);
    };
    if (d.showLevels !== false) {
      mark(edge(upper + 1), areaColour, 'VAH', '5 4');
      mark(edge(lower), areaColour, 'VAL', '5 4');
      mark(edge(poc + 0.5), pocColour, 'POC');
    }
  }

  function shape(d, width) {
    const pts = d.points.map(toXY);
    if (pts.some((p) => !p)) return;
    const [a, b] = pts;
    const stroke = d.color || COLOURS[d.type] || '#7e9ce6';
    const weight = Number(d.width) || 2;
    const dash = d.lineStyle === 'dashed' ? '7 5' : d.lineStyle === 'dotted' ? '2 5' : undefined;
    const line = (p, q, extra) => el('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, stroke, 'stroke-width': weight, 'stroke-linecap':'round', 'stroke-linejoin':'round', ...(dash ? {'stroke-dasharray':dash} : {}), ...extra });

    if (d.type === 'anchoredVwap') {
      const start = times.findIndex((t) => t >= d.points[0].t);
      if (start >= 0) {
        let pv = 0, volume = 0;
        const path = [];
        for (let i = start; i < bars.length; i++) {
          const bar = bars[i], v = Number(bar.volume) || 0;
          pv += ((bar.high + bar.low + bar.close) / 3) * v;
          volume += v;
          const value = volume ? pv / volume : (bar.high + bar.low + bar.close) / 3;
          const x = axis()?.x0 + i * (axis()?.step || 0), y = series().priceToCoordinate(value);
          if (Number.isFinite(x) && y !== null) path.push({x,y});
        }
        if (path.length > 1) el('polyline',{points:path.map(p=>`${p.x},${p.y}`).join(' '),stroke, 'stroke-width':weight, fill:'none'});
        const anchor = toXY(d.points[0]);
        if (anchor) el('circle',{cx:anchor.x,cy:anchor.y,r:4,fill:stroke});
      }
    } else if (d.type === 'fixedProfile' && b) {
      fixedProfile(d, a, b, stroke, width);
    } else if (d.type === 'text') {
      el('text', { x: a.x, y: a.y, fill: stroke, 'font-size': 13 }, d.text);
    } else if (d.type === 'free') {
      el('polyline', { points: pts.map((p) => `${p.x},${p.y}`).join(' '), stroke, 'stroke-width': weight, 'stroke-linecap':'round', 'stroke-linejoin':'round', ...(dash ? {'stroke-dasharray':dash} : {}), fill: 'none' });
    } else if (d.type === 'fib' && b) {
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      // 0% sits at the second point (end of the move), 100% at the first.
      const levels = shownLevels(d).sort((x, y) => x.value - y.value);
      const rows = levels.map((l) => ({ l, y: fibY(d, l.value), colour: levelColour(d, l) }));
      if (d.bands !== false) {
        for (let k = 1; k < rows.length; k++) {
          el('rect', { x: left, y: Math.min(rows[k - 1].y, rows[k].y), width: Math.max(0, right - left), height: Math.abs(rows[k].y - rows[k - 1].y), fill: rows[k].colour, 'fill-opacity': 0.07, stroke: 'none' });
        }
      }
      for (const { l, y, colour } of rows) {
        el('line', { x1: left, x2: right, y1: y, y2: y, stroke: colour, 'stroke-width': weight, 'stroke-opacity': 0.85 });
        const price = d.points[1].p + (d.points[0].p - d.points[1].p) * l.value;
        el('text', { x: left + 4, y: y - 3, fill: colour }, `${+l.value.toFixed(3)} (${+price.toPrecision(6)})`);
      }
      line(a, b, { 'stroke-dasharray': '4 4' });
    } else if (d.type === 'fibExt' && b) {
      const levels = shownLevels(d);
      segments(d, pts, width).forEach(([p, q], i) => {
        if (i < 2) return line(p, q, { 'stroke-dasharray': '4 4' });
        const colour = levelColour(d, levels[i - 2]);
        el('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, stroke: colour, 'stroke-width': weight, 'stroke-opacity': 0.85 });
        el('text', { x: p.x + 4, y: p.y - 3, fill: colour }, `${+levels[i - 2].value.toFixed(3)} · ${+extensionPrice(d, levels[i - 2].value).toPrecision(6)}`);
      });
    } else if (d.type === 'ellipse' && b) {
      el('ellipse',{cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,rx:Math.abs(b.x-a.x)/2,ry:Math.abs(b.y-a.y)/2,fill:stroke,'fill-opacity':d.fillOpacity??0.12,stroke,'stroke-width':weight,...(dash?{'stroke-dasharray':dash}:{})});
    } else if (d.type === 'triangle' && b && pts[2]) {
      el('polygon',{points:pts.slice(0,3).map(p=>`${p.x},${p.y}`).join(' '),fill:stroke,'fill-opacity':d.fillOpacity??0.12,stroke,'stroke-width':weight,...(dash?{'stroke-dasharray':dash}:{})});
    } else if ((d.type === 'long' || d.type === 'short') && b && pts[2]) {
      const entry=d.points[0].p, stop=d.points[1].p, target=d.points[2].p;
      const reward=d.type==='long'?'#a9d676':'#e57b86';
      const risk=d.type==='long'?'#e57b86':'#a9d676';
      const left=Math.min(a.x,pts[2].x), right=Math.max(a.x,pts[2].x);
      const entryY=a.y, stopY=pts[1].y, targetY=pts[2].y;
      el('rect',{x:left,y:Math.min(entryY,targetY),width:right-left,height:Math.abs(entryY-targetY),fill:reward,'fill-opacity':0.17,stroke:reward,'stroke-width':1});
      el('rect',{x:left,y:Math.min(entryY,stopY),width:right-left,height:Math.abs(entryY-stopY),fill:risk,'fill-opacity':0.17,stroke:risk,'stroke-width':1});
      const riskSize=Math.abs(entry-stop), rewardSize=Math.abs(target-entry);
      const rr=riskSize>0?(rewardSize/riskSize).toFixed(2):'—';
      el('line',{x1:left,y1:entryY,x2:right,y2:entryY,stroke,'stroke-width':weight,'stroke-dasharray':'4 3'});
      el('text',{x:left+5,y:Math.min(entryY,targetY,stopY)-5,fill:stroke,'font-size':11},`${d.type==='long'?'Long':'Short'} · R:R ${rr}:1`);

    } else if (d.type === 'measure' && b) {
      const [from, to] = d.points;
      const priceDelta = to.p - from.p;
      const pct = from.p ? (priceDelta / from.p) * 100 : 0;
      const timeDelta = Math.abs(Number(to.t) - Number(from.t));
      const timeLabel = timeDelta >= 86400 ? (timeDelta / 86400).toFixed(1) + ' days' : timeDelta >= 3600 ? (timeDelta / 3600).toFixed(1) + ' hrs' : (timeDelta / 60).toFixed(0) + ' min';
      const label = `${priceDelta >= 0 ? '+' : ''}${priceDelta.toFixed(4)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${timeLabel}`;
      const corners = [a, {x:b.x,y:a.y}, b, {x:a.x,y:b.y}];
      corners.forEach((p,k)=>line(p,corners[(k+1)%4],{'stroke-opacity':0.8}));
      const mx=(a.x+b.x)/2, my=(a.y+b.y)/2;
      el('rect',{x:mx-78,y:my-13,width:156,height:26,rx:6,fill:'#14162b',stroke, 'stroke-width':1});
      el('text',{x:mx,y:my+4,fill:'#fff','font-size':10,'text-anchor':'middle'},label);
    } else if (d.type === 'rect' && b) {
      const [from, to] = d.points;
      const colour = d.type === 'rect' ? stroke : to.p >= from.p ? '#a9d676' : '#e57b86';
      el('rect', { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y), fill: colour, 'fill-opacity': d.fillOpacity ?? 0.12, stroke: colour, 'stroke-width': weight, ...(dash ? {'stroke-dasharray':dash} : {}) });
      if (d.type === 'measure') {
        const scale = axis();
        const count = Math.round((b.x - a.x) / scale.step);
        const change = to.p - from.p;
        const percent = from.p ? ` (${(change / from.p * 100).toFixed(2)}%)` : '';
        el('text', { x: Math.min(a.x, b.x) + 4, y: Math.min(a.y, b.y) - 4, fill: colour, 'font-size': 11 }, `${change >= 0 ? '+' : ''}${+change.toPrecision(5)}${percent} · ${Math.abs(count)} bars`);
      }
    } else {
      segments(d, pts, width).forEach(([p, q]) => line(p, q));
      if (d.type === 'hline' || d.type === 'hray') el('text', { x: Math.min(a.x + 4, width - 75), y: a.y - 4, fill: stroke }, String(+d.points[0].p.toPrecision(6)));
      if (d.type === 'arrow' && b) {
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        for (const side of [-1, 1]) {
          line(b, { x: b.x - 10 * Math.cos(angle + side * 0.45), y: b.y - 10 * Math.sin(angle + side * 0.45) });
        }
      }
    }
    // Handles show what can be dragged.
    if (d === list()[selected] || d === draft) {
      const handles = d.type === 'hline' ? [{x:width/2,y:a.y}] : d.type === 'vline' ? [{x:a.x,y:svg.clientHeight/2}] : d.type === 'free' ? [pts[0],pts[pts.length-1]] : pts;
      handles.forEach((p) => el('circle', {
        cx: p.x, cy: p.y, r: 6, fill: '#14162b', stroke: '#a9d676', 'stroke-width': 1.8,
      }));
    }
  }

  const QUIET = 'pointer-events:none';

  // A harmonic pattern: its legs, point letters, reversal zone, targets and failure level.
  // Labels already on the chart this redraw, so later ones can step aside rather than overlap.
  let taken = [];

  // Writes a label, nudging it up or down until it no longer sits on another label.
  function label(x, y, content, fill, size = 11, extra = {}) {
    const w = String(content).length * size * 0.6, h = size + 1;
    const clash = (top) => taken.some((b) => x < b.x + b.w && x + w > b.x && top < b.y + b.h && top + h > b.y);
    let at = y;
    for (const step of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5]) {
      at = y + step * h;
      if (!clash(at - size)) break;
    }
    taken.push({ x, y: at - size, w, h });
    el('text', { style: QUIET, x, y: at, fill, 'font-size': size, ...extra }, content);
  }

  function harmonic(pattern, width) {
    const pts = pattern.points.map(toXY);
    if (pts.some((p) => !p)) return;
    const colour = pattern.colour || (pattern.bullish ? '#a9d676' : '#e57b86');
    const priceY = (price) => series().priceToCoordinate(price);
    const text = (x, y, content, fill = colour, size = 11) => label(x, y, content, fill, size);
    if (pattern.zone) {
      const [low, high] = pattern.zone.map(priceY);
      const left = pts[pattern.forming ? pts.length - 1 : pts.length - 2].x;
      const right = pattern.forming ? width : Math.min(width, pts.at(-1).x + 24);
      if (low !== null && high !== null && right > left) {
        el('rect', { style: QUIET, x: left, y: Math.min(low, high), width: right - left, height: Math.max(2, Math.abs(low - high)), fill: colour, 'fill-opacity': 0.16 });
      }
    }
    el('polyline', { style: QUIET, points: pts.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none', stroke: colour, 'stroke-dasharray': pattern.forming ? '5 4' : 'none' });
    // Show the unfinished final leg as a dashed forecast, distinct from confirmed pivots.
    if (pattern.forming && pts.length && pattern.projection?.price > 0) {
      const y = priceY(pattern.projection.price);
      const start = pts.at(-1);
      if (y !== null) {
        el('line', { style: QUIET, x1: start.x, y1: start.y, x2: Math.max(start.x + 12, width - 34), y2: y, stroke: colour, 'stroke-width': 1.6, 'stroke-dasharray': '5 4' });
        el('circle', { style: QUIET, cx: Math.max(start.x + 12, width - 34), cy: y, r: 3, fill: colour });
        text(Math.max(start.x + 14, width - 30), y - 7, pattern.projection.label || 'Projected', colour, 10);
      }
    } else if (pattern.forming && pattern.zone && pts.length) {
      // D is expected where the time targets say it should complete (CD about as long as AB),
      // at the middle of the price zone, instead of a line that runs off the chart.
      const y = priceY((pattern.zone[0] + pattern.zone[1]) / 2);
      const start = pts.at(-1);
      const targets = pattern.timeTargets || [];
      const ahead = targets.filter((t) => t.barsAhead > 0);
      const expected = targets.find((t) => t.ratio === 1 && t.barsAhead > 0) || ahead[0] || targets.at(-1);
      const reach = expected ? toXY({ t: expected.time, p: pattern.points.at(-1).p }) : null;
      const endX = reach ? Math.min(Math.max(reach.x, start.x + 12), width - 34) : Math.max(start.x + 12, width - 34);
      if (y !== null) {
        // The earliest and latest completion times mark the window D could land in.
        const early = targets.find((t) => t.ratio === 0.618), late = targets.find((t) => t.ratio === 1.618);
        const from = early && toXY({ t: early.time, p: 0 }), to = late && toXY({ t: late.time, p: 0 });
        if (from && to && to.x > from.x) {
          const x1 = Math.max(start.x, from.x), x2 = Math.min(width, to.x);
          if (x2 > x1) el('rect', { style: QUIET, x: x1, y: 0, width: x2 - x1, height: svg.clientHeight, fill: colour, 'fill-opacity': 0.05 });
        }
        el('line', { style: QUIET, x1: start.x, y1: start.y, x2: endX, y2: y, stroke: colour, 'stroke-width': 1.6, 'stroke-dasharray': '5 4' });
        el('circle', { style: QUIET, cx: endX, cy: y, r: 3, fill: colour });
        const bars = expected ? `${expected.barsAhead > 0 ? `in ~${expected.barsAhead} bars` : 'due now'}` : '';
        text(Math.min(endX + 5, width - 96), y - 7, `D? ${bars}`.trim(), colour, 10);
      }
    }
    (pattern.timeTargets || []).forEach((target, i) => {
      const marker = toXY({ t: target.time, p: pattern.points.at(-1).p });
      if (!marker || marker.x < 0 || marker.x > width) return;
      el('line', { style: QUIET, x1: marker.x, x2: marker.x, y1: 0, y2: svg.clientHeight, stroke: colour, 'stroke-width': 1, 'stroke-dasharray': '2 5', 'stroke-opacity': 0.65 });
      text(Math.min(width - 58, marker.x + 4), 14 + i * 12, `Fib ${target.ratio}×`, colour, 9);
    });
    pts.forEach((p, i) => {
      const above = pattern.points[i].p >= pattern.points[i ? i - 1 : 1].p;
      text(p.x - 3, p.y + (above ? -6 : 14), pattern.labels[i]);
    });
    text(pts[1].x + 8, pts[1].y + (pattern.bullish ? -6 : 14), pattern.name);
    // Once every target has been reached the setup is finished, so its lines are no longer needed.
    if (!pattern.levels || (pattern.targets?.length && pattern.targets.every((t) => t.hit))) return;
    // From D (or C while forming), but never so far right that the labels are cut off.
    // They stop just past the last Fib time line (or a short way past D) instead of crossing the whole chart.
    const timeXs = (pattern.timeTargets || []).map((t) => toXY({ t: t.time, p: pattern.points.at(-1).p })?.x).filter((x) => Number.isFinite(x) && x <= width);
    const last = pts.at(-1).x;
    const stop = Math.min(width, Math.max(last + 110, ...timeXs.map((x) => x + 40)));
    const left = Math.max(0, Math.min(last, stop - 92));
    const level = (price, label, stroke, dash) => {
      const y = priceY(price);
      if (y === null) return;
      el('line', { style: QUIET, x1: left, x2: stop, y1: y, y2: y, stroke, 'stroke-width': 1, 'stroke-dasharray': dash });
      text(Math.max(left, stop - 4 - label.length * 5.6), y - 3, label, stroke, 10);
    };
    pattern.targets.forEach((t, i) => level(t.price, `${t.label || `T${i + 1}`} ${+t.price.toPrecision(5)}${t.hit ? ' ✓' : ''}`, '#7e9ce6', '6 4'));
    level(pattern.stop, `Fail ${+pattern.stop.toPrecision(5)}`, '#e57b86', '2 3');
  }

  // A gap: a shaded band from where it formed to the right edge.
  function gap(zone, width) {
    const x = toXY({ t: zone.from, p: zone.top });
    const top = series().priceToCoordinate(zone.top), bottom = series().priceToCoordinate(zone.bottom);
    if (!x || top === null || bottom === null) return;
    const left = Math.max(0, x.x);
    if (left >= width) return;
    const colour = zone.bullish ? '#4cc9a0' : '#e57b86';
    el('rect', { style: QUIET, x: left, y: Math.min(top, bottom), width: width - left, height: Math.max(1.5, Math.abs(top - bottom)), fill: colour, 'fill-opacity': 0.18, stroke: colour, 'stroke-opacity': 0.5, 'stroke-width': 0.5 });
    label(Math.max(left, 0) + 4, Math.min(top, bottom) + 10, 'FVG', colour, 9);
  }

  // A support or resistance line from its first touch to the right edge.
  function level(item, width) {
    const y = series().priceToCoordinate(item.price);
    if (y === null) return;
    const x = toXY({ t: item.from, p: item.price });
    const left = x ? Math.max(0, x.x) : 0;
    if (left >= width) return;
    const colour = item.above ? '#e57b86' : '#4cc9a0';
    el('line', { style: QUIET, x1: left, x2: width, y1: y, y2: y, stroke: colour, 'stroke-width': 1.2, 'stroke-opacity': 0.75, 'stroke-dasharray': '7 4' });
    label(Math.max(left, 0) + 4, y - 3, `${item.above ? 'R' : 'S'} ${+item.price.toPrecision(5)} ×${item.touches}`, colour, 9);
  }

  // A line joining the two swings that disagree with RSI.
  function divergenceLine(item) {
    const a = toXY(item.a), b = toXY(item.b);
    if (!a || !b) return;
    const colour = item.bullish ? '#4cc9a0' : '#e57b86';
    el('line', { style: QUIET, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colour, 'stroke-width': 1.6 });
    label(b.x + 4, b.y + (item.bullish ? 12 : -5), item.bullish ? 'Bull div' : 'Bear div', colour, 9);
  }

  function setMarks(next) {
    marks = next;
    refresh();
  }

  function setZones(next) {
    zones = next;
    refresh();
  }

  function setPatterns(next) {
    patterns = next;
    refresh();
  }

  function render() {
    svg.replaceChildren();
    taken = [];
    if (!ready()) return;
    // Measured from the container: the library's timeScale().width() is 0 when the time axis is hidden.
    const width = svg.parentElement.clientWidth - c.chart.priceScale('right').width();
    svg.style.width = `${width}px`; // keeps drawings off the price axis
    zones.forEach((z) => gap(z, width));
    marks.levels.forEach((x) => level(x, width));
    marks.divergences.forEach(divergenceLine);
    patterns.forEach((x) => harmonic(x, width));
    list().forEach((d) => {
      if (d.hidden) return;
      shape(d, width);
      // Forgiving TradingView-like hit strokes, without intercepting empty-chart gestures.
      const pts = d.points.map(toXY);
      if (pts.some((p) => !p)) return;
      segments(d, pts, width).forEach(([p, q]) => el('line', {
        x1:p.x, y1:p.y, x2:q.x, y2:q.y,
        stroke:'rgba(255,255,255,0.012)', 'stroke-width':28,
        'stroke-linecap':'round', fill:'none', 'data-drawing-hit':'true'
      }));
    });
    if (draft) {
      const follow = preview && NEED[draft.type] && !['rect', 'ellipse'].includes(draft.type);
      shape(follow ? { ...draft, points: [...draft.points, preview] } : draft, width);
    }
  }

  // At most one redraw per screen frame while a finger or mouse is moving.
  let queued = false;
  function paint() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render();
    });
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
    const width = svg.clientWidth;
    for (let i = list().length - 1; i >= 0; i--) {
      const d = list()[i];
      if (d.hidden) continue;
      const pts = d.points.map(toXY);
      if (pts.some((p) => !p)) continue;
      if (d.type === 'text') {
        const dx = pos.x - pts[0].x;
        if (dx > -12 && dx < d.text.length * 7 + 12 && Math.abs(pos.y - pts[0].y + 5) < 18) return { i, handle: null };
        continue;
      }
      const handles = d.type === 'hline' ? [{x:width/2,y:pts[0].y}] : d.type === 'vline' ? [{x:pts[0].x,y:svg.clientHeight/2}] : d.type === 'free' ? [pts[0],pts[pts.length-1]] : pts;
      const handle = handles.findIndex((p) => Math.hypot(pos.x - p.x, pos.y - p.y) < 22);
      if (handle >= 0) return { i, handle: d.type === 'hline' || d.type === 'vline' ? 0 : d.type === 'free' ? (handle === 0 ? 0 : pts.length-1) : handle };
      if (d.type === 'fib' && shownLevels(d).some(({ value }) => Math.abs(pos.y - fibY(d, value)) < 10 && pos.x >= Math.min(pts[0].x, pts[1].x) && pos.x <= Math.max(pts[0].x, pts[1].x))) {
        return { i, handle: null };
      }
      if (segments(d, pts, width).some(([p, q]) => distToSegment(pos, p, q) < 24)) return { i, handle: null };
    }
    return null;
  }

  function commit(drawing) {
    remember();
    const keepMulti = drawing.type === 'fib' || drawing.type === 'fibExt';
    const styled = { ...(keepMulti ? {} : { color: drawing.color || COLOURS[drawing.type] || '#7e9ce6' }), width: drawing.width || 2, ...drawing };
    store[symbol] = [...list(), styled];
    selected = store[symbol].length - 1;
    persist();
    updateEditor();
  }

  const TYPE_NAMES = {
    trend: 'Trend line', ray: 'Ray', extended: 'Extended line', arrow: 'Arrow', hline: 'Horizontal line',
    hray: 'Horizontal ray', vline: 'Vertical line', vray: 'Vertical ray', channel: 'Channel', fib: 'Fib retracement',
    rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', measure: 'Measure', long: 'Long position',
    short: 'Short position', pitchfork: 'Pitchfork', fibExt: 'Fib extension', free: 'Freehand', text: 'Text note',
  };
  const FILLED = ['rect', 'ellipse', 'triangle'];

  // Shows the options bar beside the selected drawing.
  function updateEditor() {
    renderObjectList();
    if (!editor) return;
    const drawing = list()[selected];
    editor.hidden = !drawing || Boolean(drag?.moved);
    if (editor.hidden) return;
    const field = (name) => editor.querySelector(`[data-context=${name}]`);
    field('color').value = drawing.color || COLOURS[drawing.type] || '#7e9ce6';
    field('width').value = String(drawing.width || 2);
    field('style').value = drawing.lineStyle || 'solid';
    field('opacity').value = String(Math.round((drawing.fillOpacity ?? 0.12) * 100));
    field('opacity').parentElement.hidden = !FILLED.includes(drawing.type);
    field('text').hidden = drawing.type !== 'text';
    field('settings').hidden = !SETTINGS.includes(drawing.type);
    // Placed after it has a size, and kept inside the chart.
    const at = selectedAt || toXY(drawing.points[0]) || { x: 24, y: 24 };
    const box = editor.parentElement;
    const above = at.y - editor.offsetHeight - 18;
    editor.style.left = `${Math.max(4, Math.min(box.clientWidth - editor.offsetWidth - 4, at.x - editor.offsetWidth / 2))}px`;
    editor.style.top = `${Math.max(4, above > 4 ? above : Math.min(box.clientHeight - editor.offsetHeight - 4, at.y + 24))}px`;
  }

  // Every drawing on this chart, with buttons to hide, lock or delete it.
  function renderObjectList() {
    const root = document.getElementById('drawing-object-list');
    if (!root) return;
    root.replaceChildren(...list().map((drawing, index) => {
      const row = document.createElement('div');
      row.className = `object-row${index === selected ? ' active' : ''}`;
      const button = (action, text) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.action = action;
        b.dataset.index = String(index);
        b.textContent = text;
        row.append(b);
      };
      button('select', TYPE_NAMES[drawing.type] || 'Drawing');
      button('hidden', drawing.hidden ? 'Show' : 'Hide');
      button('locked', drawing.locked ? 'Unlock' : 'Lock');
      button('delete', '✕');
      row.lastChild.setAttribute('aria-label', 'Delete drawing');
      return row;
    }));
    document.getElementById('drawing-object-empty').hidden = list().length > 0;
  }

  function objectAction(action, index) {
    if (action === 'select') return selectObject(index);
    selected = index;
    if (action === 'delete') return removeSelected();
    toggleSelected(action);
  }

  function selectObject(index) {
    selected = Number(index);
    if (!Number.isInteger(selected) || selected < 0 || selected >= list().length) selected = -1;
    if (selected >= 0 && tool !== 'move') finishTool();
    updateEditor();
    render();
  }

  function duplicateSelected() {
    const drawing = list()[selected];
    if (!drawing) return;
    remember();
    const duplicate = copy(drawing);
    duplicate.points = duplicate.points.map(p => ({...p, t: p.t + (times[1] - times[0]) * 2}));
    store[symbol] = [...list(), duplicate];
    selected = store[symbol].length - 1;
    persist();
    updateEditor();
    render();
  }

  function toggleSelected(key) {
    const drawing = list()[selected];
    if (!drawing) return;
    updateSelected({ [key]: !drawing[key] });
  }

  // Drawings with their own settings dialog.
  const SETTINGS = ['fib', 'fibExt', 'fixedProfile'];
  let settingsDialog = null;

  function openSettings() {
    const drawing = list()[selected];
    if (!drawing) return;
    if (!settingsDialog) {
      settingsDialog = document.createElement('dialog');
      settingsDialog.className = 'settings-dialog';
      settingsDialog.addEventListener('click', (e) => { if (e.target === settingsDialog || e.target.dataset.close !== undefined) settingsDialog.close(); });
      document.body.append(settingsDialog);
    }
    const row = (inner) => { const r = document.createElement('div'); r.className = 'settings-row'; r.innerHTML = inner; return r; };
    const dlg = settingsDialog;
    const paint = () => {
      const now = list()[selected];
      if (!now) return dlg.close();
      const body = document.createElement('div');
      body.append(Object.assign(document.createElement('h3'), { textContent: `${TYPE_NAMES[now.type] || 'Drawing'} settings` }));
      if (now.type === 'fixedProfile') {
        body.append(
          row(`<label>Rows <input type="number" min="8" max="120" step="1" data-k="rows" value="${now.rows || 28}"></label>`),
          row(`<label>Value area % <input type="number" min="30" max="95" step="5" data-k="valueArea" value="${now.valueArea || 70}"></label>`),
          row(`<label>Bars <input type="color" data-k="color" value="${now.color || COLOURS.fixedProfile}"></label>`),
          row(`<label>Point of control <input type="color" data-k="pocColor" value="${now.pocColor || '#f2c66d'}"></label>`),
          row(`<label>Value area high / low <input type="color" data-k="areaColor" value="${now.areaColor || '#6fc3c9'}"></label>`),
          row(`<label><input type="checkbox" data-k="showLevels" ${now.showLevels === false ? '' : 'checked'}> Show POC, VAH and VAL lines</label>`),
        );
      } else {
        const levels = levelsFor(now);
        levels.forEach((l, i) => body.append(row(`<input type="checkbox" data-i="${i}" data-f="show" aria-label="Show line" ${l.show ? 'checked' : ''}><input type="number" step="any" data-i="${i}" data-f="value" value="${l.value}" aria-label="Ratio"><input type="color" data-i="${i}" data-f="color" value="${levelColour(now, l)}" aria-label="Colour"><button type="button" data-remove="${i}" aria-label="Remove line">✕</button>`)));
        body.append(row('<button type="button" data-add>+ Add line</button><button type="button" data-reset>Reset to default</button>'));
        if (now.type === 'fib') body.append(row(`<label><input type="checkbox" data-k="bands" ${now.bands === false ? '' : 'checked'}> Shade between lines</label>`));
      }
      body.append(row('<button type="button" data-close class="settings-done">Done</button>'));
      dlg.replaceChildren(body);
    };
    dlg.oninput = (e) => {
      const t = e.target, now = list()[selected];
      if (!now) return;
      if (t.dataset.k) {
        const value = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        if (t.type === 'number' && !Number.isFinite(value)) return;
        return updateSelected({ [t.dataset.k]: value });
      }
      if (t.dataset.i === undefined) return;
      const levels = levelsFor(now).map((l) => ({ ...l, color: levelColour(now, l) }));
      const i = Number(t.dataset.i), f = t.dataset.f;
      levels[i][f] = f === 'show' ? t.checked : f === 'value' ? Number(t.value) : t.value;
      if (f === 'value' && !Number.isFinite(levels[i].value)) return;
      updateSelected({ levels });
    };
    dlg.onclick = (e) => {
      const now = list()[selected];
      if (!now) return;
      const levels = () => levelsFor(now).map((l) => ({ ...l, color: levelColour(now, l) }));
      if (e.target.dataset.remove !== undefined) { updateSelected({ levels: levels().filter((_, i) => i !== Number(e.target.dataset.remove)) }); paint(); }
      if (e.target.dataset.add !== undefined) { updateSelected({ levels: [...levels(), { value: 1.5, color: '#a592e0', show: true }] }); paint(); }
      if (e.target.dataset.reset !== undefined) { updateSelected({ levels: undefined, color: undefined }); paint(); }
      if (e.target === dlg || e.target.dataset.close !== undefined) dlg.close();
    };
    paint();
    dlg.showModal();
  }

  function updateSelected(patch) {
    if (selected < 0 || !list()[selected]) return;
    remember();
    list()[selected] = { ...list()[selected], ...patch };
    persist();
    render();
    updateEditor();
  }

  let pressed = null; // where the current press began

  function down(e) {
    if (!ready() || !e.isPrimary) return;
    const pos = local(e);
    // In idle/select mode, pick and drag existing drawings. Active tools draw instead.
    if (!tool || tool === 'move') {
      const picked = hit(pos);
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        svg.parentElement.setPointerCapture?.(e.pointerId);
        selected = picked.i;
        selectedAt = pos;
        updateEditor();
        if (!list()[picked.i].locked) drag = { ...picked, start: pos, before: copy(list()), moved: false };
        render();
        return;
      }
      selected = -1;
      selectedAt = null;
      updateEditor();
      render();
      return;
    }
    const point = tool === 'free' ? fromXY(pos.x, pos.y) : snapped(pos.x, pos.y);
    if (!point) return;
    preview = null;
    pressed = pos;
    e.preventDefault();
    svg.parentElement.setPointerCapture?.(e.pointerId);

    if (tool === 'anchoredVwap') { commit({ type: tool, points: [point] }); finishTool('Anchored VWAP placed.');
    } else if (tool === 'rect' || tool === 'ellipse' || tool === 'fixedProfile') {
      selected = -1;
      draft = { type: tool, points: [point, point] };
    } else if (tool === 'hline' || tool === 'vline' || tool === 'hray' || tool === 'vray') {
      commit({ type: tool, points: [point] });
      finishTool('Line placed. The drawing is selected.');
    } else if (tool === 'text') {
      const text = window.prompt('Note to place on the chart')?.trim().slice(0, 60);
      if (text) commit({ type: 'text', points: [point], text });
      finishTool('Text placed.');
    } else if (tool === 'free') {
      draft = { type: 'free', points: [point] };
    } else if (NEED[tool]) {
      // Multi-point tools use successive taps; rectangle is drag-to-draw.
      if (!draft) draft = { type: tool, points: [point] };
      else draft = { type: tool, points: [...draft.points, point] };
      if (draft.points.length === NEED[tool]) {
        commit(draft);
        draft = null;
        finishTool('Drawing complete.');
      } else {
        onTool(tool, draft.points.length === 1 ? 'Now tap the second point.' : 'Now tap the third point.');
      }
    } else if (tool === 'move') {
      const found = hit(pos);
      selected = found ? found.i : -1;
      updateEditor();
      if (found && !list()[found.i].locked) drag = { ...found, start: pos, before: copy(list()), moved: false };
    }
    render();
  }

  function move(e) {
    if (!e.isPrimary) return;
    const pos = local(e);
    if ((draft?.type === 'rect' || draft?.type === 'ellipse' || draft?.type === 'fixedProfile') && e.buttons) {
      const point = snapped(pos.x, pos.y);
      if (point) draft.points = [draft.points[0], point];
      paint();
    } else if (draft?.type === 'free' && e.buttons) {
      const point = fromXY(pos.x, pos.y);
      if (point) draft.points.push(point);
      paint();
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
      const snap = original.type === 'free' || original.type === 'text' ? null : targets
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
      if (editor) editor.hidden = true; // out of the way while dragging
      paint();
    } else if (draft && NEED[draft.type]) {
      preview = snapped(pos.x, pos.y);
      paint();
    } else if (!draft && !drag && (!tool || tool === 'move')) {
      svg.style.cursor = hit(pos) ? 'pointer' : 'default';
    }
  }

  function up(e) {
    // Press, drag and release places the second point too.
    if (draft && pressed && e && NEED[draft.type] && draft.points.length === 1 && !['rect', 'ellipse', 'fixedProfile'].includes(draft.type)) {
      const pos = local(e);
      const point = Math.hypot(pos.x - pressed.x, pos.y - pressed.y) > 12 && snapped(pos.x, pos.y);
      if (point) {
        draft = { ...draft, points: [draft.points[0], point] };
        if (draft.points.length === NEED[draft.type]) {
          commit(draft);
          draft = null;
          finishTool('Drawing complete.');
        } else onTool(tool, 'Now tap the third point.');
      }
    }
    pressed = null;
    if (draft?.type === 'rect' || draft?.type === 'ellipse' || draft?.type === 'fixedProfile') {
      const finishedType = draft.type;
      const [a,b] = draft.points;
      if (a && b && Math.hypot((toXY(a)?.x ?? 0)-(toXY(b)?.x ?? 0),(toXY(a)?.y ?? 0)-(toXY(b)?.y ?? 0)) > 4) commit(draft);
      draft = null;
      finishTool('Drawing complete.');
    }
    if (draft?.type === 'free') {
      if (draft.points.length > 1) commit(draft);
      draft = null;
      finishTool('Drawing complete.');
    }
    if (drag?.moved) {
      remember(drag.before);
      persist();
    }
    drag = null;
    preview = null;
    render();
    updateEditor();
  }

  // ---------- Public ----------
  const HINTS = {
    hline: 'Tap the chart to place a horizontal line.',
    vline: 'Tap the chart to place a vertical line.',
    hray: 'Tap the chart to place a horizontal ray extending right.',
    vray: 'Tap the chart to place a vertical ray extending down.',
    trend: 'Tap the start point.',
    ray: 'Tap the start, then a point it passes through.',
    extended: 'Tap two points the line passes through.',
    arrow: 'Tap the tail, then the head.',
    channel: 'Tap the two ends of one side, then the other side.',
    fixedProfile: 'Drag across the candles to set the fixed volume-profile range.',
    anchoredVwap: 'Tap a candle to anchor VWAP. It calculates forward from that point.',
    rect: 'Click and drag from one corner to the opposite corner. Release to finish.',
    ellipse: 'Click and drag to size an ellipse.',
    triangle: 'Tap three points to draw a triangle.',
    long: 'Tap entry, stop-loss, then target and right edge.',
    short: 'Tap entry, stop-loss, then target and right edge.',
    fib: 'Tap where the move starts, then where it ends.',
    fibExt: 'Tap where the move starts, where it ends, then where the pullback ends.',
    pitchfork: 'Tap the pivot, then the next high, then the next low.',
    measure: 'Tap where to measure from, then to.',
    text: 'Tap where the note goes.',
    free: 'Draw with your finger.',
    move: 'Drag a drawing, or one of its end points.',
  };

  // Stops using the current tool.
  function finishTool(hint = '') {
    // Select is the neutral pointer mode: existing drawings remain pickable.
    tool = 'move';
    draft = null;
    svg.classList.remove('drawing');
    onTool('move', hint || HINTS.move);
    updateEditor();
    render();
  }

  function cancel() {
    if (draft) finishTool('Drawing cancelled.');
    else if (tool) finishTool();
  }

  function setTool(next) {
    // Select is the neutral pointer state, not a sticky active drawing tool.
    if (!next || next === 'move' || next === tool) {
      finishTool();
      return;
    }
    tool = next;
    draft = null;
    drag = null;
    selected = -1;
    svg.classList.add('drawing');
    onTool(tool, HINTS[tool]);
    updateEditor();
    render();
  }

  function setContext(nextSymbol, candles) {
    if (nextSymbol !== symbol) {
      symbol = nextSymbol;
      draft = null;
      drag = null;
      selected = -1;
      finishTool();
    }
    times = candles.map((x) => x.time);
    bars = candles;
    refresh();
  }

  function undo() {
    if (draft) draft = null;
    else if (history[symbol]?.length) {
      store[symbol] = history[symbol].pop();
      selected = -1;
      persist();
    }
    updateEditor();
    render();
  }

  function removeSelected() {
    if (selected < 0 || selected >= list().length) return;
    remember();
    store[symbol] = list().filter((_, i) => i !== selected);
    selected = -1;
    persist();
    render();
    updateEditor();
  }

  function clear() {
    draft = null;
    selected = -1;
    if (list().length) {
      remember();
      store[symbol] = [];
      persist();
    }
    render();
    updateEditor();
  }

  function init(chart, element, toolChanged) {
    c = chart;
    svg = element;
    onTool = (t, hint) => toolChanged(t, hint || HINTS[t] || '');
    // Floating contextual editor, anchored over the chart near the selected drawing.
    const context = (editor = document.createElement('div'));
    context.className = 'drawing-context-menu';
    context.hidden = true;
    context.setAttribute('role', 'toolbar');
    context.setAttribute('aria-label', 'Selected drawing options');
    const widths = [1, 2, 3, 4, 6, 8].map((n) => `<option value="${n}">${n}px</option>`).join('');
    context.innerHTML = '<input data-context="color" type="color" aria-label="Colour">'
      + `<select data-context="width" aria-label="Line thickness">${widths}</select>`
      + '<select data-context="style" aria-label="Line style"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select>'
      + '<label>Fill <input data-context="opacity" type="range" min="0" max="60" step="5" aria-label="Fill opacity"></label>'
      + '<button type="button" data-context="settings">Settings</button>'
      + '<button type="button" data-context="text">Edit text</button>'
      + '<button type="button" data-context="duplicate">Copy</button>'
      + '<button type="button" data-context="delete" class="context-delete">Delete</button>';
    svg.parentElement.append(context);
    context.addEventListener('input', e => {
      const key=e.target.dataset.context;
      if(key==='color') updateSelected({color:e.target.value});
      if(key==='opacity') updateSelected({fillOpacity:Number(e.target.value)/100});
    });
    context.addEventListener('change', e => {
      if(e.target.dataset.context==='style') updateSelected({lineStyle:e.target.value});
      if(e.target.dataset.context==='width') updateSelected({width:Number(e.target.value)});
    });
    context.addEventListener('click', e => {
      const action=e.target.closest('[data-context]')?.dataset.context;
      if(action==='delete') removeSelected();
      if(action==='duplicate') duplicateSelected();
      if(action==='settings') openSettings();
      if(action==='text') {
        const text = window.prompt('Note text', list()[selected]?.text || '')?.trim().slice(0, 60);
        if (text) updateSelected({ text });
      }
    });
    // Drag the toolbar from its blank grip area, without moving the drawing.
    let menuDrag = null;
    context.addEventListener('pointerdown', e => {
      if (e.target.closest('input,select,button')) return;
      menuDrag = {x:e.clientX,y:e.clientY,left:parseFloat(context.style.left)||6,top:parseFloat(context.style.top)||6};
      context.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation();
    });
    context.addEventListener('pointermove', e => {
      if (!menuDrag) return;
      const box=svg.parentElement.getBoundingClientRect();
      context.style.left=Math.max(4,Math.min(box.width-context.offsetWidth-4,menuDrag.left+e.clientX-menuDrag.x))+'px';
      context.style.top=Math.max(4,Math.min(box.height-context.offsetHeight-4,menuDrag.top+e.clientY-menuDrag.y))+'px';
    });
    context.addEventListener('pointerup',()=>menuDrag=null);
    context.addEventListener('pointercancel',()=>menuDrag=null);
    const wrapper=svg.parentElement;
    wrapper.addEventListener('pointerdown', e => {
      if (context.contains(e.target)) return;
      const pos=local(e), picked=hit(pos);
      if (tool && tool!=='move') { down(e); e.stopPropagation(); return; }
      if (picked) { down(e); e.stopPropagation(); return; }
      if (selected>=0) { selected=-1; selectedAt=null; updateEditor(); render(); }
    }, true);
    wrapper.addEventListener('pointermove', e => {
      if (drag || draft || (tool && tool!=='move')) { move(e); if (drag || draft) e.stopPropagation(); return; }
      wrapper.style.cursor=hit(local(e))?'pointer':'';
    }, true);
    wrapper.addEventListener('pointerup', e => { if (drag || draft) { up(e); e.stopPropagation(); } }, true);
    wrapper.addEventListener('pointercancel', e => { if (drag || draft) { up(e); e.stopPropagation(); } }, true);
    document.addEventListener('pointerdown', e => {
      if (selected < 0 || wrapper.contains(e.target) || context.contains(e.target) || e.target.closest('.fly, .settings-dialog')) return;
      selected=-1; selectedAt=null; updateEditor(); render();
    }, true);
    document.getElementById('drawing-object-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (b) objectAction(b.dataset.action, Number(b.dataset.index));
    });
    document.addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected >= 0) { e.preventDefault(); removeSelected(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selected >= 0) { e.preventDefault(); duplicateSelected(); }
      else if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'v') { setTool('move'); }
      else if (e.altKey && !e.ctrlKey && !e.metaKey && HOTKEYS[e.code]) { e.preventDefault(); setTool(HOTKEYS[e.code]); } // same shortcuts as TradingView
    });
    renderObjectList();
    new ResizeObserver(refresh).observe(svg.parentElement);
    // Swiping, zooming and stretching an axis all move the drawings, so watch for it.
    let last = '';
    (function watch() {
      const anchor = list()[0] || patterns[0];
      if (ready() && anchor) {
        const a = axis();
        const p = anchor.points[0].p;
        const now = `${a?.x0},${a?.step},${series().priceToCoordinate(p)},${series().priceToCoordinate(p * 1.01)}`;
        if (now !== last) {
          last = now;
          render();
        }
      }
      requestAnimationFrame(watch);
    })();
  }

  return { init, setPatterns, setZones, setMarks, cancel, setTool, setContext, refresh, undo, clear, removeSelected, setMagnet, isMagnet: () => magnet };
})();
