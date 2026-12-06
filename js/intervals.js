// intervals.js — candle sizes. Each says what to fetch and how to combine it.
// crypto: [Binance interval, limit]   stocks: [Yahoo interval, Yahoo range]
// secs / months: bucket size when candles have to be combined.

const Intervals = (() => {
  const ALL = {
    '1m':  { crypto: ['1m', 1000],  stocks: ['1m', '5d'] },
    '3m':  { crypto: ['3m', 1000],  stocks: ['1m', '5d'], stockSecs: 180 },
    '5m':  { crypto: ['5m', 1000],  stocks: ['5m', '1mo'] },
    '15m': { crypto: ['15m', 1000], stocks: ['15m', '1mo'] },
    '30m': { crypto: ['30m', 1000], stocks: ['30m', '1mo'] },
    '1h':  { crypto: ['1h', 1000],  stocks: ['60m', '2y'] },
    '2h':  { crypto: ['2h', 1000],  stocks: ['60m', '2y'], stockSecs: 7200 },
    '4h':  { crypto: ['4h', 1000],  stocks: ['60m', '2y'], stockSecs: 14400 },
    '1D':  { crypto: ['1d', 1000],  stocks: ['1d', 'max'] },
    '1W':  { crypto: ['1w', 1000],  stocks: ['1wk', 'max'] },
    '1M':  { crypto: ['1M', 1000],  stocks: ['1mo', 'max'] },
    '3M':  { crypto: ['1M', 1000],  stocks: ['1mo', 'max'], months: 3 },
    '6M':  { crypto: ['1M', 1000],  stocks: ['1mo', 'max'], months: 6 },
    '1Y':  { crypto: ['1M', 1000],  stocks: ['1mo', 'max'], months: 12 },
    '3Y':  { crypto: ['1M', 1000],  stocks: ['1mo', 'max'], months: 36 },
  };

  function combine(candles, key) {
    const out = [];
    let last;
    for (const c of candles) {
      const k = key(c.time);
      if (k !== last) {
        out.push({ ...c });
        last = k;
      } else {
        const bar = out[out.length - 1];
        bar.high = Math.max(bar.high, c.high);
        bar.low = Math.min(bar.low, c.low);
        bar.close = c.close;
        bar.volume += c.volume;
        // Preserve aggressor-side volume when candles are combined.
        bar.buyVolume = Number.isFinite(bar.buyVolume) && Number.isFinite(c.buyVolume) ? bar.buyVolume + c.buyVolume : null;
        bar.sellVolume = Number.isFinite(bar.sellVolume) && Number.isFinite(c.sellVolume) ? bar.sellVolume + c.sellVolume : null;
        bar.delta = Number.isFinite(bar.delta) && Number.isFinite(c.delta) ? bar.delta + c.delta : null;
      }
    }
    return out;
  }

  function build(candles, name, market) {
    const { months, stockSecs } = ALL[name];
    if (market === 'crypto' && name === '1W') {
      // Aggregate daily history into UTC Monday-start weeks.
      return combine(candles, (t) => {
        const d = new Date(t * 1000);
        const day = (d.getUTCDay() + 6) % 7;
        return Math.floor((t - day * 86400) / 604800);
      });
    }
    if (market === 'crypto' && name === '1M') {
      return combine(candles, (t) => {
        const d = new Date(t * 1000);
        return d.getUTCFullYear() * 12 + d.getUTCMonth();
      });
    }
    if (months) {
      // +12h so exchanges east of UTC don't fall into the previous month.
      return combine(candles, (t) => {
        const d = new Date((t + 43200) * 1000);
        return Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months);
      });
    }
    if (market !== 'crypto' && stockSecs) return combine(candles, (t) => Math.floor(t / stockSecs));
    return candles;
  }

  return { ALL, build };
})();
