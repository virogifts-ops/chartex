// levels.js — automatic support and resistance, and RSI divergence.

const Levels = (() => {
  const SWING = 5;       // candles either side of a turning point
  const TOLERANCE = 0.004; // turning points within 0.4% of each other count as one level
  const KEEP = 6;        // levels returned, nearest the current price first

  // Turning points that price has respected more than once are grouped into levels.
  function support(candles) {
    if (candles.length < SWING * 4) return [];
    const price = candles.at(-1).close;
    const groups = [];
    for (const point of Harmonics.pivots(candles, SWING)) {
      const group = groups.find((g) => Math.abs(g.price - point.p) / g.price <= TOLERANCE);
      if (group) {
        group.touches++;
        group.price = (group.price * (group.touches - 1) + point.p) / group.touches;
        group.last = Math.max(group.last, point.i);
      } else groups.push({ price: point.p, touches: 1, last: point.i, first: point.i });
    }
    return groups
      .filter((g) => g.touches >= 2)
      .sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price))
      .slice(0, KEEP)
      .map((g) => ({ price: g.price, touches: g.touches, above: g.price > price, from: candles[g.first].time }));
  }

  // Regular divergence: price makes a new extreme but RSI does not follow it.
  function divergence(candles, rsi) {
    const found = [];
    const swings = Harmonics.pivots(candles, SWING).filter((p) => rsi[p.i] !== null && rsi[p.i] !== undefined);
    for (const high of [true, false]) {
      const same = swings.filter((p) => p.high === high);
      for (let k = 1; k < same.length; k++) {
        const a = same[k - 1], b = same[k];
        if (b.i - a.i > 60) continue;
        const bearish = high && b.p > a.p && rsi[b.i] < rsi[a.i] - 2;
        const bullish = !high && b.p < a.p && rsi[b.i] > rsi[a.i] + 2;
        if (bearish || bullish) found.push({ bullish, a: { t: candles[a.i].time, p: a.p }, b: { t: candles[b.i].time, p: b.p } });
      }
    }
    return found.slice(-8);
  }

  return { support, divergence };
})();
