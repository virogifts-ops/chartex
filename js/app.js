// app.js — UI state and wiring.

(() => {
  // ---------- Config ----------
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
    interval: Intervals.ALL[saved.interval] ? saved.interval : '1D',
    type: saved.type === 'candles' ? 'candles' : 'line',
    lists: { ...DEFAULTS, ...saved.lists },
    selected: { crypto: 'BTCUSDT', stocks: 'AAPL', ...saved.selected },
    indicators: { volume: true, sma: false, ema: false, bb: false, rsi: false, macd: false, ...saved.indicators },
    ratio: false,
    quotes: {},      // symbol -> { price, base, currency }
    candles: [],
    meta: null,
    request: 0,      // ignores responses that arrive out of order
    stream: null,
    chart: null,
  };
  const save = () => {
    const { market, interval, type, lists, selected, indicators } = state;
    try { localStorage.setItem('chartex', JSON.stringify({ market, interval, type, lists, selected, indicators })); } catch { /* storage unavailable */ }
  };

  const $ = (id) => document.getElementById(id);
  const current = () => state.selected[state.market];
  const label = (s) => (s.endsWith('USDT') ? s.slice(0, -4) : s);
  // The symbol on the chart: the selected one, or its BTC pair in ratio mode.
  const canRatio = () => state.market === 'crypto' && current() !== 'BTCUSDT' && current().endsWith('USDT');
  const charted = () => (state.ratio && canRatio() ? `${label(current())}BTC` : current());

  // ---------- Formatting ----------
  function fmtMoney(n, currency = 'USD') {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const max = abs >= 1000 ? 2 : abs >= 1 || abs === 0 ? 4 : 8;
    const digits = { minimumFractionDigits: 2, maximumFractionDigits: max };
    // London shares are quoted in pence (GBp), which Intl would read as pounds.
    if (currency === 'BTC') return `${n.toFixed(8)} BTC`;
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
    const symbol = charted();
    const isCrypto = state.market === 'crypto';
    const inBtc = symbol !== current();
    const quote = state.quotes[symbol];
    const price = quote?.price ?? state.candles.at(-1)?.close;
    const currency = inBtc ? 'BTC' : quote?.currency || state.meta?.currency;
    const base = quote?.base; // 24h open (crypto) or previous close (stocks)

    $('asset-name').textContent = isCrypto ? `${label(current())} / ${inBtc ? 'BTC' : 'USDT'}` : state.meta?.name || symbol;
    $('current-price').textContent = fmtMoney(price, currency);
    $('period-label').textContent = isCrypto ? 'past 24h' : 'today';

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
    const bar = state.candles.at(-1);
    const currency = charted() !== current() ? 'BTC' : state.quotes[current()]?.currency || state.meta?.currency;
    const money = (n) => fmtMoney(n, currency);
    $('stat-open').textContent = bar ? money(bar.open) : '—';
    $('stat-high').textContent = bar ? money(bar.high) : '—';
    $('stat-low').textContent = bar ? money(bar.low) : '—';
    $('stat-volume').textContent = bar ? fmtVolume(bar.volume) : '—';
  }

  function renderCard() {
    const symbol = current();
    const key = `${state.market}:${symbol}`;
    const quote = state.quotes[symbol];
    const amount = Extras.holding(key);
    const alert = Extras.alertFor(key);
    $('holding-label').textContent = `Holdings · ${Extras.active().name}`;
    $('holding-value').textContent = amount
      ? `${amount} ${label(symbol)} · ${quote ? fmtMoney(amount * quote.price, quote.currency) : '—'}`
      : 'None';
    $('alert-value').textContent = alert
      ? `${alert.above ? 'At or above' : 'At or below'} ${fmtMoney(alert.target, quote?.currency)}`
      : 'None';
  }

  // Runs on every new quote.
  function onQuote(market, symbol) {
    const quote = state.quotes[symbol];
    const hit = Extras.check(`${market}:${symbol}`, quote.price);
    if (hit) {
      const message = `${label(symbol)} reached ${fmtMoney(hit.target, quote.currency)}`;
      $('banner-text').textContent = message;
      $('banner').hidden = false;
      Extras.notify(message);
    }
    if (market !== state.market) return;
    renderRow(symbol);
    if (symbol === charted()) renderHeader();
    if (symbol === current()) renderCard();
  }

  function openEditor() {
    const symbol = current();
    const key = `${state.market}:${symbol}`;
    const currency = state.quotes[symbol]?.currency;
    $('editor').dataset.key = key;
    $('editor').dataset.symbol = symbol;
    $('editor').returnValue = '';
    $('editor-title').textContent = label(symbol);
    $('alert-label').textContent = `Alert price (${currency === 'GBp' ? 'pence' : currency || 'USD'})`;
    Amount.setup($('input-mode'), $('input-holding'), state.market);
    $('input-holding').value = Extras.holding(key) || '';
    $('input-alert').value = Extras.alertFor(key)?.target || '';
    $('editor').showModal();
  }

  async function saveEditor() {
    const { key, symbol } = $('editor').dataset;
    if ($('editor').returnValue !== 'save') return;
    const target = Number($('input-alert').value);
    const price = state.quotes[symbol]?.price;
    const entered = Number($('input-holding').value);
    const mode = $('input-mode').value;
    let failed = '';
    try {
      let quote = state.quotes[symbol];
      // The live stream may not have sent this coin's price yet.
      if (!quote && mode !== 'units' && key.startsWith('crypto:')) quote = await API.binanceTicker(symbol);
      Extras.setHolding(key, entered > 0 ? await Amount.toUnits(entered, mode, quote) : 0);
    } catch (err) {
      failed = err.message; // the old holding is kept
    }
    if (target > 0 && !Number.isFinite(price)) setStatus('No live price yet, so the alert was not changed.', true);
    else {
      Extras.setAlert(key, target, price);
      if (target > 0) Extras.askPermission();
    }
    if (failed) setStatus(`Holding not changed: ${failed}.`, true);
    renderCard();
  }

  async function loadSentiment() {
    try {
      const { value, label: mood } = await Extras.fearAndGreed();
      $('fng').textContent = `${value} / 100 · ${mood}`;
      // 0 points left, 50 straight up, 100 right.
      $('fng-needle').style.transform = `rotate(${value * 1.8 - 90}deg)`;
      $('fng-needle').setAttribute('visibility', 'visible');
    } catch {
      $('fng').textContent = 'Unavailable';
      $('fng-needle').setAttribute('visibility', 'hidden');
    }
  }

  function renderControls() {
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.market === state.market));
    $('timeframes').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.interval === state.interval));
    const more = $('more-intervals');
    const inMore = [...more.options].some((o) => o.value === state.interval);
    more.value = inMore ? state.interval : '';
    more.classList.toggle('active', inMore);
    $('type-btn').textContent = state.type === 'line' ? 'Candles' : 'Line';
    $('ratio-btn').hidden = !canRatio();
    $('ratio-btn').classList.toggle('active', state.ratio);
    $('sentiment').hidden = state.market !== 'crypto';
    renderCard();
    $('search-input').placeholder = state.market === 'crypto' ? 'Add coin, e.g. DOGE' : 'Add ticker, e.g. VOD.L';
  }

  // ---------- Chart ----------
  function showCandles(keepView = false) {
    Charts.setIntraday(state.chart, /[mh]$/.test(state.interval));
    Charts.setData(state.chart, state.candles, keepView);
    Draw.setContext(`${state.market}:${charted()}`, state.candles);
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
  async function fetchData(market, symbol, interval) {
    const cfg = Intervals.ALL[interval];
    const data = market === 'crypto'
      ? { candles: await API.binanceKlines(symbol, ...cfg.crypto), meta: null }
      : await API.yahooChart(symbol, cfg.stocks[1], cfg.stocks[0]);
    data.candles = Intervals.build(data.candles, interval, market);
    return data;
  }

  async function loadChart({ silent = false } = {}) {
    const request = ++state.request;
    const { market, interval } = state;
    const symbol = charted();
    if (!silent) {
      state.candles = [];
      state.meta = null;
      showCandles();
      renderHeader();
      renderStats();
      setStatus(`Loading ${label(symbol)}…`);
    }
    try {
      const { candles, meta } = await fetchData(market, symbol, interval);
      if (request !== state.request) return;
      state.candles = candles;
      state.meta = meta;
      showCandles(silent);
      renderHeader();
      renderStats();
      setStatus(candles.length ? `Updated ${new Date().toLocaleTimeString()}` : 'No data for this interval.');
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
        onQuote('stocks', symbol);
      } catch { /* the row keeps its last value */ }
    });
  }

  function startCryptoStream() {
    state.stream?.close();
    const symbols = [...new Set([...state.lists.crypto, state.market === 'crypto' ? charted() : null])].filter(Boolean);
    state.stream = API.binanceTickerStream(symbols, (tick) => {
      const currency = state.lists.crypto.includes(tick.symbol) ? undefined : 'BTC';
      state.quotes[tick.symbol] = { price: tick.price, base: tick.open, currency };
      onQuote('crypto', tick.symbol);
    });
  }

  // ---------- Actions ----------
  function select(symbol) {
    state.selected[state.market] = symbol;
    save();
    renderControls();
    renderWatchlist();
    if (state.ratio) startCryptoStream();
    loadChart();
    if (state.market === 'stocks') loadStockQuotes();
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
      renderControls();
      renderWatchlist();
      loadChart();
      if (market === 'stocks') loadStockQuotes();
    }
  }

  function selectInterval(interval) {
    state.interval = interval;
    save();
    renderControls();
    loadChart();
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

  // iOS Safari ignores the viewport zoom settings, so block its pinch gesture too.
  // The chart still zooms, because it reads touch events itself.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // Registered first, so a failure while building the page can't block it.
  navigator.serviceWorker?.register('sw.js').catch(() => { /* the app still works without it */ });

  // Turning the phone sideways starts at the top, with the header and chart in view.
  window.matchMedia('(orientation: landscape) and (max-height: 600px)')
    .addEventListener('change', (e) => { if (e.matches) window.scrollTo(0, 0); });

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
    const showMagnet = () => {
      $('magnet-btn').classList.toggle('active', Draw.isMagnet());
      $('magnet-btn').setAttribute('aria-pressed', Draw.isMagnet());
    };
    $('magnet-btn').onclick = () => {
      Draw.setMagnet(!Draw.isMagnet());
      showMagnet();
    };
    showMagnet();
    $('undo-btn').onclick = Draw.undo;
    $('clear-btn').onclick = Draw.clear;

    $('tabs').querySelectorAll('button').forEach((b) => { b.onclick = () => switchMarket(b.dataset.market); });
    $('timeframes').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        selectInterval(b.dataset.interval);
      };
    });
    $('more-intervals').onchange = (e) => selectInterval(e.target.value);
    $('reset-btn').onclick = () => {
      Charts.resetView(state.chart, state.candles.length);
      Draw.refresh();
    };
    $('type-btn').onclick = () => {
      state.type = state.type === 'line' ? 'candles' : 'line';
      Charts.setType(state.chart, state.type);
      Draw.refresh();
      save();
      renderControls();
    };
    Menu.init({
      label,
      onReorder(market, list) {
        state.lists[market] = list;
        save();
        if (market === state.market) renderWatchlist();
      },
      onPick(market, symbol) {
        state.selected[market] = symbol;
        if (market === state.market) select(symbol);
        else switchMarket(market);
      },
    });
    $('menu-btn').onclick = () => Menu.open(state.lists, state.selected);
    $('remove-btn').onclick = removeCurrent;
    $('ratio-btn').onclick = () => {
      state.ratio = !state.ratio;
      renderControls();
      startCryptoStream();
      loadChart();
    };
    Portfolio.init({ label, money: fmtMoney, onClose: renderCard });
    Suggest.attach($('search-input'), () => state.market, (symbol) => {
      $('search-input').blur();
      addSymbol(symbol);
    });
    $('edit-btn').onclick = openEditor;
    $('editor').onclose = saveEditor;
    $('banner-close').onclick = () => {
      $('banner').hidden = true;
      Extras.clearBadge();
    };
    // Clear a badge left over from an earlier visit.
    Extras.clearBadge();
    loadSentiment();
    setInterval(loadSentiment, 3600_000);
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
      if (state.market === 'stocks' || state.lists.stocks.some((s) => Extras.alertFor(`stocks:${s}`))) loadStockQuotes();
    }, 60_000);
  }

  init();
})();
