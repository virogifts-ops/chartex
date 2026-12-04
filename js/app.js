// app.js — UI state and wiring.

(() => {
  // ---------- Config ----------
  const RANGES = {
    '1H': { label: 'past hour',  crypto: ['1m', 60],  stocks: ['1d', '1m'], tail: 60 },
    '1D': { label: 'today',      crypto: ['5m', 288], stocks: ['1d', '5m'] },
    '1W': { label: 'past week',  crypto: ['1h', 168], stocks: ['5d', '30m'] },
    '1M': { label: 'past month', crypto: ['4h', 180], stocks: ['1mo', '1d'] },
    '1Y': { label: 'past year',  crypto: ['1d', 365], stocks: ['1y', '1d'] },
  };
  const DEFAULTS = {
    crypto: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'],
    stocks: ['AAPL', 'MSFT', 'NVDA', 'TSLA'],
  };

  // ---------- Storage ----------
  const load = () => {
    try { return JSON.parse(localStorage.getItem('chartex')) || {}; } catch { return {}; }
  };
  const saved = load();
  const state = {
    market: saved.market === 'stocks' ? 'stocks' : 'crypto',
    range: RANGES[saved.range] ? saved.range : '1D',
    type: saved.type === 'candles' ? 'candles' : 'line',
    lists: { ...DEFAULTS, ...saved.lists },
    selected: { crypto: 'BTCUSDT', stocks: 'AAPL', ...saved.selected },
    indicators: { volume: true, sma: false, ema: false, bb: false, rsi: false, macd: false, ...saved.indicators },
    quotes: {},      // symbol -> { price, base, currency }
    candles: [],
    meta: null,
    request: 0,      // ignores responses that arrive out of order
    stream: null,
    chart: null,
  };
  const save = () => {
    const { market, range, type, lists, selected, indicators } = state;
    try { localStorage.setItem('chartex', JSON.stringify({ market, range, type, lists, selected, indicators })); } catch { /* storage unavailable */ }
  };

  const $ = (id) => document.getElementById(id);
  const current = () => state.selected[state.market];
  const label = (s) => (s.endsWith('USDT') ? s.slice(0, -4) : s);

  // ---------- Formatting ----------
  function fmtMoney(n, currency = 'USD') {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const max = abs >= 1000 ? 2 : abs >= 1 || abs === 0 ? 4 : 8;
    const digits = { minimumFractionDigits: 2, maximumFractionDigits: max };
    // London shares are quoted in pence (GBp), which Intl would read as pounds.
    if (currency === 'GBp') return `${n.toLocaleString('en-GB', digits)}p`;
    try {
      return n.toLocaleString('en-US', { style: 'currency', currency, ...digits });
    } catch {
      return n.toFixed(2);
    }
  }
  const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
  const fmtVolume = (n) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

  // ---------- Rendering ----------
  function setStatus(text, isError = false) {
    $('status').textContent = text;
    $('status').classList.toggle('error', isError);
  }

  function paintChange(el, diff) {
    el.classList.toggle('up', diff >= 0);
    el.classList.toggle('down', diff < 0);
  }

  function renderWatchlist() {
    $('watchlist').replaceChildren(...state.lists[state.market].map((symbol) => {
      const btn = document.createElement('button');
      btn.dataset.symbol = symbol;
      btn.classList.toggle('active', symbol === current());
      for (const cls of ['wl-sym', 'wl-price', 'wl-chg']) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = cls === 'wl-sym' ? label(symbol) : '—';
        btn.append(span);
      }
      btn.onclick = () => select(symbol);
      return btn;
    }));
    state.lists[state.market].forEach(renderRow);
  }

  function renderRow(symbol) {
    const q = state.quotes[symbol];
    const btn = [...$('watchlist').children].find((b) => b.dataset.symbol === symbol);
    if (!q || !btn) return;
    btn.querySelector('.wl-price').textContent = fmtMoney(q.price, q.currency);
    if (q.base > 0) {
      const chg = btn.querySelector('.wl-chg');
      chg.textContent = fmtPct((q.price / q.base - 1) * 100);
      paintChange(chg, q.price - q.base);
    }
  }

  function renderHeader() {
    const symbol = current();
    const isCrypto = state.market === 'crypto';
    const quote = state.quotes[symbol];
    const first = state.candles[0];
    const price = quote?.price ?? state.candles.at(-1)?.close;
    const currency = quote?.currency;
    // 1D compares with the 24h open (crypto) or previous close (stocks);
    // other ranges compare with the first candle on the chart.
    const base = state.range === '1D' ? quote?.base : first?.open;

    $('asset-name').textContent = isCrypto ? `${label(symbol)} / USDT` : state.meta?.name || symbol;
    $('current-price').textContent = fmtMoney(price, currency);
    $('period-label').textContent = state.range === '1D' && isCrypto ? 'past 24h' : RANGES[state.range].label;

    const change = $('price-change');
    if (Number.isFinite(price) && base > 0) {
      const diff = price - base;
      $('change-text').textContent = `${diff >= 0 ? '+' : ''}${fmtMoney(diff, currency)} (${fmtPct((diff / base) * 100)})`;
      paintChange(change, diff);
      Charts.setTrend(state.chart, diff >= 0);
    } else {
      $('change-text').textContent = '—';
      change.classList.remove('up', 'down');
    }
  }

  function renderStats() {
    const c = state.candles;
    const money = (n) => fmtMoney(n, state.quotes[current()]?.currency);
    $('stat-open').textContent = c.length ? money(c[0].open) : '—';
    $('stat-high').textContent = c.length ? money(Math.max(...c.map((x) => x.high))) : '—';
    $('stat-low').textContent = c.length ? money(Math.min(...c.map((x) => x.low))) : '—';
    $('stat-volume').textContent = c.length ? fmtVolume(c.reduce((sum, x) => sum + x.volume, 0)) : '—';
  }

  function renderControls() {
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.market === state.market));
    $('timeframes').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.range === state.range));
    $('type-btn').textContent = state.type === 'line' ? 'Candles' : 'Line';
    $('search-input').placeholder = state.market === 'crypto' ? 'Add coin, e.g. DOGE' : 'Add ticker, e.g. VOD.L';
  }

  // ---------- Chart ----------
  function showCandles() {
    Charts.setData(state.chart, state.candles);
    Draw.setContext(`${state.market}:${current()}`, state.candles);
  }

  function applyIndicators() {
    $('indicators').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', state.indicators[b.dataset.ind]);
    });
    $('panel-rsi').hidden = !state.indicators.rsi;
    $('panel-macd').hidden = !state.indicators.macd;
    Charts.setIndicators(state.chart, state.indicators);
    Draw.refresh();
  }

  function showTool(tool, hint) {
    $('tools').querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    $('draw-hint').textContent = hint;
  }

  // ---------- Data ----------
  async function fetchData(market, symbol, range) {
    const cfg = RANGES[range];
    if (market === 'crypto') {
      const candles = await API.binanceKlines(symbol, ...cfg.crypto);
      return { candles, meta: null };
    }
    const data = await API.yahooChart(symbol, ...cfg.stocks);
    if (cfg.tail) data.candles = data.candles.slice(-cfg.tail);
    return data;
  }

  async function loadChart({ silent = false } = {}) {
    const request = ++state.request;
    const { market, range } = state;
    const symbol = current();
    if (!silent) {
      state.candles = [];
      state.meta = null;
      showCandles();
      renderHeader();
      renderStats();
      setStatus(`Loading ${label(symbol)}…`);
    }
    try {
      const { candles, meta } = await fetchData(market, symbol, range);
      if (request !== state.request) return;
      state.candles = candles;
      state.meta = meta;
      if (meta) {
        // Previous close is only the daily figure on a one-day request.
        const oneDay = range === '1D' || range === '1H';
        const base = oneDay ? meta.prevClose : state.quotes[symbol]?.base;
        state.quotes[symbol] = { price: meta.price, base, currency: meta.currency };
        renderRow(symbol);
      }
      showCandles();
      renderHeader();
      renderStats();
      setStatus(candles.length ? `Updated ${new Date().toLocaleTimeString()}` : 'No trades in this period.');
    } catch (err) {
      if (request === state.request) setStatus(`Couldn't load ${label(symbol)}: ${err.message}`, true);
    }
  }

  // Daily quotes for the stock watchlist.
  function loadStockQuotes() {
    state.lists.stocks.forEach(async (symbol) => {
      try {
        const { meta } = await API.yahooChart(symbol, '1d', '5m');
        state.quotes[symbol] = { price: meta.price, base: meta.prevClose, currency: meta.currency };
        renderRow(symbol);
        if (state.market === 'stocks' && symbol === current()) renderHeader();
      } catch { /* the row keeps its last value */ }
    });
  }

  function startCryptoStream() {
    state.stream?.close();
    state.stream = API.binanceTickerStream(state.lists.crypto, (tick) => {
      state.quotes[tick.symbol] = { price: tick.price, base: tick.open };
      if (state.market !== 'crypto') return;
      renderRow(tick.symbol);
      if (tick.symbol === current()) renderHeader();
    });
  }

  // ---------- Actions ----------
  function select(symbol) {
    state.selected[state.market] = symbol;
    save();
    renderWatchlist();
    loadChart();
  }

  async function addSymbol(raw) {
    const market = state.market;
    let symbol = raw.trim().toUpperCase();
    if (!/^[A-Z0-9.^=-]{1,15}$/.test(symbol)) return setStatus('Enter a valid symbol.', true);
    if (market === 'crypto' && !(symbol.length > 4 && symbol.endsWith('USDT'))) symbol += 'USDT';

    if (!state.lists[market].includes(symbol)) {
      setStatus(`Checking ${label(symbol)}…`);
      try {
        if (market === 'crypto') {
          const { price, open } = await API.binanceTicker(symbol);
          state.quotes[symbol] = { price, base: open };
        } else {
          await API.yahooChart(symbol, '1d', '5m');
        }
      } catch (err) {
        return setStatus(`Couldn't add ${label(symbol)}: ${err.message}`, true);
      }
      state.lists[market] = [...state.lists[market], symbol];
      if (market === 'crypto') startCryptoStream();
    }
    $('search-input').value = '';
    state.selected[market] = symbol;
    save();
    if (state.market === market) {
      renderWatchlist();
      loadChart();
      if (market === 'stocks') loadStockQuotes();
    }
  }

  function removeCurrent() {
    const list = state.lists[state.market];
    if (list.length === 1) return setStatus('Keep at least one symbol in the list.', true);
    const symbol = current();
    state.lists[state.market] = list.filter((s) => s !== symbol);
    if (state.market === 'crypto') startCryptoStream();
    select(state.lists[state.market][0]);
  }

  function switchMarket(market) {
    if (market === state.market) return;
    state.market = market;
    save();
    renderControls();
    renderWatchlist();
    loadChart();
    if (market === 'stocks') loadStockQuotes();
  }

  // ---------- Init ----------
  function init() {
    state.chart = Charts.create({ price: $('chart'), rsi: $('rsi-chart'), macd: $('macd-chart') });
    Charts.setType(state.chart, state.type);
    Draw.init(state.chart, $('draw-layer'), showTool);
    applyIndicators();

    $('indicators').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.indicators[b.dataset.ind] = !state.indicators[b.dataset.ind];
        save();
        applyIndicators();
      };
    });
    $('tools').querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => Draw.setTool(b.dataset.tool); });
    $('undo-btn').onclick = Draw.undo;
    $('clear-btn').onclick = Draw.clear;

    $('tabs').querySelectorAll('button').forEach((b) => { b.onclick = () => switchMarket(b.dataset.market); });
    $('timeframes').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.range = b.dataset.range;
        save();
        renderControls();
        loadChart();
      };
    });
    $('type-btn').onclick = () => {
      state.type = state.type === 'line' ? 'candles' : 'line';
      Charts.setType(state.chart, state.type);
      Draw.refresh();
      save();
      renderControls();
    };
    $('remove-btn').onclick = removeCurrent;
    $('search-form').onsubmit = (e) => {
      e.preventDefault();
      addSymbol($('search-input').value);
    };

    renderControls();
    renderWatchlist();
    startCryptoStream();
    loadChart();
    if (state.market === 'stocks') loadStockQuotes();

    setInterval(() => {
      if (document.hidden) return;
      loadChart({ silent: true });
      if (state.market === 'stocks') loadStockQuotes();
    }, 60_000);
  }

  init();
})();
