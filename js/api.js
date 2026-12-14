// api.js — market data. Crypto: Binance public endpoints. Stocks: Yahoo via a proxy.

const API = (() => {
  // Yahoo blocks direct browser requests, so stocks go through a proxy:
  // the Cloudflare Worker on the live site, or server.py when run locally.
  const STOCK_PROXY = location.hostname.endsWith('github.io')
    ? 'https://chartex.virogifts.workers.dev/'
    : '/api/yahoo';

  const BINANCE_REST = 'https://data-api.binance.vision/api/v3';
  const BINANCE_WS = 'wss://data-stream.binance.vision/stream?streams=';
  const historyCache = new Map();

  async function getJSON(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
  }

  async function binanceKlines(symbol, interval, limit, allHistory = false, before) {
    const pageSize = Math.min(1000, Number(limit) || 1000);
    const fetchPage = async (endTime) => {
      const q = new URLSearchParams({ symbol, interval, limit: pageSize });
      if (Number.isFinite(endTime)) q.set('endTime', String(endTime));
      return getJSON(`${BINANCE_REST}/klines?${q}`);
    };
    let rows = await fetchPage(before);
    if (allHistory) {
      // Binance caps each response at 1,000 candles. Page backwards by open time
      // until the pair's first available candle, so long-term charts aren't
      // silently truncated to the latest ~2.7 years of daily data.
      // Daily pages are a fixed 1,000 days apart, so several are requested at once.
      const BATCH = 4;
      const span = pageSize * 86400000;
      let pages = 0;
      let more = rows.length === pageSize;
      while (more && pages < 120) {
        const oldest = rows[0][0];
        const batch = await Promise.all(Array.from({ length: BATCH }, (_, k) => fetchPage(oldest - 1 - k * span)));
        pages += BATCH;
        const seen = new Set(rows.map((r) => r[0]));
        const older = batch.flat().filter((r) => !seen.has(r[0])).sort((a, b) => a[0] - b[0]);
        if (!older.length) break;
        rows = older.concat(rows);
        more = batch.every((page) => page.length === pageSize);
      }
    }
    return rows.map((r) => ({
      time: Math.floor(r[0] / 1000),
      open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5],
      // Binance kline field 9 is taker-buy base-asset volume.
      buyVolume: +r[9],
      sellVolume: Math.max(0, +r[5] - +r[9]),
      delta: 2 * +r[9] - +r[5],
    }));
  }

  // Bitstamp has BTC/USD daily OHLC history predating Binance's BTC/USDT listing.
  // Use it only to backfill the older portion, then join to native Binance candles.
  async function bitstampBtcDailyBefore(beforeTime) {
    const firstAvailable = 1313625600; // 2011-08-18, earliest Bitstamp BTC/USD history
    let end = Math.floor(beforeTime) - 1;
    const candles = [];
    let pages = 0;
    while (end > firstAvailable && pages++ < 12) {
      const q = new URLSearchParams({ step: '86400', limit: '1000', end: String(end) });
      const json = await getJSON(`https://www.bitstamp.net/api/v2/ohlc/btcusd/?${q}`);
      const rows = json.data?.ohlc || [];
      if (!rows.length) break;
      const page = rows.map((r) => ({
        time: Number(r.timestamp), open: Number(r.open), high: Number(r.high),
        low: Number(r.low), close: Number(r.close), volume: Number(r.volume || 0),
      })).filter((c) => [c.time,c.open,c.high,c.low,c.close].every(Number.isFinite));
      if (!page.length) break;
      candles.unshift(...page);
      const oldest = page[0].time;
      if (oldest <= firstAvailable || oldest >= end) break;
      end = oldest - 1;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return candles;
  }

  // Bitcoin's daily prices before Binance existed, from Bitstamp.
  async function bitstampViaProxy(start, end) {
    const candles = [];
    for (let from = start; from < end;) {
      const q = new URLSearchParams({ bitstamp: 'btcusd', start: from });
      const rows = (await getJSON(`${STOCK_PROXY}?${q}`)).data?.ohlc;
      if (!rows) throw new Error('Older prices unavailable');
      const next = rows
        .map((r) => ({ time: +r.timestamp, open: +r.open, high: +r.high, low: +r.low, close: +r.close, volume: +r.volume }))
        .filter((c) => c.time >= from && [c.open, c.high, c.low, c.close].every((n) => n > 0));
      if (!next.length) break;
      candles.push(...next);
      from = next.at(-1).time + 86400;
    }
    return candles;
  }

  // Daily candles from before the coin was listed on Binance.
  async function olderDaily(symbol, first) {
    if (symbol === 'BTCUSDT') {
      // Directly first; through the stock proxy if the browser is refused.
      let older = [];
      try { older = await bitstampBtcDailyBefore(first.time); } catch { /* try the proxy */ }
      if (!older.length) older = await bitstampViaProxy(1313625600, first.time);
      return older.filter((c) => c.time < first.time);
    }
    const base = symbol.slice(0, -4);
    const { candles } = await yahooChart(`${base}-USD`, 'max', '1d');
    // Different coins can share a ticker, so the prices must match where they overlap.
    const same = candles.find((c) => c.time >= first.time && c.time < first.time + 3 * 86400);
    if (!same || Math.abs(same.close / first.close - 1) > 0.1) return [];
    // Yahoo counts crypto volume in dollars, not coins, so it is left out.
    return candles.filter((c) => c.time < first.time).map((c) => ({ ...c, volume: 0 }));
  }

  async function cryptoDailyHistory(symbol) {
    if (!historyCache.has(symbol)) {
      // The long history rarely changes, so a copy kept on this device is used first.
      const saved = await Cache.get(`daily:${symbol}`);
      if (saved?.length > 100) historyCache.set(symbol, Promise.resolve(saved));
    }
    if (historyCache.has(symbol)) {
      // Past candles are kept; the latest are fetched again so they stay current.
      const kept = await historyCache.get(symbol);
      const fresh = await binanceKlines(symbol, '1d', 100);
      if (!fresh.length) return kept;
      const all = [...kept.filter((c) => c.time < fresh[0].time), ...fresh];
      historyCache.set(symbol, Promise.resolve(all));
      Cache.set(`daily:${symbol}`, all);
      return all;
    }
    const pending = (async () => {
      const recent = await binanceKlines(symbol, '1d', 1000, true);
      if (!symbol.endsWith('USDT') || !recent.length) return recent;
      // Binance already provides the full available listing history for altcoins.
      // Avoid a second Yahoo lookup here: it is slower and can delay chart rendering.
      // BTC alone needs its separate pre-exchange historical backfill.
      let all = recent;
      if (symbol === 'BTCUSDT') {
        try {
          all = [...await olderDaily(symbol, recent[0]), ...recent];
        } catch (error) {
          console.warn('Older BTC prices unavailable; showing Binance history.', error);
        }
      }
      Cache.set(`daily:${symbol}`, all);
      return all;
    })();
    historyCache.set(symbol, pending);
    try { return await pending; }
    catch (error) { historyCache.delete(symbol); throw error; }
  }

  // Every coin that currently trades against USDT.
  async function binanceCoins() {
    let symbols;
    try {
      const info = await getJSON(`${BINANCE_REST}/exchangeInfo?symbolStatus=TRADING&showPermissionSets=false`);
      symbols = info.symbols.map((s) => s.symbol);
    } catch {
      symbols = (await getJSON(`${BINANCE_REST}/ticker/price`)).map((t) => t.symbol);
    }
    return symbols.filter((s) => s.length > 4 && s.endsWith('USDT')).map((s) => s.slice(0, -4));
  }

  async function yahooSearch(text) {
    const json = await getJSON(`${STOCK_PROXY}?${new URLSearchParams({ search: text })}`);
    if (!Array.isArray(json.quotes)) throw new Error('Search unavailable');
    return json.quotes
      .filter((q) => /^[A-Z0-9.^=-]{1,15}$/.test(q.symbol || ''))
      .map((q) => ({ symbol: q.symbol, name: q.shortname || q.longname || '', exchange: q.exchDisp || q.exchange || '' }));
  }

  async function binanceTicker(symbol) {
    const q = new URLSearchParams({ symbol });
    const t = await getJSON(`${BINANCE_REST}/ticker/24hr?${q}`);
    return { symbol, price: +t.lastPrice, open: +t.openPrice };
  }

  // 24h stats for a whole watchlist in one request, for coins the live stream is quiet about.
  // A coin Binance doesn't know is skipped instead of failing the rest.
  async function binanceTickers(symbols) {
    if (!symbols.length) return [];
    const out = [];
    for (let i = 0; i < symbols.length; i += 100) {
      const group = symbols.slice(i, i + 100);
      try {
        const q = new URLSearchParams({ symbols: JSON.stringify(group) });
        const rows = await getJSON(`${BINANCE_REST}/ticker/24hr?${q}`);
        out.push(...rows.map((t) => ({ symbol: t.symbol, price: +t.lastPrice, open: +t.openPrice })));
      } catch {
        const each = await Promise.allSettled(group.map(binanceTicker));
        out.push(...each.filter((r) => r.status === 'fulfilled').map((r) => r.value));
      }
    }
    return out.filter((t) => Number.isFinite(t.price) && t.price > 0);
  }

  // Live 24h stats for several symbols. Reconnects until close() is called.
  // The wait doubles after each failure, up to a minute, so a rate limit isn't hammered.
  function binanceTickerStream(symbols, onTick) {
    // Long watchlists are spread over several connections.
    const groups = [];
    for (let i = 0; i < symbols.length; i += 150) groups.push(symbols.slice(i, i + 150));
    const streams = groups.map((group) => oneStream(group, onTick));
    return { close: () => streams.forEach((s) => s.close()) };
  }

  function oneStream(symbols, onTick) {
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
    const query = (span) => `${STOCK_PROXY}?${new URLSearchParams({ symbol, interval, ...span })}`;
    let json;
    if (range === 'max') {
      // Asking from 1900 keeps full detail; Yahoo can thin out its own 'max' range.
      try {
        json = await getJSON(query({ period1: -2208988800 }));
      } catch {
        json = await getJSON(query({ range }));
      }
    } else json = await getJSON(query({ range }));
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

  async function marketNews(symbol, market) {
    // Yahoo's multi-word crypto searches (e.g. "BTC cryptocurrency") often
    // return no stories. Resolve the actual Yahoo Finance ticker first.
    const baseSymbol = String(symbol).trim().toUpperCase().replace(/USDT$/, '').replace(/USD$/, '');
    const cryptoNames = {
      BTC: 'Bitcoin', ETH: 'Ethereum', BNB: 'BNB', XRP: 'XRP',
      SOL: 'Solana', DOGE: 'Dogecoin', ADA: 'Cardano', TRX: 'TRON',
      LINK: 'Chainlink', AVAX: 'Avalanche', DOT: 'Polkadot', LTC: 'Litecoin',
      BCH: 'Bitcoin Cash', XLM: 'Stellar', TON: 'Toncoin', SHIB: 'Shiba Inu',
      SUI: 'Sui', HBAR: 'Hedera', XMR: 'Monero', ETC: 'Ethereum Classic',
      NEAR: 'NEAR Protocol', APT: 'Aptos', ICP: 'Internet Computer',
      FIL: 'Filecoin', ATOM: 'Cosmos', ARB: 'Arbitrum', OP: 'Optimism',
      UNI: 'Uniswap', AAVE: 'Aave', MKR: 'Maker', PEPE: 'Pepe',
      WIF: 'dogwifhat', INJ: 'Injective', RENDER: 'Render'
    };
    const queries = market === 'crypto'
      ? [...new Set([cryptoNames[baseSymbol], `${baseSymbol} cryptocurrency`, `${baseSymbol}-USD`].filter(Boolean))]
      : [symbol];
    const articles = [];
    const seen = new Set();
    for (const query of queries) {
      const json = await getJSON(`${STOCK_PROXY}?${new URLSearchParams({ news: query })}`);
      for (const item of Array.isArray(json.news) ? json.news : []) {
        const rawTime = item.providerPublishTime ?? item.pubDate ?? item.publishedAt ?? 0;
        const parsedTime = typeof rawTime === 'number'
          ? (rawTime > 1e12 ? Math.floor(rawTime / 1000) : rawTime)
          : Math.floor(Date.parse(rawTime) / 1000);
        const article = {
          title: item.title || '',
          publisher: item.publisher || item.provider?.displayName || 'News',
          url: item.link || item.canonicalUrl?.url || item.clickThroughUrl?.url || '',
          published: Number.isFinite(parsedTime) ? parsedTime : 0,
          summary: item.summary || item.description || '',
        };
        if (!article.title || !(article.url.startsWith('https://') || article.url.startsWith('http://')) || seen.has(article.url)) continue;
        seen.add(article.url);
        articles.push(article);
      }
      if (articles.length >= 10 || market !== 'crypto') break;
    }
    return articles.slice(0, 10);
  }

  return { binanceCoins, yahooSearch, binanceKlines, cryptoDailyHistory, binanceTicker, binanceTickers, binanceTickerStream, yahooChart, marketNews };
})();
