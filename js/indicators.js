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

  // ---------- Oscillators ----------
  // A simple average that skips the leading nulls.
  function smoothed(values, n) {
    const first = values.findIndex((v) => v !== null);
    if (first < 0) return values.map(() => null);
    return values.map((_, i) => null).map((_, i) => {
      if (i < first + n - 1) return null;
      let sum = 0;
      for (let j = i - n + 1; j <= i; j++) sum += values[j];
      return sum / n;
    });
  }

  // %K is where the close sits in the recent range, %D smooths it.
  function stochastic(candles, n = 14, kSmooth = 3, dSmooth = 3) {
    const highs = candles.map((c) => c.high), lows = candles.map((c) => c.low);
    const raw = candles.map((c, i) => {
      if (i < n - 1) return null;
      const hi = highest(highs, n, i), lo = lowest(lows, n, i);
      return hi === lo ? 50 : ((c.close - lo) / (hi - lo)) * 100;
    });
    const k = smoothed(raw, kSmooth);
    return { k, d: smoothed(k, dSmooth) };
  }

  // Williams %R runs from -100 (oversold) to 0 (overbought).
  function williamsR(candles, n = 14) {
    const highs = candles.map((c) => c.high), lows = candles.map((c) => c.low);
    return candles.map((c, i) => {
      if (i < n - 1) return null;
      const hi = highest(highs, n, i), lo = lowest(lows, n, i);
      return hi === lo ? -50 : ((hi - c.close) / (hi - lo)) * -100;
    });
  }

  function cci(candles, n = 20) {
    const typical = candles.map((c) => (c.high + c.low + c.close) / 3);
    const mean = sma(typical, n);
    return typical.map((t, i) => {
      if (mean[i] === null) return null;
      let deviation = 0;
      for (let j = i - n + 1; j <= i; j++) deviation += Math.abs(typical[j] - mean[i]);
      deviation /= n;
      return deviation === 0 ? 0 : (t - mean[i]) / (0.015 * deviation);
    });
  }

  // On-balance volume: volume added on up closes and taken off on down closes.
  function obv(candles) {
    let total = 0;
    return candles.map((c, i) => {
      if (i > 0) total += Math.sign(c.close - candles[i - 1].close) * (Number(c.volume) || 0);
      return total;
    });
  }

  // Money flow index: an RSI that weights each candle by volume.
  function mfi(candles, n = 14) {
    const typical = candles.map((c) => (c.high + c.low + c.close) / 3);
    return candles.map((c, i) => {
      if (i < n) return null;
      let up = 0, down = 0;
      for (let j = i - n + 1; j <= i; j++) {
        const flow = typical[j] * (Number(candles[j].volume) || 0);
        if (typical[j] > typical[j - 1]) up += flow;
        else if (typical[j] < typical[j - 1]) down += flow;
      }
      if (down === 0) return up === 0 ? 50 : 100;
      return 100 - 100 / (1 + up / down);
    });
  }

  // Wilder's average directional index with the +DI and -DI lines.
  function adx(candles, n = 14) {
    const length = candles.length;
    const plus = Array(length).fill(null), minus = Array(length).fill(null), line = Array(length).fill(null);
    let tr = 0, up = 0, down = 0, dxSum = 0, dxCount = 0, average = null;
    for (let i = 1; i < length; i++) {
      const c = candles[i], p = candles[i - 1];
      const range = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
      const upMove = c.high - p.high, downMove = p.low - c.low;
      const plusDM = upMove > downMove && upMove > 0 ? upMove : 0;
      const minusDM = downMove > upMove && downMove > 0 ? downMove : 0;
      if (i <= n) { tr += range; up += plusDM; down += minusDM; }
      else { tr = tr - tr / n + range; up = up - up / n + plusDM; down = down - down / n + minusDM; }
      if (i < n) continue;
      plus[i] = tr ? (up / tr) * 100 : 0;
      minus[i] = tr ? (down / tr) * 100 : 0;
      const sum = plus[i] + minus[i];
      const dx = sum ? (Math.abs(plus[i] - minus[i]) / sum) * 100 : 0;
      if (average === null) {
        dxSum += dx; dxCount++;
        if (dxCount === n) { average = dxSum / n; line[i] = average; }
      } else {
        average = (average * (n - 1) + dx) / n;
        line[i] = average;
      }
    }
    return { adx: line, plus, minus };
  }

  // The point of control (the price band with most volume) and the value area: the bands
  // around it, grown towards whichever side holds more, that hold `share` of all volume.
  function valueArea(bins, share = 0.7) {
    const top = Math.max(...bins);
    const poc = bins.indexOf(top);
    const total = bins.reduce((sum, v) => sum + v, 0);
    let held = bins[poc] || 0, lower = poc, upper = poc;
    while (total > 0 && held < total * share && (lower > 0 || upper < bins.length - 1)) {
      const below = lower > 0 ? bins[lower - 1] : -1;
      const above = upper < bins.length - 1 ? bins[upper + 1] : -1;
      if (above >= below) held += bins[++upper]; else held += bins[--lower];
    }
    return { poc, lower, upper };
  }

  return { valueArea, sma, ema, bollinger, rsi, macd, atr, donchian, keltner, ichimoku, supertrend, psar, stochastic, williamsR, cci, obv, mfi, adx };
})();
