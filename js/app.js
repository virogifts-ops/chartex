// app.js — UI state and wiring.

(() => {
  // ---------- Config ----------
  const DEFAULTS = {
    crypto: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'],
    stocks: ['AAPL', 'MSFT', 'NVDA', 'TSLA'],
    ...Markets.DEFAULTS,
  };

  // ---------- Storage ----------
  const load = () => {
    try { return JSON.parse(localStorage.getItem('chartex')) || {}; } catch { return {}; }
  };
  const saved = load();
  const state = {
    market: Markets.MARKETS.includes(saved.market) ? saved.market : 'crypto',
    // Each market keeps its own timeframe; `state.interval` is the current market's.
    intervals: Object.fromEntries(Markets.MARKETS.map((m) => {
      const mine = saved.intervals?.[m] ?? saved.interval;
      return [m, Intervals.ALL[mine] ? mine : '1D'];
    })),
    get interval() { return this.intervals[this.market]; },
    set interval(value) { this.intervals[this.market] = value; },
    type: ['line', 'area', 'candles', 'bars', 'heikin'].includes(saved.type) ? saved.type : 'candles',
    lists: { ...DEFAULTS, ...saved.lists },
    selected: { crypto: 'BTCUSDT', stocks: 'AAPL', metals: 'GC=F', forex: 'GBPUSD=X', ...saved.selected },
    indSettings: saved.indSettings && typeof saved.indSettings === 'object' ? saved.indSettings : {},
    indicators: { volume: true, harmonics: false, sma: false, sma50: false, sma200: false, ema20: false, ema: false, bb: false, rsi: false, macd: false, orderflow: false, fvg: false, elliott: false, ichimoku: false, supertrend: false, psar: false, keltner: false, donchian: false, vwap: false, levels: false, divergence: false, stoch: false, willr: false, cci: false, mfi: false, adx: false, atr: false, obv: false, ...saved.indicators },
    ratio: false,
    quotes: {},      // symbol -> { price, base, currency }
    candles: [],
    meta: null,
    request: 0,      // ignores responses that arrive out of order
    stream: null,
    chart: null,
  };
  const save = () => {
    const { market, intervals, type, lists, selected, indicators, indSettings } = state;
    try { localStorage.setItem('chartex', JSON.stringify({ market, intervals, type, lists, selected, indicators, indSettings })); } catch { /* storage unavailable */ }
  };

  const $ = (id) => document.getElementById(id);

  // Desktop market strip: bring the selected pair, live quote and chart controls
  // into the banner. On smaller screens, restore them to their original sections.
  function setupDesktopMarketStrip() {
    const topbar = document.querySelector('.topbar');
    const assetRow = document.querySelector('.price-section .asset-row');
    const chartControls = document.querySelector('.toolbar .chart-controls');
    const toolbar = document.querySelector('.toolbar');
    const holdings = document.querySelector('.holdings-card');
    const sentiment = $('sentiment');
    const edit = $('edit-btn');
    const gauge = sentiment?.querySelector('.gauge-track');
    const score = $('fng');
    if (!topbar || !assetRow || !chartControls || !toolbar || !holdings || !sentiment || !edit || !gauge || !score) return;

    const strip = document.createElement('div');
    strip.className = 'desktop-market-strip';
    strip.setAttribute('aria-label', 'Selected market, chart controls and market overview');
    const identity = document.createElement('div');
    identity.className = 'desktop-market-identity';
    identity.setAttribute('aria-label', 'Selected market and live price');
    const holdingsCompact = document.createElement('div');
    holdingsCompact.className = 'desktop-holdings-compact';
    holdingsCompact.setAttribute('aria-label', 'Edit holdings and price alert');
    const fearCompact = document.createElement('div');
    fearCompact.className = 'desktop-fear-compact';
    fearCompact.setAttribute('aria-label', 'Crypto Fear and Greed');
    const fearLabel = document.createElement('span');
    fearLabel.className = 'desktop-fear-label';
    fearLabel.textContent = 'Fear & Greed';
    
    const assetHome = document.createComment('asset-row-home');
    const controlsHome = document.createComment('chart-controls-home');
    const editHome = document.createComment('edit-button-home');
    const gaugeHome = document.createComment('fear-gauge-home');
    const scoreHome = document.createComment('fear-score-home');
    assetRow.before(assetHome);
    chartControls.before(controlsHome);
    edit.before(editHome);
    gauge.before(gaugeHome);
    score.before(scoreHome);

    const place = () => {
      const desktop = window.matchMedia('(min-width:900px)').matches;
      if (desktop) {
        identity.append(assetRow);
        holdingsCompact.append(edit);
        fearCompact.replaceChildren(fearLabel, gauge, score);
        strip.replaceChildren(identity, chartControls, holdingsCompact, fearCompact);
        const tabs = topbar.querySelector('.tabs');
        if (tabs) tabs.before(strip);
        else topbar.append(strip);
        toolbar.classList.add('desktop-controls-moved');
        const news = $('news-section');
        if (news) news.open = false;
      } else {
        if (assetHome.parentNode) assetHome.after(assetRow);
        if (controlsHome.parentNode) controlsHome.after(chartControls);
        if (editHome.parentNode) editHome.after(edit);
        if (gaugeHome.parentNode) gaugeHome.after(gauge);
        if (scoreHome.parentNode) scoreHome.after(score);
        toolbar.classList.remove('desktop-controls-moved');
        strip.remove();
      }
    };

    place();
    window.addEventListener('resize', place, { passive: true });
  }
  setupDesktopMarketStrip();

  // Drag ticker rows directly to reorder them on desktop; no reorder-mode button needed.
  function enableDesktopWatchlistDrag() {
    const list = $('watchlist');
    if (!list || list.dataset.dragReady) return;
    list.dataset.dragReady = 'true';
    let active = null;
    let moved = false;
    list.addEventListener('pointerdown', (down) => {
      if (!window.matchMedia('(min-width:900px)').matches || down.button !== 0) return;
      const row = down.target.closest('button[data-symbol]');
      if (!row) return;
      active = { row, pointerId: down.pointerId, x: down.clientX, y: down.clientY };
      moved = false;
    });
    window.addEventListener('pointermove', (ev) => {
      if (!active || ev.pointerId !== active.pointerId) return;
      if (!moved && Math.hypot(ev.clientX-active.x, ev.clientY-active.y) < 5) return;
      moved = true;
      ev.preventDefault();
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#watchlist > button');
      if (!target || target === active.row) return;
      const rect = target.getBoundingClientRect();
      list.insertBefore(active.row, ev.clientY < rect.top + rect.height/2 ? target : target.nextSibling);
    }, { passive:false });
    const finish = (ev) => {
      if (!active || ev.pointerId !== active.pointerId) return;
      if (moved) {
        state.lists[state.market] = [...list.querySelectorAll(':scope > button')].map((row) => row.dataset.symbol);
        save();
        active.row.dataset.justDragged = 'true';
        setTimeout(() => delete active?.row?.dataset.justDragged, 0);
      }
      active = null;
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    list.addEventListener('click', (ev) => {
      const row = ev.target.closest('button[data-symbol]');
      if (row?.dataset.justDragged) { ev.preventDefault(); ev.stopImmediatePropagation(); }
    }, true);
  }
  enableDesktopWatchlistDrag();
  const current = () => state.selected[state.market];
  const label = (s) => Markets.label(s) || (s.endsWith('USDT') ? s.slice(0, -4) : s);
  // Forex prices are rates, not money, so they show as plain numbers.
  const priceCurrency = (market, currency) => (market === 'forex' ? 'FX' : currency);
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
    if (currency === 'FX') return n.toFixed(abs >= 20 ? 3 : 5);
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

  // Brand logos come from two providers in turn; a monogram shows if both fail.
  const LOGO_SLUGS = { AAPL:'apple', MSFT:'microsoft', NVDA:'nvidia', TSLA:'tesla', AMZN:'amazon', GOOGL:'alphabet', GOOG:'alphabet', META:'meta', NFLX:'netflix', AMD:'advanced-micro-devices', INTC:'intel', ORCL:'oracle', IBM:'ibm', PLTR:'palantir-technologies', COIN:'coinbase', HOOD:'robinhood-markets', DIS:'disney', BABA:'alibaba', JPM:'jpmorgan-chase', V:'visa', MA:'mastercard', WMT:'walmart', COST:'costco-wholesale', AVGO:'broadcom', CRM:'salesforce', ADBE:'adobe', UBER:'uber', SHOP:'shopify', PYPL:'paypal', BA:'boeing', PFE:'pfizer', NKE:'nike', SONY:'sony', SPOT:'spotify', TSM:'taiwan-semiconductor' };
  const TRADINGVIEW_LOGOS = 'https://s3-symbol-logo.tradingview.com/';

  function tickerLogoUrls(symbol, market) {
    const ticker = label(symbol).toUpperCase().replace(/[^A-Z0-9.-]/g, '');
    if (!ticker) return [];
    if (market === 'crypto') {
      const base = ticker.replace(/(USDT|USD|USDC|BTC|ETH)$/i, '') || ticker;
      return [
        `https://logoapi.sh/crypto/${encodeURIComponent(base)}.svg`,
        `${TRADINGVIEW_LOGOS}crypto/XTVC${base}.svg`,
      ];
    }
    return [
      `https://logoapi.sh/ticker/${encodeURIComponent(ticker)}.svg`,
      `${TRADINGVIEW_LOGOS}${LOGO_SLUGS[ticker] || ticker.toLowerCase()}.svg`,
    ];
  }

  // The symbol cell of a watchlist row: logo (trying each source), monogram fallback, name.
  function symbolCell(symbol) {
    const span = document.createElement('span');
    span.className = 'wl-sym';
    const logo = document.createElement('img');
    logo.className = 'wl-logo';
    logo.alt = '';
    logo.loading = 'lazy';
    logo.decoding = 'async';
    const mark = document.createElement('span');
    mark.className = 'wl-logo-fallback';
    mark.hidden = true;
    mark.textContent = label(symbol).replace(/[^A-Z0-9]/gi, '').slice(0, 2).toUpperCase();
    const urls = tickerLogoUrls(symbol, state.market);
    let next = 0;
    const tryNext = () => {
      const found = next < urls.length;
      logo.hidden = !found;
      mark.hidden = found;
      if (found) logo.src = urls[next++];
    };
    logo.onerror = tryNext;
    tryNext();
    span.append(logo, mark, document.createTextNode(label(symbol)));
    return span;
  }

  function renderWatchlist() {
    $('watchlist').replaceChildren(...state.lists[state.market].map((symbol) => {
      const btn = document.createElement('button');
      btn.dataset.symbol = symbol;
      btn.classList.toggle('active', symbol === current());
      const price = document.createElement('span');
      price.className = 'wl-price';
      price.textContent = '—';
      const change = document.createElement('span');
      change.className = 'wl-chg';
      change.textContent = '—';
      btn.append(symbolCell(symbol), price, change);
      btn.title = label(symbol);
      btn.onclick = () => select(symbol);
      return btn;
    }));
    state.lists[state.market].forEach(renderRow);
  }

  function renderRow(symbol) {
    const q = state.quotes[symbol];
    const btn = [...$('watchlist').children].find((b) => b.dataset.symbol === symbol);
    if (!q || !btn) return;
    btn.querySelector('.wl-price').textContent = fmtMoney(q.price, priceCurrency(state.market, q.currency));
    if (q.base > 0) {
      const chg = btn.querySelector('.wl-chg');
      chg.textContent = fmtPct((q.price / q.base - 1) * 100);
      paintChange(chg, q.price - q.base);
    }
  }

  function renderHeader() {
    renderConverted();
    const symbol = charted();
    const isCrypto = state.market === 'crypto';
    const inBtc = symbol !== current();
    const quote = state.quotes[symbol];
    const price = state.replay ? shown().at(-1)?.close : quote?.price ?? state.candles.at(-1)?.close;
    const currency = inBtc ? 'BTC' : priceCurrency(state.market, quote?.currency || state.meta?.currency);
    const base = quote?.base; // 24h open (crypto) or previous close (stocks)

    $('asset-name').textContent = isCrypto ? `${label(current())} / ${inBtc ? 'BTC' : 'USDT'}` : (Markets.label(symbol) ? `${label(symbol)} · ${state.meta?.name || ''}`.replace(/ · $/, '') : state.meta?.name || symbol);
    $('current-price').textContent = fmtMoney(price, currency);
    $('period-label').textContent = isCrypto ? 'past 24h' : state.market === 'forex' || state.market === 'metals' ? 'since last close' : 'today';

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

  // The price in the user's own currency, when the market quotes another.
  function renderConverted() {
    const symbol = current();
    const quote = state.quotes[symbol];
    const price = quote?.price ?? state.candles.at(-1)?.close;
    const quoted = state.market === 'crypto' ? 'USD' : state.market === 'forex' ? null : quote?.currency || state.meta?.currency;
    let text = '';
    if (Number.isFinite(price) && quoted && Money.major(1, quoted)[1] !== Money.current() && charted() === symbol) {
      const value = Money.now(price, quoted);
      if (value !== null) text = `≈ ${fmtMoney(value, Money.current())}`;
    }
    $('converted-price').textContent = text;
  }

  // TradingView-style legend over the chart: symbol, interval and OHLC of the bar under the crosshair (or the latest bar).
  let legendBar = null;
  function renderLegend(bar = legendBar) {
    const el = $('chart-legend');
    if (!el) return;
    legendBar = bar || shown().at(-1) || null;
    const b = bar || legendBar;
    if (!b) { el.querySelector('.lg-ohlc').textContent = ''; return; }
    const currency = charted() !== current() ? 'BTC' : priceCurrency(state.market, state.quotes[current()]?.currency || state.meta?.currency);
    const m = (n) => fmtMoney(n, currency);
    const diff = b.close - b.open, pct = b.open ? diff / b.open * 100 : 0, up = diff >= 0;
    const ohlc = el.querySelector('.lg-ohlc');
    ohlc.innerHTML = `<span class="lg-title">${$('asset-name').textContent} · ${state.interval}</span>`
      + `<span>O <b>${m(b.open)}</b></span><span>H <b>${m(b.high)}</b></span><span>L <b>${m(b.low)}</b></span><span>C <b>${m(b.close)}</b></span>`
      + `<span class="${up ? 'up' : 'down'}"><b>${up ? '+' : ''}${m(diff)} (${up ? '+' : ''}${pct.toFixed(2)}%)</b></span>`
      + (b.volume ? `<span>Vol <b>${fmtVolume(b.volume)}</b></span>` : '');
  }

  function initLegend() {
    const wrap = $('chart').parentElement;
    if (!document.getElementById('legend-style')) {
      const style = document.createElement('style');
      style.id = 'legend-style';
      style.textContent = `.chart-wrapper{position:relative}
.chart-legend{position:absolute;left:8px;top:6px;z-index:6;display:flex;flex-direction:column;gap:4px;max-width:calc(100% - 90px);font-size:12px;line-height:1.4;color:#9aa0c8;pointer-events:none}
.chart-legend .lg-ohlc{display:flex;flex-wrap:wrap;gap:0 10px}
.chart-legend b{font-weight:600;color:#e8eaf8}
.chart-legend .lg-title{color:#e8eaf8;font-weight:600}
.chart-legend .up b{color:#a9d676}.chart-legend .down b{color:#e57b86}
.chart-legend .lg-chips{display:flex;flex-wrap:wrap;gap:4px}
.chart-legend .chip{pointer-events:auto;display:inline-flex;align-items:center;gap:2px;padding:1px 2px 1px 8px;border-radius:10px;background:rgba(30,33,64,.72);color:#e8eaf8;font-size:11px}
.chart-legend .chip button{padding:2px 5px;color:#9aa0c8;font-size:11px;line-height:1}
@media (max-width:899px){.chart-legend{font-size:11px}.chart-legend .lg-ohlc{gap:0 8px}}`;
      document.head.append(style);
    }
    if (!$('chart-legend')) {
      const el = document.createElement('div');
      el.id = 'chart-legend';
      el.className = 'chart-legend';
      el.innerHTML = '<div class="lg-ohlc"></div><div class="lg-chips"></div>';
      el.querySelector('.lg-chips').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-chip]');
        if (!b) return;
        const key = b.dataset.key;
        if (b.dataset.chip === 'gear') IndSettings.open(key, state.indSettings, applyIndSettings);
        else document.querySelector(`[data-ind="${key}"]`)?.click();
      });
      wrap.append(el);
    }
    let index = null;
    state.chart.chart.subscribeCrosshairMove?.((param) => {
      if (!param.time) { renderLegend(shown().at(-1)); return; }
      const list = shown();
      if (!index || index.size !== list.length) index = new Map(list.map((x) => [x.time, x]));
      renderLegend(index.get(param.time) || shown().at(-1));
    });
  }

  function renderStats() {
    const bar = shown().at(-1);
    renderLegend(bar);
    const currency = charted() !== current() ? 'BTC' : priceCurrency(state.market, state.quotes[current()]?.currency || state.meta?.currency);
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
    // Holdings show as money only, in the user's currency.
    const value = amount && quote ? Money.now(amount * quote.price, quote.currency) : null;
    $('holding-value').textContent = amount ? (value === null ? '—' : Money.format(value)) : 'None';
    $('alert-value').textContent = alert
      ? `${alert.above ? 'At or above' : 'At or below'} ${fmtMoney(alert.target, priceCurrency(state.market, quote?.currency))}`
      : 'None';
  }

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
  }

  // Runs on every new quote.
  function onQuote(market, symbol) {
    const quote = state.quotes[symbol];
    const hit = Extras.check(`${market}:${symbol}`, quote.price);
    if (hit) {
      const message = `${label(symbol)} reached ${fmtMoney(hit.target, priceCurrency(market, quote.currency))}`;
      $('banner-text').textContent = message;
      $('banner').hidden = false;
      Extras.notify(message);
      Push.sync(Extras.alerts()); // the Worker must not send this one again
    }
    if (market !== state.market) return;
    renderRow(symbol);
    if (symbol === charted()) renderHeader();
    if (symbol === current()) renderCard();
  }

  let editorState; // what the editor opened with, so untouched boxes change nothing

  async function openEditor() {
    const symbol = current();
    const key = `${state.market}:${symbol}`;
    const quote = state.quotes[symbol];
    const currency = quote?.currency;
    $('editor').dataset.key = key;
    $('editor').dataset.symbol = symbol;
    $('editor').returnValue = '';
    $('editor-title').textContent = label(symbol);
    $('alert-label').textContent = `Alert price (${currency === 'GBp' ? 'pence' : currency || 'USD'})`;
    Amount.setup($('input-mode'), $('input-holding'), state.market);
    $('input-holding').value = '';
    // Keep the existing alert, otherwise prefill the exact live market quote.
    // String() preserves the provider's full numeric precision (no display rounding).
    const existingAlert = Extras.alertFor(key)?.target;
    const prefill = existingAlert === undefined && Number.isFinite(quote?.price) ? String(quote.price) : '';
    $('input-alert').value = existingAlert ?? prefill;
    $('editor').dataset.prefill = prefill; // saving this untouched does not set an alert
    const mine = (editorState = { dirty: false });
    $('editor').showModal();
    // Holdings are deliberately collapsed: opening an alert should not force
    // the user through the separate holdings/currency editor.
    const units = Extras.holding(key);
    if (!units) return;
    const mode = $('input-mode').value;
    const select = document.createElement('select');
    select.append(...[...$('input-mode').options].map((o) => new Option(o.text, o.value)));
    const box = document.createElement('input');
    await Amount.show(select, box, units, quote);
    if (mine !== editorState || mine.dirty || $('input-mode').value !== mode) return;
    $('input-mode').value = select.value;
    $('input-holding').value = box.value;
  }

  async function saveEditor() {
    const { key, symbol } = $('editor').dataset;
    if ($('editor').returnValue !== 'save') return;
    const typed = $('input-alert').value.trim();
    const target = typed === $('editor').dataset.prefill ? 0 : Number(typed);
    const price = state.quotes[symbol]?.price;
    const entered = Number($('input-holding').value);
    const mode = $('input-mode').value;
    let failed = '', note = '';
    try {
      if (editorState.dirty) {
        let quote = state.quotes[symbol];
        // The live stream may not have sent this coin's price yet.
        if (!quote && mode !== 'units' && key.startsWith('crypto:')) quote = await API.binanceTicker(symbol);
        Extras.setHolding(key, entered > 0 ? await Amount.toUnits(entered, mode, quote) : 0);
      }
    } catch (err) {
      failed = err.message; // the old holding is kept
    }
    if (target > 0 && !Number.isFinite(price)) setStatus('No live price yet, so the alert was not changed.', true);
    else {
      const quoted = priceCurrency(key.split(':')[0], state.quotes[symbol]?.currency);
      Extras.setAlert(key, target, price, `${label(symbol)} reached ${fmtMoney(target, quoted)}`);
      if (target > 0) {
        // Notifications work in the background only with permission and the installed app.
        if (await Extras.askPermission() !== 'granted') note = 'Saved, but notifications are not permitted. Enable notifications for CharteX.';
        else {
          const pushState = await Push.sync(Extras.alerts(), true);
          if (pushState === 'unsupported') note = 'Saved, but background alerts are unsupported here. Install CharteX to your Home Screen and use a supported iOS version.';
          else if (pushState === 'error') note = 'Saved, but background alert registration failed. Keep CharteX open and try saving the alert again.';
          else if (pushState === 'on') note = 'Saved. Background alert registration confirmed.';
        }
      } else Push.sync(Extras.alerts());
    }
    if (failed) setStatus(`Holding not changed: ${failed}.`, true);
    else toast(note || 'Saved');
    renderCard();
  }

  async function loadSentiment() {
    try {
      const { value, label: mood } = await Extras.fearAndGreed();
      $('fng').textContent = `${value} / 100 · ${mood}`;
      const marker = $('fng-marker');
      if (marker) { const score = Math.max(0, Math.min(100, value)); marker.style.left = `${score}%`; marker.style.setProperty('--fng-angle', `${score * 1.8 - 90}deg`); }
    } catch {
      $('fng').textContent = 'Unavailable';
      const marker = $('fng-marker');
      if (marker) marker.style.left = '0%';
    }
  }

  function renderControls() {
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.market === state.market));
    $('timeframes').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.interval === state.interval));
    const more = $('more-intervals');
    const inMore = [...more.options].some((o) => o.value === state.interval);
    more.value = inMore ? state.interval : '';
    more.classList.toggle('active', inMore);
    $('type-select').value = state.type;
    const mobileToggle = $('mobile-chart-toggle');
    if (mobileToggle) {
      const switchingToCandles = state.type !== 'candles';
      mobileToggle.innerHTML = switchingToCandles
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2v20M4 6h4v7H4zM12 2v20M10 9h4v9h-4zM18 3v19M16 5h4v7h-4z" fill="none" stroke="#e05b64" stroke-width="1.7"/><path d="M10 9h4v9h-4z" fill="#35b889" stroke="#35b889" stroke-width="1.2"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 17l5-6 4 3 5-8 6 3" fill="none" stroke="#35b889" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const label = switchingToCandles ? 'Switch to candlesticks' : 'Switch to line chart';
      mobileToggle.setAttribute('aria-label', label);
      mobileToggle.title = label;
    }
    $('ratio-btn').hidden = !canRatio();
    $('ratio-btn').classList.toggle('active', state.ratio);
    $('sentiment').hidden = state.market !== 'crypto';
    renderCard();
    $('search-input').placeholder = Markets.PLACEHOLDER[state.market];
  }

  // ---------- Indicator settings ----------
  // Titles of the panes follow their lengths, e.g. "RSI 21".
  function paneTitles() {
    for (const key of ['rsi', 'macd', ...Charts.OSCILLATORS]) {
      const heading = $(`panel-${key}`)?.querySelector('h2');
      if (heading) heading.textContent = IndSettings.title(state.indSettings, key);
    }
  }

  function applyIndSettings() {
    Charts.setSettings(state.chart, state.indSettings);
    paneTitles();
    save();
  }

  // A gear beside every indicator in the menu that has settings.
  function addIndicatorGears() {
    document.querySelectorAll('[data-ind]').forEach((button) => {
      const key = button.dataset.ind;
      if (!IndSettings.SCHEMA[key] || button.parentElement.classList.contains('ind-row')) return;
      const row = document.createElement('div');
      row.className = 'ind-row';
      button.replaceWith(row);
      const gear = document.createElement('button');
      gear.type = 'button';
      gear.className = 'ind-gear';
      gear.setAttribute('aria-label', `${IndSettings.SCHEMA[key].title} settings`);
      gear.textContent = '⚙';
      gear.onclick = () => IndSettings.open(key, state.indSettings, applyIndSettings);
      row.append(button, gear);
    });
  }

  // ---------- Replay ----------
  // In replay only the first state.replay candles exist as far as the chart and analysis know.
  const shown = () => (state.replay ? state.candles.slice(0, state.replay) : state.candles);

  function showReplay() {
    const on = Boolean(state.replay);
    $('replay-bar').hidden = !on;
    if (!on) return;
    const last = shown().at(-1);
    const when = last ? new Date(last.time * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: /[mh]$/.test(state.interval) ? '2-digit' : undefined, minute: /[mh]$/.test(state.interval) ? '2-digit' : undefined, timeZone: /[mh]$/.test(state.interval) ? undefined : 'UTC' }) : '';
    $('replay-label').textContent = `${when} · ${state.replay} of ${state.candles.length}`;
    $('replay-play').textContent = state.replayTimer ? '❚❚' : '▶';
    $('replay-back').disabled = state.replay <= 20;
    $('replay-forward').disabled = state.replay >= state.candles.length;
  }

  function stepReplay(by) {
    if (!state.replay) return;
    state.replay = Math.max(20, Math.min(state.candles.length, state.replay + by));
    if (state.replay >= state.candles.length) pauseReplay();
    showCandles(true);
    renderHeader();
    renderStats();
  }

  function pauseReplay() {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
    if (state.replay) showReplay();
  }

  function playReplay() {
    if (state.replayTimer) return pauseReplay();
    if (state.replay >= state.candles.length) return;
    state.replayTimer = setInterval(() => stepReplay(1), 1000 / Number($('replay-speed').value));
    showReplay();
  }

  function startReplay() {
    if (state.candles.length < 40) return toast('Not enough history to replay');
    state.replay = Math.max(20, state.candles.length - 60);
    showCandles();
    renderHeader();
    renderStats();
  }

  function stopReplay() {
    pauseReplay();
    state.replay = 0;
    showCandles();
    renderHeader();
    renderStats();
  }

  // ---------- Chart ----------
  function showCandles(keepView = false) {
    Charts.setIntraday(state.chart, /[mh]$/.test(state.interval));
    Charts.setData(state.chart, shown(), keepView);
    showCompare();
    showReplay();
    if (!keepView) {
      Charts.setAuto(state.chart, true);
      $('auto-btn').classList.add('active');
      $('auto-btn').setAttribute('aria-pressed', true);
    }
    Draw.setContext(`${state.market}:${charted()}`, Charts.shown(state.chart, shown()));
    showHarmonics();
    showZones();
    showElliott();
  }

  function showZones() {
    Draw.setZones(state.indicators.fvg ? FVG.find(shown()) : []);
    const closes = shown().map((c) => c.close);
    Draw.setMarks({
      levels: state.indicators.levels ? Levels.support(shown()) : [],
      divergences: state.indicators.divergence ? Levels.divergence(shown(), Indicators.rsi(closes)) : [],
    });
  }

  // Harmonic and Elliott drawings share the overlay.
  const patternSets = { harmonic: [], elliott: [] };
  function fibTimeText(pattern) {
    const windows = (pattern?.timeTargets || []).filter((target) => target.barsAhead > 0);
    if (!windows.length) return 'Fib Time: projected windows have passed or are already reached.';
    return 'Fib Time (projected completion): ' + windows.map((target) => {
      const date = new Date(target.time * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return `${target.ratio}× · ${target.barsAhead} bars · ${date}`;
    }).join(' | ');
  }

  function setPatternSet(name, list) {
    patternSets[name] = list;
    Draw.setPatterns([...patternSets.harmonic, ...patternSets.elliott]);
  }

  let elliottIndex = 0;
  let elliottKey = '';

  function showElliott() {
    const on = state.indicators.elliott;
    const key = `${state.market}:${charted()}:${state.interval}`;
    if (key !== elliottKey) {
      elliottKey = key;
      elliottIndex = 0;
    }
    const { found = [], forming = null } = on ? Elliott.find(shown()) : {};
    elliottIndex = Math.max(0, Math.min(elliottIndex, found.length - 1));
    const done = found[elliottIndex];
    const showForming = forming && elliottIndex === 0;
    const colour = '#b08cf0';
    setPatternSet('elliott', [
      done && { ...done, colour, levels: !done.failed },
      showForming && { ...forming, colour, forming: true, levels: !done || done.failed },
    ].filter(Boolean));
    $('elliott-info').hidden = !on || !shown().length;
    if (!on) return;

    const currency = charted() !== current() ? 'BTC' : priceCurrency(state.market, state.quotes[current()]?.currency || state.meta?.currency);
    const money = (n) => fmtMoney(n, currency);
    const dir = (x) => (x.up ? 'Bullish' : 'Bearish');
    const ratios = (x) => Object.entries(x.ratios).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · ');
    const targets = (x) => x.targets.map((t) => `${t.label} ${money(t.price)}${t.hit ? ' ✓' : ''}`).join('\n');
    const lines = [];
    if (done) {
      lines.push(`${dir(done)} ${done.kind} · ended ${done.ago} candles ago${done.confirmed ? '' : ' (may still change)'}${done.failed ? ' · invalidated' : ''}`);
      lines.push(`Waves vs wave 1: ${ratios(done)}`);
      if (done.failed) lines.push('Price went past the end of this count, so it no longer applies.');
      else {
        lines.push(targets(done));
        lines.push(`Count fails ${done.targets[0].price < done.stop ? 'above' : 'below'} ${money(done.stop)}`);
      }
    }
    if (showForming) {
      lines.push(`Forming (dashed): ${dir(forming)} ${forming.kind.toLowerCase()}`);
      if (!done || done.failed) {
        lines.push(targets(forming));
        lines.push(fibTimeText(forming));
        lines.push(`Count fails ${forming.up ? 'below' : 'above'} ${money(forming.stop)}`);
      }
    }
    if (!done && !showForming) lines.push(state.candles.length < 30 ? 'Too few candles on this size to count waves.' : 'No clear wave count on this candle size.');
    lines.push('One reading of the chart. Waves are open to interpretation, not predictions. Not financial advice.');
    $('elliott-text').textContent = lines.join('\n');
    $('elliott-nav').hidden = found.length < 2;
    $('elliott-count').textContent = `${elliottIndex + 1} of ${found.length}`;
    $('elliott-prev').disabled = elliottIndex >= found.length - 1;
    $('elliott-next').disabled = elliottIndex <= 0;
    return done;
  }

  function stepElliott(by) {
    elliottIndex += by;
    const done = showElliott();
    if (!done) return;
    const room = Math.max(15, Math.round((done.to - done.from) * 0.3));
    state.chart.chart.timeScale().setVisibleLogicalRange({ from: done.from - 5, to: done.to + room });
    Draw.refresh();
  }

  let harmonicIndex = 0; // which finished pattern is shown, 0 = the first choice
  let harmonicKey = '';

  function showHarmonics() {
    const on = state.indicators.harmonics;
    const key = `${state.market}:${charted()}:${state.interval}`;
    if (key !== harmonicKey) {
      harmonicKey = key;
      harmonicIndex = 0;
    }
    const { found = [], forming = null } = on ? Harmonics.find(shown()) : {};
    harmonicIndex = Math.max(0, Math.min(harmonicIndex, found.length - 1));
    const done = found[harmonicIndex];
    // One pattern's targets at a time, so the chart stays readable.
    const showForming = forming && harmonicIndex === 0;
    setPatternSet('harmonic', [
      done && { ...done, levels: !done.failed },
      showForming && { ...forming, forming: true, levels: !done || done.failed },
    ].filter(Boolean));
    $('harmonic-info').hidden = !on || !shown().length;
    if (!on) return;

    const currency = charted() !== current() ? 'BTC' : priceCurrency(state.market, state.quotes[current()]?.currency || state.meta?.currency);
    const money = (n) => fmtMoney(n, currency);
    const side = (x) => (x.bullish ? 'Bullish' : 'Bearish');
    const ratios = (x) => Object.entries(x.ratios).filter(([k]) => k !== 'of').map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' · ');
    const targets = (x) => x.targets.map((t, i) => `T${i + 1} ${money(t.price)} (${+(t.ratio * 100).toFixed(1)}%)${t.hit ? ' ✓' : ''}`).join('\n');
    const lines = [];
    if (done) {
      lines.push(`${side(done)} ${done.name} · D ${done.ago} candles ago${done.confirmed ? '' : ' (may still move)'}${done.failed ? ' · invalidated' : ''}`);
      lines.push(ratios(done));
      // An invalidated pattern has no live targets or stop, so none are shown.
      if (done.failed) lines.push('Price broke the failure level, so this setup no longer applies.');
      else {
        lines.push(targets(done));
        lines.push(`Fails ${done.bullish ? 'below' : 'above'} ${money(done.stop)}`);
      }
    }
    if (showForming) {
      lines.push(`Forming (dashed): ${side(forming)} ${forming.name} · D zone ${money(forming.zone[0])} to ${money(forming.zone[1])}`);
      if (!done || done.failed) lines.push(`Projected targets:\n${targets(forming)}`);
      lines.push(fibTimeText(forming));
    }
    if (!lines.length) {
      lines.push(state.candles.length < 20 ? 'Too few candles on this size to find a pattern.' : 'No pattern found on this candle size.');
    }
    lines.push('✓ = reached after D. Shapes, not predictions. Not financial advice.');
    $('harmonic-text').textContent = lines.join('\n');
    $('harmonic-nav').hidden = found.length < 2;
    $('harmonic-count').textContent = `${harmonicIndex + 1} of ${found.length}`;
    $('harmonic-prev').disabled = harmonicIndex >= found.length - 1;
    $('harmonic-next').disabled = harmonicIndex <= 0;
    return done;
  }

  // Moves through the other patterns, bringing each into view.
  function stepHarmonic(by) {
    harmonicIndex += by;
    const done = showHarmonics();
    if (!done) return;
    const room = Math.max(15, Math.round((done.to - done.from) * 0.4));
    state.chart.chart.timeScale().setVisibleLogicalRange({ from: done.from - 5, to: done.to + room });
    Draw.refresh();
  }

  // Active indicators listed on the chart with settings and remove buttons, as TradingView does.
  function renderChips() {
    const box = document.querySelector('#chart-legend .lg-chips');
    if (!box) return;
    box.innerHTML = Object.keys(state.indicators).filter((k) => state.indicators[k] && IndSettings.SCHEMA[k]).map((k) => {
      const label = IndSettings.title(state.indSettings, k);
      return `<span class="chip">${label}<button type="button" data-chip="gear" data-key="${k}" aria-label="${label} settings">⚙</button><button type="button" data-chip="remove" data-key="${k}" aria-label="Remove ${label}">✕</button></span>`;
    }).join('');
  }

  function applyIndicators() {
    const buttons = [...document.querySelectorAll('[data-ind]')];
    buttons.forEach((b) => {
      b.classList.toggle('active', state.indicators[b.dataset.ind]);
      b.setAttribute('aria-pressed', Boolean(state.indicators[b.dataset.ind]));
    });
    renderChips();
    $('ind-count').textContent = buttons.filter((b) => state.indicators[b.dataset.ind]).length || '';
    $('panel-rsi').hidden = !state.indicators.rsi;
    $('panel-macd').hidden = !state.indicators.macd;
    $('panel-orderflow').hidden = !state.indicators.orderflow;
    for (const key of Charts.OSCILLATORS) $(`panel-${key}`).hidden = !state.indicators[key];
    const supported = state.market === 'crypto';
    $('orderflow-note').hidden = supported;
    $('orderflow-note').textContent = supported ? '' : 'True buyer/seller order flow needs trade-side data. This price feed supplies OHLCV only.';
    Charts.setIndicators(state.chart, state.indicators);
    showHarmonics();
    showZones();
    showElliott();
    Draw.refresh();
  }

  function showTool(tool, hint) {
    Toolbar.showTool(tool);
    $('draw-hint').textContent = hint;
  }

  // ---------- Data ----------
  async function fetchData(market, symbol, interval) {
    const cfg = Intervals.ALL[interval];
    const longCrypto = market === 'crypto' && ['1D','1W','1M','3M','6M','1Y','3Y'].includes(interval);
    const data = market === 'crypto'
      ? { candles: longCrypto
          ? await API.cryptoDailyHistory(symbol)
          : await API.binanceKlines(symbol, ...cfg.crypto), meta: null }
      : await API.yahooChart(symbol, cfg.stocks[1], cfg.stocks[0]);
    data.candles = Intervals.build(data.candles, interval, market);
    return data;
  }

  // A second symbol laid over the chart for comparison.
  function showCompare() {
    const other = state.compare;
    Charts.setCompare(state.chart, other?.candles || [], shown(), other ? label(other.symbol) : '');
  }

  async function loadCompare() {
    const { market, interval } = state;
    const other = state.compare;
    if (!other) return;
    try {
      const { candles } = await fetchData(market, other.symbol, interval);
      if (state.compare !== other || state.market !== market || state.interval !== interval) return;
      other.candles = candles;
      showCompare();
    } catch {
      toast(`Couldn't load ${label(other.symbol)} to compare`);
    }
  }

  async function loadChart({ silent = false } = {}) {
    if (!silent && state.replay) { pauseReplay(); state.replay = 0; }
    const request = ++state.request;
    let shownFromCache = false;
    const { market, interval } = state;
    const symbol = charted();
    if (!silent) {
      state.candles = [];
      state.meta = null;
      showCandles();
      renderHeader();
      renderStats();
      setStatus(`Loading ${label(symbol)}…`);
      // Show the last copy kept on this device straight away while fresh prices load.
      const saved = await Cache.get(`chart:${market}:${symbol}:${interval}`);
      if (request !== state.request) return;
      if (saved?.candles?.length) {
        state.candles = saved.candles;
        state.meta = saved.meta;
        shownFromCache = true;
        showCandles();
        renderHeader();
        renderStats();
        setStatus(`Showing saved ${label(symbol)} · updating…`);
      }
    }
    try {
      const { candles, meta } = await fetchData(market, symbol, interval);
      if (request !== state.request) return;
      // An update keeps any earlier candles already loaded by swiping back.
      state.candles = silent && candles.length > 1
        ? [...state.candles.filter((c) => c.time < candles[1].time), ...candles.slice(1)]
        : candles;
      state.meta = meta;
      showCandles(silent || shownFromCache); // the view stays where it is if saved data was already showing
      renderHeader();
      renderStats();
      showStatus();
      Cache.set(`chart:${market}:${symbol}:${interval}`, { candles: state.candles, meta });
      if (state.compare?.market !== market) state.compare = null;
      if (!silent) loadCompare();
      showCompare();
    } catch (err) {
      if (request === state.request) setStatus(`Couldn't load ${label(symbol)}: ${err.message}`, true);
    }
  }

  function showStatus() {
    const first = state.candles[0];
    if (!first) return setStatus('No data for this interval.');
    const from = new Date(first.time * 1000).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    setStatus(`Updated ${new Date().toLocaleTimeString()} · loaded from ${from}`);
  }

  // Short crypto candles load further back as the chart is swiped towards its start.
  let loadingOlder = '';
  let noOlder = '';
  async function loadOlder() {
    const { market, interval } = state;
    const symbol = charted();
    const key = `${symbol}:${interval}`;
    if (market !== 'crypto' || !/[mh]$/.test(interval) || !state.candles.length || loadingOlder === key || noOlder === key) return;
    loadingOlder = key;
    try {
      const before = state.candles[0].time * 1000 - 1;
      const rows = await API.binanceKlines(symbol, Intervals.ALL[interval].crypto[0], 1000, false, before);
      const same = state.market === market && charted() === symbol && state.interval === interval;
      if (same && state.candles.length) {
        const older = rows.filter((c) => c.time < state.candles[0].time);
        if (older.length) {
          state.candles = [...older, ...state.candles];
          showCandles(true);
          showStatus();
        } else noOlder = key;
      }
    } catch { /* swiping again retries */ }
    loadingOlder = '';
  }

  // Daily quotes for the stock watchlist, a few at a time. Long lists refresh
  // less often, so the price service isn't flooded.
  const fetchedAt = {};
  let queue = [];
  let workers = 0;

  async function worker() {
    workers++;
    while (queue.length) {
      const { market, symbol } = queue.shift();
      try {
        const { meta } = await API.yahooChart(symbol, '1d', '5m');
        state.quotes[symbol] = { price: meta.price, base: meta.prevClose, currency: meta.currency };
        onQuote(market, symbol);
      } catch { /* the row keeps its last value */ }
    }
    workers--;
  }

  function loadStockQuotes(market = state.market) {
    const list = state.lists[market] || [];
    const maxAge = Math.max(50, list.length * 3) * 1000;
    const due = list.filter((s) => !(Date.now() - fetchedAt[s] < maxAge));
    due.forEach((s) => { fetchedAt[s] = Date.now(); });
    queue.push(...due.map((symbol) => ({ market, symbol })));
    while (workers < Math.min(4, queue.length)) worker();
  }

  // Prices arrive over a live stream, but a quiet coin can go a long while without a tick,
  // so every price is also fetched directly now and whenever a coin has gone silent.
  let lastTick = {};
  let quoteTimer = null;

  function startCryptoStream() {
    state.stream?.close();
    clearInterval(quoteTimer);
    const symbols = [...new Set([...state.lists.crypto, state.market === 'crypto' ? charted() : null])].filter(Boolean);
    const take = (tick) => {
      lastTick[tick.symbol] = Date.now();
      const currency = state.lists.crypto.includes(tick.symbol) ? undefined : 'BTC';
      state.quotes[tick.symbol] = { price: tick.price, base: tick.open, currency };
      onQuote('crypto', tick.symbol);
    };
    state.stream = API.binanceTickerStream(symbols, take);
    const fill = async () => {
      const quiet = symbols.filter((s) => !state.quotes[s] || Date.now() - (lastTick[s] || 0) > 45_000);
      if (!quiet.length || document.hidden) return;
      try { (await API.binanceTickers(quiet)).forEach(take); } catch { /* the stream keeps trying */ }
    };
    fill();
    quoteTimer = setInterval(fill, 30_000);
  }

  // ---------- Asset-specific news ----------
  const newsCache = new Map();
  let newsRequest = 0;
  function newsTime(timestamp) {
    if (!timestamp) return 'Publication time unavailable';
    const date = new Date(timestamp * 1000);
    if (!Number.isFinite(date.getTime())) return 'Publication time unavailable';
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
  async function loadNews() {
    const request = ++newsRequest;
    const market = state.market;
    const symbol = current();
    const key = `${market}:${symbol}`;
    const list = $('news-list');
    const meta = $('news-summary-meta');
    meta.textContent = label(symbol);
    const cached = newsCache.get(key);
    if (cached && Date.now() - cached.at < 5 * 60_000) {
      renderNews(cached.items, request);
      return;
    }
    list.replaceChildren(Object.assign(document.createElement('p'), { className: 'news-empty', textContent: 'Loading recent news…' }));
    try {
      const items = await API.marketNews(symbol, market);
      if (request !== newsRequest || key !== `${state.market}:${current()}`) return;
      newsCache.set(key, { at: Date.now(), items });
      renderNews(items, request);
    } catch {
      if (request !== newsRequest) return;
      list.replaceChildren(Object.assign(document.createElement('p'), { className: 'news-empty', textContent: 'News is temporarily unavailable. Try again shortly.' }));
      meta.textContent = label(symbol);
    }
  }
  function renderNews(items, request) {
    if (request !== newsRequest) return;
    const list = $('news-list');
    const meta = $('news-summary-meta');
    list.replaceChildren();
    meta.textContent = items.length ? `${items.length} recent ${items.length === 1 ? 'story' : 'stories'}` : 'No recent headlines';
    if (!items.length) {
      list.append(Object.assign(document.createElement('p'), { className: 'news-empty', textContent: 'No recent news found for this asset.' }));
      return;
    }
    for (const item of items) {
      const article = document.createElement('article');
      article.className = 'news-item';
      const link = document.createElement('a');
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.title;
      const byline = document.createElement('p');
      byline.className = 'news-meta';
      byline.textContent = [item.publisher, newsTime(item.published)].filter(Boolean).join(' · ');
      article.append(link, byline);
      if (item.summary) {
        const summary = document.createElement('p');
        summary.className = 'news-summary-text';
        summary.textContent = item.summary;
        article.append(summary);
      }
      list.append(article);
    }
  }

  // ---------- Actions ----------
  function select(symbol) {
    state.selected[state.market] = symbol;
    save();
    renderControls();
    renderWatchlist();
    if (state.ratio) startCryptoStream();
    loadChart();
    loadNews();
    if (Markets.isYahoo(state.market)) loadStockQuotes();
  }

  async function addSymbol(raw) {
    const market = state.market;
    let symbol = Markets.normalise(market, raw);
    if (!symbol) return setStatus(market === 'forex' ? 'Enter a pair such as EUR/USD.' : 'Enter a valid symbol.', true);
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
      loadNews();
      if (Markets.isYahoo(market)) loadStockQuotes();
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
    loadNews();
    if (Markets.isYahoo(market)) loadStockQuotes();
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
  // Chart toolbar: view buttons, A/L switches, pattern stepping, chart type.
  function initChartControls() {
    $('all-btn').onclick = () => {
      Charts.showAll(state.chart);
      Draw.refresh();
    };
    // The A and L switches in the corner of the chart.
    const press = (id, on) => {
      $(id).classList.toggle('active', on);
      $(id).setAttribute('aria-pressed', on);
    };
    let wasAuto = true;
    const showAuto = () => {
      const on = Charts.isAuto(state.chart);
      if (on !== wasAuto) Charts.setAuto(state.chart, on);
      wasAuto = on;
      press('auto-btn', on);
    };
    $('auto-btn').onclick = () => {
      wasAuto = !Charts.isAuto(state.chart);
      Charts.setAuto(state.chart, wasAuto);
      press('auto-btn', wasAuto);
      Draw.refresh();
    };
    let log = false;
    try { log = localStorage.getItem('chartex-log') === 'on'; } catch { /* storage unavailable */ }
    const applyLog = () => {
      press('log-btn', log);
      Charts.setLog(state.chart, log);
      Draw.refresh();
    };
    $('log-btn').onclick = () => {
      log = !log;
      try { localStorage.setItem('chartex-log', log ? 'on' : 'off'); } catch { /* storage unavailable */ }
      applyLog();
    };
    applyLog();
    press('auto-btn', true);
    // The library may change auto scale during any touch, drag or double tap on the chart.
    for (const type of ['pointerup', 'pointercancel', 'touchend', 'dblclick', 'wheel']) {
      $('chart').addEventListener(type, () => setTimeout(showAuto, 50), { passive: true });
    }
    $('elliott-prev').onclick = () => stepElliott(1);
    $('elliott-next').onclick = () => stepElliott(-1);
    $('harmonic-prev').onclick = () => stepHarmonic(1);
    $('harmonic-next').onclick = () => stepHarmonic(-1);
    $('reset-btn').onclick = () => {
      Charts.resetView(state.chart, state.candles.length);
      showAuto();
      Draw.refresh();
    };
    const setChartType = (type) => {
      state.type = type;
      $('type-select').value = type;
      Charts.setType(state.chart, type);
      showCandles(true);
      save();
      renderControls();
    };
    $('mobile-chart-toggle').onclick = () => setChartType(state.type === 'candles' ? 'line' : 'candles');
    $('type-select').onchange = (e) => {
      state.type = e.target.value;
      Charts.setType(state.chart, state.type);
      showCandles(true);
      save();
      renderControls();
    };
  }

  // The collapsible ticker panel beside the chart.
  function initTickerPanel() {
    const tickerPanel = $('ticker-panel');
    const tickerToggle = $('ticker-drawer-toggle');
    const landscapePhone = window.matchMedia('(orientation: landscape) and (max-height: 600px) and (max-width: 899px)');
    const setTickerCollapsed = (collapsed) => {
      tickerPanel.classList.toggle('tickers-collapsed', collapsed);
      tickerToggle.setAttribute('aria-expanded', String(!collapsed));
      tickerToggle.setAttribute('aria-label', collapsed ? 'Expand ticker panel' : 'Collapse ticker panel');
      tickerToggle.querySelector('span').textContent = collapsed ? '‹' : '›';
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    tickerToggle.onclick = () => setTickerCollapsed(!tickerPanel.classList.contains('tickers-collapsed'));
    landscapePhone.addEventListener('change', (e) => {
      setTickerCollapsed(false);
      if (e.matches) window.scrollTo(0, 0);
    });
    if (landscapePhone.matches) setTickerCollapsed(false);
  }

  // The in-app alert banner, including alerts pushed while the app is open.
  function initBanner() {
    $('banner-close').onclick = () => {
      $('banner').hidden = true;
      Extras.clearBadge();
    };
    navigator.serviceWorker?.addEventListener('message', (event) => {
      if (event.data?.type !== 'CHARTEX_PRICE_ALERT') return;
      const messages = Array.isArray(event.data.messages) ? event.data.messages : [];
      if (!messages.length) return;
      $('banner-text').textContent = messages.join(' · ');
      $('banner').hidden = false;
      Extras.clearBadge();
    });
  }

  // Keeps data fresh: after time away, and every minute while visible.
  function initRefresh() {
    // After time away the price stream may have silently died and the data is old.
    let hiddenAt = 0;
    const resume = () => {
      startCryptoStream();
      loadChart({ silent: true });
      for (const market of Markets.MARKETS.filter(Markets.isYahoo)) {
        if (state.market === market) loadStockQuotes(market);
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (Date.now() - hiddenAt > 20_000) resume();
    });
    window.addEventListener('pageshow', (event) => { if (event.persisted) resume(); });
    window.addEventListener('online', resume);

    setInterval(() => {
      if (document.hidden) return;
      loadChart({ silent: true });
      for (const market of Markets.MARKETS.filter(Markets.isYahoo)) {
        if (state.market === market || state.lists[market].some((s) => Extras.alertFor(`${market}:${s}`))) loadStockQuotes(market);
      }
    }, 60_000);
  }

  function init() {
    state.chart = Charts.create({ price: $('chart'), volumeProfile: $('volume-profile'), rsi: $('rsi-chart'), macd: $('macd-chart'), orderflow: $('orderflow-chart'), ...Object.fromEntries(Charts.OSCILLATORS.map((key) => [key, $(`${key}-chart`)])) });
    initLegend();
    Charts.setSettings(state.chart, state.indSettings);
    paneTitles();
    Charts.setType(state.chart, state.type);
    Draw.init(state.chart, $('draw-layer'), showTool);
    applyIndicators();

    Toolbar.init();
    document.querySelectorAll('[data-ind]').forEach((b) => {
      b.onclick = () => {
        state.indicators[b.dataset.ind] = !state.indicators[b.dataset.ind];
        save();
        applyIndicators();
      };
    });
    document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => Draw.setTool(b.dataset.tool); });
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
    state.chart.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 50) loadOlder();
    });
    initChartControls();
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
    initTickerPanel();

    $('menu-btn').onclick = () => Menu.open(state.lists, state.selected);
    $('remove-btn').onclick = removeCurrent;
    $('ratio-btn').onclick = () => {
      state.ratio = !state.ratio;
      renderControls();
      startCryptoStream();
      loadChart();
    };
    Portfolio.init({
      label,
      toast,
      onClose: renderCard,
      onCurrency: () => { renderConverted(); renderCard(); },
    });
    Money.onRate(() => { renderConverted(); renderCard(); });
    Suggest.attach($('search-input'), () => state.market, (symbol) => {
      $('search-input').blur();
      addSymbol(symbol);
    });
    $('edit-btn').onclick = openEditor;
    addIndicatorGears();
    $('replay-btn').onclick = startReplay;
    $('replay-back').onclick = () => { pauseReplay(); stepReplay(-1); };
    $('replay-forward').onclick = () => { pauseReplay(); stepReplay(1); };
    $('replay-play').onclick = playReplay;
    $('replay-exit').onclick = stopReplay;
    $('replay-speed').onchange = () => { if (state.replayTimer) { pauseReplay(); playReplay(); } };
    $('compare-form').onsubmit = (e) => {
      e.preventDefault();
      const symbol = Markets.normalise(state.market, $('compare-input').value);
      if (!symbol) return toast('Enter a symbol to compare');
      state.compare = { market: state.market, symbol, candles: [] };
      $('compare-input').value = '';
      loadCompare();
    };
    $('compare-clear').onclick = () => {
      state.compare = null;
      showCompare();
    };
    $('test-push').onclick = async () => {
      $('test-push').disabled = true;
      $('test-result').textContent = 'Sending…';
      await Extras.askPermission();
      $('test-result').textContent = await Push.test(Extras.alerts());
      $('test-push').disabled = false;
    };
    $('input-holding').oninput = () => { editorState.dirty = true; };
    // The side watchlist sits under the header, whatever its height.
    new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty('--top', `${entry.target.offsetHeight}px`);
    }).observe(document.querySelector('.topbar'));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) Draw.cancel();
    });
    $('editor').onclose = saveEditor;
    initBanner();

    // Clear a badge left over from an earlier visit.
    Extras.clearBadge();
    loadSentiment();
    Push.sync(Extras.alerts()); // keeps the background alerts in step with this device
    setInterval(loadSentiment, 3600_000);
    $('search-form').onsubmit = (e) => {
      e.preventDefault();
      addSymbol($('search-input').value);
    };

    renderControls();
    renderWatchlist();
    startCryptoStream();
    loadChart();
    loadNews();
    if (Markets.isYahoo(state.market)) loadStockQuotes();
    initRefresh();
  }

  init();
})();
