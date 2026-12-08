// charts.js — Lightweight Charts wrapper: price chart, overlays, RSI and MACD panels.

const Charts = (() => {
  const RED = '#e57b86';
  const GREEN = '#a9d676';
  const AXIS_WIDTH = 72; // same on every chart so the panels line up

  // ---------- Time axis labels ----------
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n) => String(n).padStart(2, '0');
  let intraday = false;

  // Times show in the phone's own time zone. Daily and longer candles are dated in UTC.
  function parts(time) {
    const d = new Date(time * 1000);
    return intraday
      ? { day: d.getDate(), month: MONTHS[d.getMonth()], year: d.getFullYear(), clock: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
      : { day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear(), clock: '' };
  }

  // type: 0 = year, 1 = month, 2 = day, 3 and 4 = time of day
  function tickLabel(time, type) {
    const t = parts(time);
    if (type === 0) return String(t.year);
    if (type === 1) return t.month;
    if (type === 2) return `${t.day} ${t.month}`;
    return t.clock;
  }

  function crosshairLabel(time) {
    const t = parts(time);
    return intraday ? `${t.day} ${t.month} ${t.clock}` : `${t.day} ${t.month} ${t.year}`;
  }

  function base(container) {
    const guide = {
      color: 'rgba(220,222,242,0.2)',
      width: 1,
      style: LightweightCharts.LineStyle.Dashed,
      labelVisible: false,
    };
    return LightweightCharts.createChart(container, {
      layout: { background: { color: 'transparent' }, textColor: '#8b8fb5', fontSize: 11 },
      localization: { timeFormatter: crosshairLabel },
      grid: {
        vertLines: { color: 'rgba(139,143,181,0.14)' },
        horzLines: { color: 'rgba(139,143,181,0.14)' },
      },
      rightPriceScale: { visible: true, borderVisible: false, minimumWidth: AXIS_WIDTH },
      // A short character length packs the labels, and so the vertical gridlines, closer together.
      timeScale: { visible: false, rightOffset: 3, tickMarkFormatter: tickLabel, tickMarkMaxCharacterLength: 5, minBarSpacing: 0.02 },
      crosshair: { mode: LightweightCharts.CrosshairMode.Magnet, vertLine: guide, horzLine: guide },
      autoSize: true,
      // Vertical swipes still scroll the page.
      handleScroll: { horzTouchDrag: true, vertTouchDrag: true, pressedMouseMove: true, mouseWheel: true },
      handleScale: true,
    });
  }

  const thin = (chart, color) => chart.addLineSeries({
    color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
  });

  // Extra oscillator panes, each built from this table. `levels` draw guide lines.
  const OSCILLATORS = {
    // `v(name)` reads a setting, so the lengths follow the settings dialog.
    stoch: { lines: { k: '#7e9ce6', d: '#e39a6f' }, levels: [80, 20], compute: (d, v) => Indicators.stochastic(d, v('period'), v('smooth'), v('dSmooth')) },
    willr: { lines: { value: '#d885b4' }, levels: [-20, -80], compute: (d, v) => ({ value: Indicators.williamsR(d, v('period')) }) },
    cci: { lines: { value: '#6fc3c9' }, levels: [100, -100], compute: (d, v) => ({ value: Indicators.cci(d, v('period')) }) },
    mfi: { lines: { value: '#a592e0' }, levels: [80, 20], compute: (d, v) => ({ value: Indicators.mfi(d, v('period')) }) },
    adx: { lines: { adx: '#f2c66d', plus: GREEN, minus: RED }, levels: [25], compute: (d, v) => Indicators.adx(d, v('period')) },
    atr: { lines: { value: '#e0e0a0' }, levels: [], compute: (d, v) => ({ value: Indicators.atr(d, v('period')) }) },
    obv: { lines: { value: '#7e9ce6' }, levels: [], compute: (d) => ({ value: Indicators.obv(d) }) },
  };

  function create(els) {
    const chart = base(els.price);
    chart.applyOptions({
      timeScale: { visible: true, borderVisible: true, borderColor: '#363a63', secondsVisible: false },
      crosshair: { vertLine: { labelVisible: true, labelBackgroundColor: '#363a63' } },
    });
    const volume = chart.addHistogramSeries({
      priceScaleId: '', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    const line = chart.addLineSeries({ color: GREEN, lineWidth: 2, priceLineStyle: LightweightCharts.LineStyle.Dotted });
    const candles = chart.addCandlestickSeries({
      upColor: GREEN, downColor: RED, wickUpColor: GREEN, wickDownColor: RED,
      borderVisible: false, visible: false,
    });
    const area = chart.addAreaSeries({
      lineColor: GREEN, lineWidth: 2, topColor: 'rgba(169,214,118,0.25)', bottomColor: 'rgba(169,214,118,0)', visible: false,
    });
    const bars = chart.addBarSeries({ upColor: GREEN, downColor: RED, visible: false });
    const vwap = thin(chart, '#f2c66d');
    vwap.applyOptions({ lineWidth: 2, lastValueVisible: true, title: 'VWAP' });
    const compare = thin(chart, '#ff9ecb');
    compare.applyOptions({ lineWidth: 2, lastValueVisible: true, visible: false });
    const overlays = {
      sma50: thin(chart, '#6fc3c9'),
      sma200: thin(chart, '#e0e0a0'),
      ema20: thin(chart, '#e39a6f'),
      sma: thin(chart, '#d9ad6c'),
      ema: thin(chart, '#7e9ce6'),
      bbUpper: thin(chart, '#a592e0'),
      bbMid: thin(chart, '#5d548c'),
      bbLower: thin(chart, '#a592e0'),
      tenkan: thin(chart, '#6fa8e6'),
      kijun: thin(chart, '#e0645c'),
      spanA: thin(chart, 'rgba(169,214,118,0.7)'),
      spanB: thin(chart, 'rgba(229,123,134,0.7)'),
      supertrend: thin(chart, GREEN),
      psar: thin(chart, '#f2c66d'),
      kcUpper: thin(chart, '#6fc3c9'),
      kcMid: thin(chart, '#3f7f84'),
      kcLower: thin(chart, '#6fc3c9'),
      dcUpper: thin(chart, '#e39a6f'),
      dcMid: thin(chart, '#8c5f45'),
      dcLower: thin(chart, '#e39a6f'),
    };
    overlays.supertrend.applyOptions({ lineWidth: 2 });
    overlays.psar.applyOptions({ lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2 });
    for (const key of ['spanA', 'spanB']) overlays[key].applyOptions({ lineStyle: LightweightCharts.LineStyle.Dashed });
    for (const key of ['bbMid', 'kcMid', 'dcMid']) overlays[key].applyOptions({ lineStyle: LightweightCharts.LineStyle.Dotted });

    const rsiChart = base(els.rsi);
    const rsi = thin(rsiChart, '#d885b4');
    for (const price of [70, 30]) {
      rsi.createPriceLine({ price, color: '#363a63', lineWidth: 1, axisLabelVisible: true });
    }

    const macdChart = base(els.macd);
    const hist = macdChart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
    const macd = thin(macdChart, '#7e9ce6');
    const signal = thin(macdChart, '#d9ad6c');

    const orderflowChart = base(els.orderflow);
    const orderflow = orderflowChart.addHistogramSeries({
      priceLineVisible: false, lastValueVisible: true,
      priceFormat: { type: 'volume' },
    });
    // CVD uses its own left-hand scale because its cumulative units differ
    // from each candle's volume delta on the histogram.
    orderflowChart.priceScale('left').applyOptions({
      visible: true, borderVisible: false, minimumWidth: AXIS_WIDTH,
    });
    const cvd = orderflowChart.addLineSeries({
      color: '#7e9ce6', lineWidth: 2, priceLineVisible: false,
      lastValueVisible: true, crosshairMarkerVisible: true,
      priceScaleId: 'left',
    });

    const oscillators = {};
    for (const [key, spec] of Object.entries(OSCILLATORS)) {
      if (!els[key]) continue;
      const pane = base(els[key]);
      const series = {};
      for (const [name, color] of Object.entries(spec.lines)) series[name] = thin(pane, color);
      const first = Object.values(series)[0];
      for (const price of spec.levels) first.createPriceLine({ price, color: '#363a63', lineWidth: 1, axisLabelVisible: true });
      oscillators[key] = { chart: pane, series };
    }

    // Keep the time axis in lockstep whichever panel the user pans or zooms.
    // A guard prevents the range updates we apply to sibling charts from looping.
    const syncedCharts = [chart, rsiChart, macdChart, orderflowChart, ...Object.values(oscillators).map((o) => o.chart)];
    let syncingRange = false;
    for (const source of syncedCharts) {
      source.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (!range || syncingRange) return;
        syncingRange = true;
        try {
          for (const target of syncedCharts) {
            if (target === source) continue;
            target.timeScale().setVisibleLogicalRange(range);
          }
        } finally {
          syncingRange = false;
        }
      });
    }

    const profileCanvas = els.volumeProfile;
    const profileCtx = profileCanvas?.getContext('2d');
    let profileData = [];
    const drawVolumeProfile = () => {
      if (!profileCanvas || !profileCtx) return;
      const rect = profileCanvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      profileCanvas.width = Math.max(1, Math.round(rect.width * dpr));
      profileCanvas.height = Math.max(1, Math.round(rect.height * dpr));
      profileCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      profileCtx.clearRect(0, 0, rect.width, rect.height);
      if (!profileData.length) return;
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range) return;
      const first = Math.max(0, Math.floor(range.from));
      const last = Math.min(profileData.length - 1, Math.ceil(range.to));
      const visible = profileData.slice(first, last + 1).filter(d => d && Number.isFinite(d.high) && Number.isFinite(d.low) && Number.isFinite(d.volume));
      if (!visible.length) return;
      const topPrice = chart.priceScale('right').coordinateToPrice(0);
      const bottomPrice = chart.priceScale('right').coordinateToPrice(rect.height);
      if (!(Number.isFinite(topPrice) && Number.isFinite(bottomPrice))) return;
      const low = Math.min(topPrice, bottomPrice), high = Math.max(topPrice, bottomPrice);
      if (!(high > low)) return;
      const bins =  fortyBins();
      for (const candle of visible) {
        const candleLow = Math.max(low, candle.low), candleHigh = Math.min(high, candle.high);
        if (candleHigh < candleLow) continue;
        const span = Math.max(1e-12, candle.high - candle.low);
        const start = Math.max(0, Math.floor((candleLow - low) / (high - low) * bins.length));
        const end = Math.min(bins.length - 1, Math.floor((candleHigh - low) / (high - low) * bins.length));
        const count = Math.max(1, end - start + 1);
        for (let i = start; i <= end; i++) bins[i] += candle.volume * ((candleHigh - candleLow) / span) / count;
      }
      const max = Math.max(...bins);
      if (!max) return;
      const plotRight = Math.max(0, rect.width - chart.priceScale('right').width());
      const barMax = Math.min(104, plotRight * 0.34);
      profileCtx.fillStyle = 'rgba(111,195,201,0.25)';
      bins.forEach((volume, i) => {
        if (!volume) return;
        const y1 = chart.priceScale('right').priceToCoordinate(low + (i / bins.length) * (high - low));
        const y2 = chart.priceScale('right').priceToCoordinate(low + ((i + 1) / bins.length) * (high - low));
        if (y1 === null || y2 === null) return;
        const width = volume / max * barMax;
        profileCtx.fillRect(plotRight - width, Math.min(y1, y2), width, Math.max(1, Math.abs(y2 - y1)));
      });
      const poc = bins.indexOf(max);
      // 70% value area expands outward from the point of control.
      const totalVolume = bins.reduce((sum, value) => sum + value, 0);
      let valueArea = bins[poc] || 0, lower = poc, upper = poc;
      while (totalVolume > 0 && valueArea < totalVolume * 0.70 && (lower > 0 || upper < bins.length - 1)) {
        const below = lower > 0 ? bins[lower - 1] : -1;
        const above = upper < bins.length - 1 ? bins[upper + 1] : -1;
        if (above >= below && upper < bins.length - 1) { upper++; valueArea += bins[upper]; }
        else if (lower > 0) { lower--; valueArea += bins[lower]; }
        else break;
      }
      const priceY = (index) => chart.priceScale('right').priceToCoordinate(low + ((index + 0.5) / bins.length) * (high - low));
      const drawLevel = (index, color, thickness) => {
        const y = priceY(index);
        if (y !== null) {
          profileCtx.fillStyle = color;
          profileCtx.fillRect(plotRight - barMax, y - thickness / 2, barMax, thickness);
        }
      };
      drawLevel(poc, 'rgba(242,198,109,0.95)', 2); // POC
      drawLevel(upper, 'rgba(111,195,201,0.9)', 1); // VAH
      drawLevel(lower, 'rgba(111,195,201,0.9)', 1); // VAL
    };
    const fortyBins = () => new Array(40).fill(0);
    chart.timeScale().subscribeVisibleLogicalRangeChange(drawVolumeProfile);
    const profileObserver = profileCanvas && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(drawVolumeProfile) : null;
    if (profileObserver) profileObserver.observe(profileCanvas.parentElement);
    return { chart, line, area, bars, candles, volume, overlays, vwap, compare, profileCanvas, drawVolumeProfile, rsiChart, rsi, macdChart, hist, macd, signal, orderflowChart, orderflow, cvd, oscillators, syncedCharts, settings: {}, lastData: [], type: 'line' };
  }

  function precisionFor(price) {
    const precision = price >= 1000 ? 2 : price >= 10 ? 3 : price >= 1 ? 4 : price >= 0.01 ? 5 : 8;
    return { type: 'price', precision, minMove: 1 / 10 ** precision };
  }

  const VISIBLE = 100; // candles on screen to start with

  function resetView(c, count) {
    const scale = c.chart.timeScale();
    c.chart.priceScale('right').applyOptions({ autoScale: true });
    if (count > VISIBLE) scale.setVisibleLogicalRange({ from: count - VISIBLE, to: count + 3 });
    else scale.fitContent();
  }

  function setData(c, data, keepView = false) {
    c.lastData = data;
    const v = (key, name) => IndSettings.value(c.settings, key, name);
    const colour = (key, name) => IndSettings.color(c.settings, key, name);
    const closes = data.map((d) => d.close);
    // Points without a value keep every series on the same time positions.
    const points = (values) => data.map((d, i) => (values[i] === null ? { time: d.time } : { time: d.time, value: values[i] }));

    c.line.setData(points(closes));
    profileData = data;
    c.drawVolumeProfile?.();
    let session = null, cumulativePV = 0, cumulativeVolume = 0;
    c.vwap.setData(data.map((d) => {
      const day = new Date(d.time * 1000).toISOString().slice(0, 10);
      if (day !== session) { session = day; cumulativePV = 0; cumulativeVolume = 0; }
      const volume = Number(d.volume) || 0;
      cumulativePV += ((d.high + d.low + d.close) / 3) * volume;
      cumulativeVolume += volume;
      return { time: d.time, value: cumulativeVolume ? cumulativePV / cumulativeVolume : (d.high + d.low + d.close) / 3 };
    }));
    c.area.setData(points(closes));
    c.bars.setData(data);
    c.candles.setData(c.type === 'heikin' ? heikin(data) : data);
    c.volume.setData(data.map((d) => ({
      time: d.time, value: d.volume, color: withAlpha(d.close >= d.open ? colour('volume', 'up') : colour('volume', 'down'), 0.28),
    })));
    if (data.length) {
      const priceFormat = precisionFor(closes[closes.length - 1]);
      [c.line, c.area, c.bars, c.candles, ...Object.values(c.overlays)].forEach((s) => s.applyOptions({ priceFormat }));
    }

    const bb = Indicators.bollinger(closes, v('bb', 'period'), v('bb', 'mult'));
    c.overlays.sma.setData(points(Indicators.sma(closes, v('sma', 'period'))));
    c.overlays.ema.setData(points(Indicators.ema(closes, v('ema', 'period'))));
    c.overlays.sma50.setData(points(Indicators.sma(closes, v('sma50', 'period'))));
    c.overlays.sma200.setData(points(Indicators.sma(closes, v('sma200', 'period'))));
    c.overlays.ema20.setData(points(Indicators.ema(closes, v('ema20', 'period'))));
    c.overlays.bbUpper.setData(points(bb.upper));
    c.overlays.bbMid.setData(points(bb.mid));
    c.overlays.bbLower.setData(points(bb.lower));

    const ichimoku = Indicators.ichimoku(data, v('ichimoku', 'conversion'), v('ichimoku', 'base'), v('ichimoku', 'spanB'), v('ichimoku', 'base'));
    c.overlays.tenkan.setData(points(ichimoku.tenkan));
    c.overlays.kijun.setData(points(ichimoku.kijun));
    c.overlays.spanA.setData(points(ichimoku.spanA));
    c.overlays.spanB.setData(points(ichimoku.spanB));
    const trend = Indicators.supertrend(data, v('supertrend', 'period'), v('supertrend', 'mult'));
    c.overlays.supertrend.setData(trend.line.map((x, i) => (x === null ? { time: data[i].time } : { time: data[i].time, value: x, color: trend.up[i] ? colour('supertrend', 'up') : colour('supertrend', 'down') })));
    c.overlays.psar.setData(points(Indicators.psar(data, v('psar', 'step'), v('psar', 'max'))));
    const keltner = Indicators.keltner(data, v('keltner', 'period'), v('keltner', 'atr'), v('keltner', 'mult')), donchian = Indicators.donchian(data, v('donchian', 'period'));
    c.overlays.kcUpper.setData(points(keltner.upper));
    c.overlays.kcMid.setData(points(keltner.mid));
    c.overlays.kcLower.setData(points(keltner.lower));
    c.overlays.dcUpper.setData(points(donchian.upper));
    c.overlays.dcMid.setData(points(donchian.mid));
    c.overlays.dcLower.setData(points(donchian.lower));

    c.rsi.setData(points(Indicators.rsi(closes, v('rsi', 'period'))));
    const m = Indicators.macd(closes, v('macd', 'fast'), v('macd', 'slow'), v('macd', 'signal'));
    c.macd.setData(points(m.line));
    c.signal.setData(points(m.signal));
    c.hist.setData(points(m.hist).map((p) => ({ ...p, color: p.value >= 0 ? colour('macd', 'up') : colour('macd', 'down') })));
    for (const [key, spec] of Object.entries(OSCILLATORS)) {
      const pane = c.oscillators[key];
      if (!pane) continue;
      const result = spec.compute(data, (name) => v(key, name));
      for (const [name, series] of Object.entries(pane.series)) series.setData(points(result[name]));
    }
    const flowRows = data.filter((d) => Number.isFinite(d.delta));
    c.orderflow.setData(flowRows.map((d) => ({
      time: d.time, value: d.delta, color: d.delta >= 0 ? GREEN : RED,
    })));
    let cumulativeDelta = 0;
    c.cvd.setData(flowRows.map((d) => {
      cumulativeDelta += d.delta;
      return { time: d.time, value: cumulativeDelta };
    }));

    if (!keepView) resetView(c, data.length);
  }

  const showAll = (c) => c.chart.timeScale().fitContent();
  // A log scale keeps early years readable when the price has multiplied many times.
  const setLog = (c, on) => c.chart.priceScale('right').applyOptions({ mode: on ? 1 : 0 });

  // Dragging the price axis switches auto scale off inside the chart library.
  const isAuto = (c) => c.chart.priceScale('right').options?.().autoScale ?? true;
  function setAuto(c, on) {
    c.chart.priceScale('right').applyOptions({ autoScale: on });
    // With auto scale off, a finger can move the chart up and down too.
    c.chart.applyOptions({ handleScroll: { horzTouchDrag: true, vertTouchDrag: true, pressedMouseMove: true, mouseWheel: true } });
  }

  // Overlay lines that one Indicators button switches on and off together.
  const OVERLAY_GROUPS = {
    bb: ['bbUpper', 'bbMid', 'bbLower'],
    ichimoku: ['tenkan', 'kijun', 'spanA', 'spanB'],
    supertrend: ['supertrend'],
    psar: ['psar'],
    keltner: ['kcUpper', 'kcMid', 'kcLower'],
    donchian: ['dcUpper', 'dcMid', 'dcLower'],
  };

  function setIndicators(c, on) {
    c.volume.applyOptions({ visible: on.volume });
    c.vwap.applyOptions({ visible: Boolean(on.vwap) });
    if (c.profileCanvas) c.profileCanvas.style.display = on.volumeProfile ? 'block' : 'none';
    c.drawVolumeProfile?.();
    for (const key of ['sma', 'sma50', 'sma200', 'ema20']) c.overlays[key].applyOptions({ visible: on[key] });
    c.overlays.ema.applyOptions({ visible: on.ema });
    for (const [indicator, keys] of Object.entries(OVERLAY_GROUPS)) {
      for (const key of keys) c.overlays[key].applyOptions({ visible: Boolean(on[indicator]) });
    }
    // The panels may have just been unhidden, so line them up once they have a size.
    requestAnimationFrame(() => {
      const range = c.chart.timeScale().getVisibleLogicalRange();
      if (range) c.syncedCharts.slice(1).forEach((x) => x.timeScale().setVisibleLogicalRange(range));
    });
  }

  // A second symbol drawn on the same axis. It is scaled so both start from the same
  // price where they first overlap, which shows which of the two moved more.
  function setCompare(c, other, main, title) {
    const closes = new Map(other.map((d) => [d.time, d.close]));
    const start = main.find((d) => closes.has(d.time));
    if (!start || !closes.get(start.time)) {
      c.compare.setData([]);
      c.compare.applyOptions({ visible: false });
      return;
    }
    const scale = start.close / closes.get(start.time);
    c.compare.setData(main.filter((d) => closes.has(d.time) && d.time >= start.time).map((d) => ({ time: d.time, value: closes.get(d.time) * scale })));
    c.compare.applyOptions({ visible: true, title, priceFormat: precisionFor(start.close) });
  }

  function setTrend(c, isUp) {
    const color = isUp ? GREEN : RED;
    c.line.applyOptions({ color });
    c.area.applyOptions({
      lineColor: color, topColor: isUp ? 'rgba(169,214,118,0.25)' : 'rgba(229,123,134,0.25)',
    });
  }

  // Heikin Ashi candles: each is averaged with the one before it.
  function heikin(data) {
    let open;
    let close;
    return data.map((d) => {
      open = open === undefined ? (d.open + d.close) / 2 : (open + close) / 2;
      close = (d.open + d.high + d.low + d.close) / 4;
      return { ...d, open, close, high: Math.max(d.high, open, close), low: Math.min(d.low, open, close) };
    });
  }

  // The candles as drawn, for the magnet to snap to.
  const shown = (c, data) => (c.type === 'heikin' ? heikin(data) : data);

  const withAlpha = (hex, alpha) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  };

  // Which saved line colour each series takes.
  const LINE_OF = {
    sma: ['sma', 'line'], sma50: ['sma50', 'line'], sma200: ['sma200', 'line'], ema20: ['ema20', 'line'], ema: ['ema', 'line'],
    bbUpper: ['bb', 'upper'], bbMid: ['bb', 'mid'], bbLower: ['bb', 'lower'],
    kcUpper: ['keltner', 'upper'], kcMid: ['keltner', 'mid'], kcLower: ['keltner', 'lower'],
    dcUpper: ['donchian', 'upper'], dcMid: ['donchian', 'mid'], dcLower: ['donchian', 'lower'],
    tenkan: ['ichimoku', 'tenkan'], kijun: ['ichimoku', 'kijun'], spanA: ['ichimoku', 'spanA'], spanB: ['ichimoku', 'spanB'],
    psar: ['psar', 'line'],
  };
  const DEFAULT_WIDTH = { supertrend: 2 };

  // Applies the saved colours and thicknesses to the series.
  function applyStyle(c) {
    const style = (series, key, name, own = 1) => {
      const w = IndSettings.width(c.settings, key);
      series.applyOptions({ color: IndSettings.color(c.settings, key, name), lineWidth: w || own });
    };
    for (const [seriesKey, [key, name]] of Object.entries(LINE_OF)) style(c.overlays[seriesKey], key, name, DEFAULT_WIDTH[seriesKey]);
    style(c.vwap, 'vwap', 'line', 2);
    style(c.rsi, 'rsi', 'line');
    style(c.macd, 'macd', 'macd');
    style(c.signal, 'macd', 'signal');
    for (const [key, pane] of Object.entries(c.oscillators)) {
      for (const [name, series] of Object.entries(pane.series)) style(series, key, name);
    }
    c.overlays.psar.applyOptions({ lineWidth: 1 });
    // Supertrend takes its colours per point, so only its thickness is set here.
    c.overlays.supertrend.applyOptions({ lineWidth: IndSettings.width(c.settings, 'supertrend') || 2 });
  }

  // New settings: restyle and recalculate from the data already loaded.
  function setSettings(c, settings) {
    c.settings = settings;
    applyStyle(c);
    if (c.lastData.length) setData(c, c.lastData, true);
  }

  function setIntraday(c, on) {
    intraday = on;
    c.chart.applyOptions({ timeScale: { timeVisible: on } });
  }

  function setType(c, type) {
    c.type = type;
    c.line.applyOptions({ visible: type === 'line' });
    c.area.applyOptions({ visible: type === 'area' });
    c.bars.applyOptions({ visible: type === 'bars' });
    c.candles.applyOptions({ visible: type === 'candles' || type === 'heikin' });
  }

  return { create, OSCILLATORS: Object.keys(OSCILLATORS), showAll, setLog, setAuto, isAuto, shown, setData, setIndicators, setSettings, setCompare, setTrend, setType, setIntraday, resetView };
})();
