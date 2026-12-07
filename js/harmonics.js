// harmonics.js — finds harmonic patterns in the swings of a price series, with
// their measured-move targets. A pattern describes a shape. It predicts nothing.

const Harmonics = (() => {
  // ab: B as a retracement of XA. bc: BC against AB. cd: CD against BC.
  // ad: D measured from A against XA. xc: C measured from X against XA.
  // from: the point the targets are measured back towards.
  // stop: where the pattern has failed, in the same units as `ad` (or `xd` for XC).
  const PATTERNS = [
    { name: 'Gartley', ab: [0.568, 0.668], bc: [0.382, 0.886], cd: [1.13, 1.618], ad: [0.736, 0.836], from: 'A', stop: { ad: 1 } },
    { name: 'Bat', ab: [0.352, 0.53], bc: [0.382, 0.886], cd: [1.618, 2.618], ad: [0.846, 0.926], from: 'A', stop: { ad: 1.13 } },
    { name: 'Butterfly', ab: [0.736, 0.836], bc: [0.382, 0.886], cd: [1.618, 2.618], ad: [1.22, 1.46], from: 'A', stop: { ad: 1.618 } },
    { name: 'Crab', ab: [0.382, 0.668], bc: [0.382, 0.886], cd: [2.24, 3.618], ad: [1.568, 1.668], from: 'A', stop: { ad: 1.902 } },
    { name: 'Deep Crab', ab: [0.846, 0.926], bc: [0.382, 0.886], cd: [2.0, 3.618], ad: [1.568, 1.668], from: 'A', stop: { ad: 1.902 } },
    // C passes beyond A in these two.
    { name: 'Cypher', ab: [0.382, 0.618], xc: [1.272, 1.414], xd: [0.746, 0.826], from: 'C', stop: { xd: 1 } },
    { name: 'Shark', ab: [0.382, 0.886], bc: [1.13, 1.618], cd: [1.618, 2.24], xd: [0.866, 1.15], from: 'C', stop: { xd: 1.27 } },
  ];
  const TARGETS = [0.382, 0.618, 1, 1.272, 1.618];
  const SWINGS = [34, 21, 13, 8, 5, 3, 2]; // candles each side of a turn, big patterns first
  const SLACK = 0.025;
  const KEEP = 40;

  const within = (value, range) => !range || (value >= range[0] - SLACK && value <= range[1] + SLACK);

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
      let top = true, bottom = true;
      for (let j = i - k; j <= i + k && (top || bottom); j++) {
        if (candles[j].high > candles[i].high) top = false;
        if (candles[j].low < candles[i].low) bottom = false;
      }
      if (top) add(i, true);
      if (bottom) add(i, false);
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

  function measure(X, A, B, C) {
    const xa = Math.abs(A.p - X.p), ab = Math.abs(B.p - A.p), bc = Math.abs(C.p - B.p);
    if (!xa || !ab || !bc) return null;
    return { ab: ab / xa, bc: bc / ab, xc: (C.p - X.p) / (A.p - X.p) };
  }

  // The price area where D would complete the pattern.
  function zone(pattern, X, A, B, C) {
    const range = (from, to, [low, high]) => [from + (to - from) * low, from + (to - from) * high].sort((a, b) => a - b);
    const first = pattern.ad ? range(A.p, X.p, pattern.ad) : range(C.p, X.p, pattern.xd);
    if (!pattern.cd) return first;
    const second = range(C.p, B.p, pattern.cd);
    const both = [Math.max(first[0], second[0]), Math.min(first[1], second[1])];
    return both[0] <= both[1] ? both : null; // the two measures must agree
  }

  const shaped = (pattern, r) => within(r.ab, pattern.ab) && within(r.bc, pattern.bc) && within(r.xc, pattern.xc);

  function complete([X, A, B, C, D]) {
    const r = measure(X, A, B, C);
    if (!r) return null;
    const cd = Math.abs(D.p - C.p) / Math.abs(C.p - B.p);
    const ad = (A.p - D.p) / (A.p - X.p);
    const xd = (C.p - D.p) / (C.p - X.p);
    const pattern = PATTERNS.find((x) => shaped(x, r) && within(cd, x.cd) && within(ad, x.ad) && within(xd, x.xd));
    return pattern && { pattern, ratios: { B: r.ab, C: r.bc, D: pattern.ad ? ad : xd, of: pattern.ad ? 'XA' : 'XC' } };
  }

  // The simple four-point AB=CD: two matching legs.
  function abcd([A, B, C, D]) {
    const ab = Math.abs(B.p - A.p), bc = Math.abs(C.p - B.p), cd = Math.abs(D.p - C.p);
    if (!ab || !bc) return null;
    const retrace = bc / ab, length = cd / ab;
    return within(retrace, [0.382, 0.886]) && length >= 0.9 && length <= 1.1 ? { C: retrace, D: length, of: 'AB' } : null;
  }

  // Targets measured from D, and the level where the shape has failed.
  function levels(pattern, points, bullish) {
    const D = points.at(-1);
    let reference, stop;
    if (!pattern) { // AB=CD
      const [A, B, C] = points;
      reference = C.p;
      stop = C.p + (B.p >= A.p ? 1 : -1) * Math.abs(B.p - A.p) * 1.272;
    } else {
      const [X, A, , C] = points;
      reference = pattern.from === 'A' ? A.p : C.p;
      stop = pattern.stop.ad ? A.p + (X.p - A.p) * pattern.stop.ad : C.p + (X.p - C.p) * pattern.stop.xd;
    }
    // A stop must be on the far side of D.
    if (bullish ? stop >= D.p : stop <= D.p) stop = D.p - (reference - D.p) * 0.13;
    return { targets: TARGETS.map((ratio) => ({ ratio, price: D.p + (reference - D.p) * ratio })).filter((x) => x.price > 0), stop };
  }

  // What price did after D: which targets it reached before failing.
  function outcome(candles, from, found) {
    const { bullish, targets, stop } = found;
    let failed = false;
    for (let i = from + 1; i < candles.length && !failed; i++) {
      const c = candles[i];
      if (bullish ? c.low <= stop : c.high >= stop) failed = true;
      else for (const target of targets) if (bullish ? c.high >= target.price : c.low <= target.price) target.hit = true;
    }
    return failed;
  }

  // Project Fibonacci Time completion points from a completed swing duration.
  function fibTime(candles, startIndex, baseBars) {
    if (!Number.isFinite(startIndex) || !Number.isFinite(baseBars) || baseBars <= 0 || !candles.length) return [];
    const last = candles.length - 1;
    const deltas = [];
    for (let i = Math.max(1, last - 30); i <= last; i++) {
      const delta = Number(candles[i].time) - Number(candles[i - 1].time);
      if (Number.isFinite(delta) && delta > 0) deltas.push(delta);
    }
    if (!deltas.length) return [];
    deltas.sort((a, b) => a - b);
    const step = deltas[Math.floor(deltas.length / 2)];
    return [0.618, 1, 1.618, 2.618].map((ratio) => {
      const index = startIndex + Math.max(1, Math.round(baseBars * ratio));
      const time = index <= last ? Number(candles[index].time) : Number(candles[last].time) + (index - last) * step;
      return { ratio, index, time, bars: index - startIndex, barsAhead: index - last };
    });
  }

  // Returns every finished pattern (newest first) and the latest one still forming.
  function find(candles) {
    const last = candles.length - 1;
    const done = new Map(); // by the candle D sits on
    let forming = null;

    for (const k of SWINGS) {
      if (candles.length < k * 6) continue;
      const turns = pivots(candles, k);
      const end = tail(candles, turns);
      const all = end ? [...turns, end] : turns;

      const keep = (points, name, pattern, ratios) => {
        const D = points.at(-1);
        const had = done.get(D.i);
        if (had && !(pattern && !had.pattern)) return; // a five-point shape beats AB=CD
        done.set(D.i, { name, pattern, ratios, points, bullish: !D.high, confirmed: D !== end && last - D.i >= k });
      };
      for (let n = 0; n + 4 <= all.length; n++) {
        if (n + 5 <= all.length) {
          const points = all.slice(n, n + 5);
          const match = complete(points);
          if (match) keep(points, match.pattern.name, match.pattern, match.ratios);
        }
        const four = all.slice(n, n + 4);
        const ratios = abcd(four);
        if (ratios) keep(four, 'AB=CD', null, ratios);
      }

      if (turns.length < 4) continue;
      const points = turns.slice(-4);
      const [X, A, B, C] = points;
      const r = measure(X, A, B, C);
      if (!r || last - C.i > 200) continue;
      for (const pattern of PATTERNS) {
        if (!shaped(pattern, r)) continue;
        const area = zone(pattern, X, A, B, C);
        // Still forming only while price is between C and the zone.
        const reached = end && (C.high ? end.p <= area?.[1] : end.p >= area?.[0]);
        if (!area || reached || area[0] <= 0) continue;
        if (!forming || C.i > forming.points[3].i) {
          const D = { p: (area[0] + area[1]) / 2 }; // targets are projected from the middle of the zone
          forming = { name: pattern.name, points, bullish: C.high, zone: area, ratios: { B: r.ab, C: r.bc, of: 'XA' }, ...levels(pattern, [...points, D], C.high) };
        }
        break;
      }
    }

    // Give prices and times, ready to draw. Five-point shapes within the last
    // 100 candles are listed first, then everything else by age.
    const place = (points) => points.map((x) => ({ t: candles[x.i].time, p: x.p }));
    const found = [...done.values()]
      .sort((a, b) => b.points.at(-1).i - a.points.at(-1).i)
      .slice(0, KEEP)
      .map(({ pattern, points, ...x }) => {
        const D = points.at(-1);
        const result = {
          ...x,
          labels: pattern ? 'XABCD' : 'ABCD',
          zone: pattern ? zone(pattern, ...points.slice(0, 4)) : null,
          ...levels(pattern, points, x.bullish),
          from: points[0].i,
          to: D.i,
          ago: last - D.i,
          points: place(points),
        };
        result.failed = outcome(candles, D.i, result);
        return result;
      });
    const rank = (x) => (x.labels === 'XABCD' && x.ago <= 100 ? 0 : 1);
    found.sort((a, b) => rank(a) - rank(b) || a.ago - b.ago);
    if (forming) {
      const [, A, B, C] = forming.points;
      forming = { ...forming, timeTargets: fibTime(candles, C.i, B.i - A.i), labels: 'XABC', from: forming.points[0].i, to: last, points: place(forming.points) };
    }
    return { found, forming };
  }

  return { find, PATTERNS, pivots, tail };
})();
