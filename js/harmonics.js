// harmonics.js — finds harmonic patterns (XABCD) in the swings of a price series.
// A pattern describes a shape that has formed. It does not predict the price.

const Harmonics = (() => {
  // ab: B as a retracement of XA. bc: BC against AB. cd: CD against BC.
  // ad: D measured from A against XA. Each is [lowest, highest].
  const PATTERNS = [
    { name: 'Gartley', ab: [0.568, 0.668], bc: [0.382, 0.886], cd: [1.13, 1.618], ad: [0.736, 0.836] },
    { name: 'Bat', ab: [0.352, 0.53], bc: [0.382, 0.886], cd: [1.618, 2.618], ad: [0.846, 0.926] },
    { name: 'Butterfly', ab: [0.736, 0.836], bc: [0.382, 0.886], cd: [1.618, 2.618], ad: [1.22, 1.46] },
    { name: 'Crab', ab: [0.382, 0.668], bc: [0.382, 0.886], cd: [2.24, 3.618], ad: [1.568, 1.668] },
    { name: 'Deep Crab', ab: [0.846, 0.926], bc: [0.382, 0.886], cd: [2.0, 3.618], ad: [1.568, 1.668] },
  ];
  const SWINGS = [3, 5, 8, 13]; // bars each side of a turning point, small to large patterns
  const RECENT = 120;           // ignore patterns that ended longer ago than this
  const SLACK = 0.02;

  const within = (value, [low, high]) => value >= low - SLACK && value <= high + SLACK;

  // Alternating swing highs and lows.
  function pivots(candles, k) {
    const found = [];
    const add = (i, high) => {
      const point = { i, high, p: high ? candles[i].high : candles[i].low };
      const last = found.at(-1);
      if (!last || last.high !== high) found.push(point);
      else if (high ? point.p > last.p : point.p < last.p) found[found.length - 1] = point;
    };
    for (let i = k; i < candles.length - k; i++) {
      const around = candles.slice(i - k, i + k + 1);
      if (around.every((c) => c.high <= candles[i].high)) add(i, true);
      if (around.every((c) => c.low >= candles[i].low)) add(i, false);
    }
    return found;
  }

  // The unfinished swing at the end: stretches the last turn if price has passed it,
  // then returns the furthest point reached the other way.
  function tail(candles, found) {
    let last = found.at(-1);
    if (!last) return null;
    for (let i = last.i + 1; i < candles.length; i++) {
      const p = last.high ? candles[i].high : candles[i].low;
      if (last.high ? p > last.p : p < last.p) last = found[found.length - 1] = { i, high: last.high, p };
    }
    let end = null;
    for (let i = last.i + 1; i < candles.length; i++) {
      const p = last.high ? candles[i].low : candles[i].high;
      if (!end || (last.high ? p < end.p : p > end.p)) end = { i, high: !last.high, p };
    }
    return end;
  }

  function ratios(X, A, B, C) {
    const xa = Math.abs(A.p - X.p), ab = Math.abs(B.p - A.p), bc = Math.abs(C.p - B.p);
    return xa && ab && bc ? { xa, ab: ab / xa, bc: bc / ab } : null;
  }

  // The price area where D would complete the pattern.
  function zone(pattern, X, A, B, C) {
    const range = (from, to, [low, high]) => [from + (to - from) * low, from + (to - from) * high].sort((a, b) => a - b);
    const fromA = range(A.p, X.p, pattern.ad);
    const fromC = range(C.p, B.p, pattern.cd);
    const both = [Math.max(fromA[0], fromC[0]), Math.min(fromA[1], fromC[1])];
    return both[0] <= both[1] ? both : null; // the two measures must agree
  }

  function complete(points) {
    const [X, A, B, C, D] = points;
    const r = ratios(X, A, B, C);
    if (!r) return null;
    const cd = Math.abs(D.p - C.p) / Math.abs(C.p - B.p);
    const ad = Math.abs(A.p - D.p) / r.xa;
    return PATTERNS.find((x) => within(r.ab, x.ab) && within(r.bc, x.bc) && within(cd, x.cd) && within(ad, x.ad)) || null;
  }

  // Returns the latest finished pattern and the latest one still forming.
  function find(candles) {
    let done = null, forming = null;
    const last = candles.length - 1;
    for (const k of SWINGS) {
      const turns = pivots(candles, k);
      const end = tail(candles, turns);
      const all = end ? [...turns, end] : turns;

      for (let n = all.length - 5; n >= 0; n--) {
        const points = all.slice(n, n + 5);
        const D = points[4];
        if (last - D.i > RECENT) break;
        const pattern = complete(points);
        if (!pattern) continue;
        if (!done || D.i > done.points[4].i) {
          done = {
            name: pattern.name, points, bullish: !D.high,
            zone: zone(pattern, ...points.slice(0, 4)),
            confirmed: D !== end && last - D.i >= k, // D can still move until enough bars follow it
          };
        }
        break;
      }

      if (turns.length < 4) continue;
      const points = turns.slice(-4);
      const [X, A, B, C] = points;
      const r = ratios(X, A, B, C);
      if (!r || last - C.i > RECENT) continue;
      for (const pattern of PATTERNS) {
        if (!within(r.ab, pattern.ab) || !within(r.bc, pattern.bc)) continue;
        const area = zone(pattern, X, A, B, C);
        // Still forming only while price is between C and the zone.
        const reached = end && (C.high ? end.p <= area?.[1] : end.p >= area?.[0]);
        if (!area || reached || area[0] <= 0) continue;
        if (!forming || C.i > forming.points[3].i) forming = { name: pattern.name, points, bullish: C.high, zone: area };
        break;
      }
    }
    // Give both as times and prices, ready to draw.
    const place = (found) => found && {
      ...found,
      ago: last - found.points.at(-1).i,
      points: found.points.map((x) => ({ t: candles[x.i].time, p: x.p })),
    };
    return { done: place(done), forming: place(forming) };
  }

  return { find, PATTERNS };
})();
