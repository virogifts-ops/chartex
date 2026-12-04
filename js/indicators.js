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

  return { sma, ema, bollinger, rsi, macd };
})();
