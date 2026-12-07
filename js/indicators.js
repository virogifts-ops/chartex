// indicators.js — pure calculations. Each returns an array as long as the input,
// with null where there isn't enough history yet.

const Indicators = (() => {
  function sma(values, n) {
    let sum = 0;
    return values.map((v, i) => {
      sum += v;
      if (i >= n) sum -= values[i - n];
      return i >= n - 1 ? sum / n : null;
    });
  }

  // Seeded with the SMA of the first n values. Leading nulls are skipped.
  function ema(values, n) {
    const k = 2 / (n + 1);
    let count = 0, sum = 0, prev = null;
    return values.map((v) => {
      if (v === null) return null;
      count++;
      if (count <= n) {
        sum += v;
        if (count === n) prev = sum / n;
      } else {
        prev += (v - prev) * k;
      }
      return prev;
    });
  }

  function bollinger(values, n = 20, mult = 2) {
    const mid = sma(values, n);
    const upper = [], lower = [];
    mid.forEach((m, i) => {
      if (m === null) { upper.push(null); lower.push(null); return; }
      const window = values.slice(i - n + 1, i + 1);
      const sd = Math.sqrt(window.reduce((s, v) => s + (v - m) ** 2, 0) / n);
      upper.push(m + mult * sd);
      lower.push(m - mult * sd);
    });
    return { upper, mid, lower };
  }

  // Wilder's RSI.
  function rsi(values, n = 14) {
    let gain = 0, loss = 0;
    return values.map((v, i) => {
      if (i === 0) return null;
      const change = v - values[i - 1];
      const up = Math.max(change, 0), down = Math.max(-change, 0);
      if (i <= n) {
        gain += up / n;
        loss += down / n;
        if (i < n) return null;
      } else {
        gain = (gain * (n - 1) + up) / n;
        loss = (loss * (n - 1) + down) / n;
      }
      if (loss === 0) return gain === 0 ? 50 : 100;
      return 100 - 100 / (1 + gain / loss);
    });
  }

  function macd(values, fast = 12, slow = 26, signalN = 9) {
    const a = ema(values, fast), b = ema(values, slow);
    const line = values.map((_, i) => (a[i] === null || b[i] === null ? null : a[i] - b[i]));
    const signal = ema(line, signalN);
    const hist = line.map((v, i) => (signal[i] === null ? null : v - signal[i]));
    return { line, signal, hist };
  }

  // ---------- Candle-based indicators (take the candles, not just closes) ----------
  const highest = (values, n, i) => Math.max(...values.slice(i - n + 1, i + 1));
  const lowest = (values, n, i) => Math.min(...values.slice(i - n + 1, i + 1));

  // Wilder's average true range.
  function atr(candles, n = 14) {
    let prev = null;
    return candles.map((c, i) => {
      if (i === 0) return null;
      const tr = Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close));
      if (i < n) { prev = (prev ?? 0) + tr; return null; }
      prev = i === n ? (prev + tr) / n : (prev * (n - 1) + tr) / n;
      return prev;
    });
  }

  // Highest high and lowest low over n candles.
  function donchian(candles, n = 20) {
    const highs = candles.map((c) => c.high), lows = candles.map((c) => c.low);
    const upper = [], lower = [], mid = [];
    candles.forEach((_, i) => {
      if (i < n - 1) { upper.push(null); lower.push(null); mid.push(null); return; }
      const hi = highest(highs, n, i), lo = lowest(lows, n, i);
      upper.push(hi); lower.push(lo); mid.push((hi + lo) / 2);
    });
    return { upper, mid, lower };
  }

  // An EMA of the typical price with bands of a multiple of ATR.
  function keltner(candles, n = 20, atrN = 10, mult = 2) {
    const mid = ema(candles.map((c) => c.close), n);
    const range = atr(candles, atrN);
    return {
      mid,
      upper: mid.map((m, i) => (m === null || range[i] === null ? null : m + mult * range[i])),
      lower: mid.map((m, i) => (m === null || range[i] === null ? null : m - mult * range[i])),
    };
  }

  // Tenkan and Kijun lines, and the cloud edges. The cloud is normally drawn 26
  // candles ahead; here it lands on the candle 26 later, so only existing candles show it.
  function ichimoku(candles, conversion = 9, base = 26, spanB = 52, shift = 26) {
    const highs = candles.map((c) => c.high), lows = candles.map((c) => c.low);
    const middle = (n) => candles.map((_, i) => (i < n - 1 ? null : (highest(highs, n, i) + lowest(lows, n, i)) / 2));
    const tenkan = middle(conversion), kijun = middle(base), b = middle(spanB);
    const ahead = (values) => values.map((_, i) => (i >= shift ? values[i - shift] : null));
    const a = tenkan.map((t, i) => (t === null || kijun[i] === null ? null : (t + kijun[i]) / 2));
    return { tenkan, kijun, spanA: ahead(a), spanB: ahead(b) };
  }

  // A trailing stop that flips sides when price closes through it.
  function supertrend(candles, n = 10, mult = 3) {
    const range = atr(candles, n);
    const line = [], up = [];
    let upper = null, lower = null, trendUp = true;
    candles.forEach((c, i) => {
      if (range[i] === null) { line.push(null); up.push(null); return; }
      const mid = (c.high + c.low) / 2;
      const newUpper = mid + mult * range[i], newLower = mid - mult * range[i];
      const prevClose = candles[i - 1].close;
      upper = upper === null || newUpper < upper || prevClose > upper ? newUpper : upper;
      lower = lower === null || newLower > lower || prevClose < lower ? newLower : lower;
      if (trendUp && c.close < lower) trendUp = false;
      else if (!trendUp && c.close > upper) trendUp = true;
      line.push(trendUp ? lower : upper);
      up.push(trendUp);
    });
    return { line, up };
  }

  // Wilder's parabolic stop and reverse.
  function psar(candles, step = 0.02, max = 0.2) {
    if (candles.length < 2) return candles.map(() => null);
    let rising = candles[1].close >= candles[0].close;
    let sar = rising ? candles[0].low : candles[0].high;
    let extreme = rising ? candles[1].high : candles[1].low;
    let accel = step;
    const out = [null, sar];
    for (let i = 2; i < candles.length; i++) {
      sar += accel * (extreme - sar);
      if (rising) sar = Math.min(sar, candles[i - 1].low, candles[i - 2].low);
      else sar = Math.max(sar, candles[i - 1].high, candles[i - 2].high);
      const c = candles[i];
      if (rising ? c.low < sar : c.high > sar) {
        rising = !rising; sar = extreme; extreme = rising ? c.high : c.low; accel = step;
      } else if (rising ? c.high > extreme : c.low < extreme) {
        extreme = rising ? c.high : c.low; accel = Math.min(accel + step, max);
      }
      out.push(sar);
    }
    return out;
  }

  return { sma, ema, bollinger, rsi, macd, atr, donchian, keltner, ichimoku, supertrend, psar };
})();
