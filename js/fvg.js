// fvg.js — Fair Value Gaps: price jumped so fast that the first and third candle of
// a three-candle run leave a gap the middle one never traded in. The gap stays
// open until price trades back through it. This lists the gaps still open.

const FVG = (() => {
  const MIN = 0.3;    // smallest gap, as a share of the usual candle size
  const KEEP = 40;    // how many open gaps to return
  const LOOKBACK = 14;

  function find(candles) {
    const open = [];
    let range = 0; // running sum of candle sizes
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      // Price returning into a gap closes it from that side. Through the far side, it's gone.
      for (let k = open.length - 1; k >= 0; k--) {
        const g = open[k];
        if (g.born >= i) continue;
        if (g.bullish) {
          if (c.low <= g.bottom) open.splice(k, 1);
          else if (c.low < g.top) g.top = c.low;
        } else if (c.high >= g.top) open.splice(k, 1);
        else if (c.high > g.bottom) g.bottom = c.high;
      }
      range += c.high - c.low;
      if (i >= LOOKBACK) range -= candles[i - LOOKBACK].high - candles[i - LOOKBACK].low;
      if (i < 2) continue;
      const a = candles[i - 2];
      const usual = range / Math.min(i + 1, LOOKBACK);
      let gap = null;
      if (c.low > a.high && c.low - a.high >= usual * MIN) gap = { bullish: true, bottom: a.high, top: c.low };
      else if (c.high < a.low && a.low - c.high >= usual * MIN) gap = { bullish: false, bottom: c.high, top: a.low };
      if (gap) open.push({ ...gap, born: i, from: candles[i - 1].time });
    }
    return open.slice(-KEEP).map(({ bullish, top, bottom, from }) => ({ bullish, top, bottom, from }));
  }

  return { find };
})();
