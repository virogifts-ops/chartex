// api.js — market data. Crypto: Binance public endpoints. Stocks: Yahoo via a proxy.

const API = (() => {
  // Yahoo blocks direct browser requests, so stocks go through a proxy.
  // '/api/yahoo' works with server.py. On static hosting, put your Worker URL here.
  const STOCK_PROXY = '/api/yahoo';

  const BINANCE_REST = 'https://data-api.binance.vision/api/v3';
  const BINANCE_WS = 'wss://data-stream.binance.vision/stream?streams=';

  async function getJSON(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
  }

  async function binanceKlines(symbol, interval, limit) {
    const q = new URLSearchParams({ symbol, interval, limit });
    const rows = await getJSON(`${BINANCE_REST}/klines?${q}`);
    return rows.map((r) => ({
      time: Math.floor(r[0] / 1000),
      open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5],
    }));
  }

  async function binanceTicker(symbol) {
    const q = new URLSearchParams({ symbol });
    const t = await getJSON(`${BINANCE_REST}/ticker/24hr?${q}`);
    return { symbol, price: +t.lastPrice, open: +t.openPrice };
  }

  // Live 24h stats for several symbols. Reconnects until close() is called.
  // The wait doubles after each failure, up to a minute, so a rate limit isn't hammered.
  function binanceTickerStream(symbols, onTick) {
    let ws, timer, failures = 0, closed = false;
    const streams = symbols.map((s) => `${s.toLowerCase()}@miniTicker`).join('/');
    const connect = () => {
      timer = null;
      ws = new WebSocket(BINANCE_WS + streams);
      ws.onmessage = (e) => {
        let d;
        try { d = JSON.parse(e.data).data; } catch { return; }
        if (!d) return;
        failures = 0; // only real data counts as a working connection
        onTick({ symbol: d.s, price: +d.c, open: +d.o });
      };
      ws.onclose = () => {
        if (closed) return;
        const wait = Math.min(1000 * 2 ** failures++, 60000);
        // Random spread so many clients don't reconnect at the same moment.
        timer = setTimeout(connect, wait * (0.5 + Math.random() / 2));
      };
    };
    // Don't sit out a long wait once the network is back.
    const retryNow = () => {
      if (!timer) return;
      clearTimeout(timer);
      connect();
    };
    window.addEventListener('online', retryNow);
    if (symbols.length) connect();
    return {
      close() {
        closed = true;
        clearTimeout(timer);
        window.removeEventListener('online', retryNow);
        if (ws) ws.close();
      },
    };
  }

  async function yahooChart(symbol, range, interval) {
    if (STOCK_PROXY.startsWith('/') && location.hostname.endsWith('github.io')) {
      throw new Error('Stocks need the Cloudflare Worker set up first (see the README)');
    }
    const q = new URLSearchParams({ symbol, range, interval });
    const json = await getJSON(`${STOCK_PROXY}?${q}`);
    const result = json.chart?.result?.[0];
    if (!result) throw new Error(json.chart?.error?.description || 'No data for that ticker');
    const quote = result.indicators.quote[0];
    const candles = (result.timestamp || [])
      .map((time, i) => ({
        time,
        open: quote.open[i], high: quote.high[i], low: quote.low[i],
        close: quote.close[i], volume: quote.volume[i] || 0,
      }))
      .filter((c) => [c.open, c.high, c.low, c.close].every(Number.isFinite));
    const m = result.meta;
    return {
      candles,
      meta: {
        symbol: m.symbol,
        name: m.shortName || m.longName || m.symbol,
        price: m.regularMarketPrice,
        prevClose: m.previousClose ?? m.chartPreviousClose,
        currency: m.currency || 'USD',
      },
    };
  }

  return { binanceKlines, binanceTicker, binanceTickerStream, yahooChart };
})();
