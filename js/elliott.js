// elliott.js — finds Elliott wave counts in the swings of a price series: five-wave
// impulses (0-1-2-3-4-5) optionally followed by an A-B-C correction, with the
// Fibonacci relationships between waves, targets and the level that invalidates the count.
// A count is one reading of the chart. It predicts nothing.

const Elliott = (() => {
  const SWINGS = [34, 21, 13, 8, 5];
  const KEEP = 30;

  // Signed so one set of rules serves both directions: s = 1 up, -1 down.
  function impulse(P, s) {
    const v = P.map((x) => s * x.p);
    const len = (a, b) => v[b] - v[a];
    const w1 = len(0, 1), w3 = len(2, 3), w5 = len(4, 5);
    if (!(w1 > 0 && w3 > 0 && w5 > 0)) return null;
    const r2 = (v[1] - v[2]) / w1, r4 = (v[3] - v[4]) / w3;
    if (!(r2 >= 0.2 && r2 <= 0.95)) return null;     // wave 2 never goes past the start of wave 1
    if (!(r4 >= 0.146 && r4 <= 0.65)) return null;
    if (v[4] <= v[1]) return null;                    // wave 4 never overlaps wave 1
    if (w3 < w1) return null;                         // wave 3 is the strong one
    if (w3 < w5 && w3 < w1) return null;              // and never the shortest
    return { W2: r2, W3: w3 / w1, W4: r4, W5: w5 / w1 };
  }

  // After a finished impulse: three more points as an A-B-C correction.
  function correction(P, s) {
    const [S, A, B, C] = P;
    const a = s * (S.p - A.p), b = s * (B.p - A.p), c = s * (B.p - C.p);
    if (!(a > 0 && b > 0 && c > 0)) return null;
    const retrace = b / a, extension = (s * (S.p - C.p)) / a;
    if (retrace < 0.236 || retrace > 0.95) return null;
    if (extension < 0.9 || extension > 2.7) return null; // C reaches past the end of A
    return { B: retrace, C: extension };
  }

  function hits(candles, from, bullish, targets, stop) {
    let failed = false;
    for (let i = from + 1; i < candles.length && !failed; i++) {
      const c = candles[i];
      if (bullish ? c.low <= stop : c.high >= stop) failed = true;
      else for (const t of targets) if (bullish ? c.high >= t.price : c.low <= t.price) t.hit = true;
    }
    return failed;
  }

  const pct = (r) => `${+(r * 100).toFixed(1)}%`;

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

  function find(candles) {
    const last = candles.length - 1;
    const done = new Map();
    let forming = null;

    for (const k of SWINGS) {
      if (candles.length < k * 6) continue;
      const turns = Harmonics.pivots(candles, k);
      const end = Harmonics.tail(candles, turns);
      const all = end ? [...turns, end] : turns;

      for (let n = 0; n + 6 <= all.length; n++) {
        const P = all.slice(n, n + 6);
        const s = P[0].high ? -1 : 1;
        const ratios = impulse(P, s);
        if (!ratios) continue;
        let points = P, labels = '012345', kind = 'Impulse', out = ratios;
        // Is a correction already under way?
        const after = all.slice(n + 5, n + 9);
        const abc = after.length === 4 ? correction(after, s) : null;
        if (abc) { points = [...P, ...after.slice(1)]; labels = '012345ABC'; kind = 'Impulse + ABC'; out = { ...ratios, ...abc }; }
        const E = points.at(-1);
        const id = `${E.i}:${kind}`;
        if (done.has(id)) continue;
        done.set(id, { kind, points, labels, ratios: out, up: s === 1, abc: !!abc, confirmed: E !== end && last - E.i >= k });
      }

      // Wave 5 or wave 3 still to come.
      if (turns.length >= 5) {
        const p = turns.slice(-5), s = p[0].high ? -1 : 1;
        const v = p.map((x) => s * x.p), w1 = v[1] - v[0], r2 = (v[1] - v[2]) / w1, w3 = v[3] - v[2], r4 = (v[3] - v[4]) / w3;
        const intact = w1 > 0 && w3 >= w1 && r2 >= 0.2 && r2 <= 0.95 && r4 >= 0.146 && r4 <= 0.65 && v[4] > v[1];
        const close = s * candles[last].close;
        if (intact && close > s * p[4].p && last - p[4].i <= 200 && (!forming || p[4].i > forming.points.at(-1).i)) {
          const targets = [0.618, 1, 1.618].map((r) => ({ label: `W5 ${pct(r)}`, price: p[4].p + s * w1 * r }));
          forming = { kind: 'Impulse, wave 5 to come', points: p, labels: '01234', up: s === 1, ratios: { W2: r2, W3: w3 / w1, W4: r4 }, targets, projection: { label: '5?', price: targets[1].price }, timeTargets: fibTime(candles, p[4].i, p[3].i - p[2].i), stop: p[4].p };
        }
      }
      if (!forming && turns.length >= 3) {
        const p = turns.slice(-3), s = p[0].high ? -1 : 1;
        const v = p.map((x) => s * x.p), w1 = v[1] - v[0], r2 = (v[1] - v[2]) / w1;
        if (w1 > 0 && r2 >= 0.2 && r2 <= 0.95 && last - p[2].i <= 200 && s * candles[last].close > s * p[0].p) {
          const targets = [1, 1.618, 2.618].map((r) => ({ label: `W3 ${pct(r)}`, price: p[2].p + s * w1 * r }));
          forming = { kind: 'Wave 3 to come', points: p, labels: '012', up: s === 1, ratios: { W2: r2 }, targets, projection: { label: '3?', price: targets[1].price }, timeTargets: fibTime(candles, p[2].i, p[1].i - p[0].i), stop: p[0].p };
        }
      }
    }

    const place = (points) => points.map((x) => ({ t: candles[x.i].time, p: x.p }));
    const found = [...done.values()]
      .sort((a, b) => b.points.at(-1).i - a.points.at(-1).i)
      .slice(0, KEEP)
      .map((x) => {
        const P = x.points, E = P.at(-1);
        let targets, stop;
        if (x.abc) {
          // The correction is over: expect a move back up (or down) through the correction.
          const S = P[5];
          targets = [0.382, 0.618, 1].map((r) => ({ label: `Rebound ${pct(r)}`, price: E.p + (S.p - E.p) * r }));
          stop = E.p;
        } else {
          // Impulse over: expect a pullback into the fourth wave and beyond.
          const start = P[0];
          targets = [0.382, 0.5, 0.618].map((r) => ({ label: `Pullback ${pct(r)}`, price: E.p + (start.p - E.p) * r }));
          stop = E.p;
        }
        const item = { ...x, targets, stop, from: P[0].i, to: E.i, ago: last - E.i, points: place(P), zone: null, name: x.kind };
        // Targets lie on the far side of the end point from the stop.
        item.failed = hits(candles, E.i, x.abc ? x.up : !x.up, item.targets, stop);
        return item;
      });
    found.sort((a, b) => a.failed - b.failed || a.ago - b.ago); // live counts first
    if (forming) forming = { ...forming, from: forming.points[0].i, to: last, points: place(forming.points), zone: null, name: forming.kind, labels: forming.labels };
    return { found, forming };
  }

  return { find };
})();
