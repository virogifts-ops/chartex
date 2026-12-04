// charts.js — Lightweight Charts wrapper (line and candlestick).

const Charts = (() => {
  const RED = '#ff4b4b';
  const GREEN = '#a3ff12';

  function create(container) {
    const guide = {
      color: 'rgba(255,255,255,0.2)',
      width: 1,
      style: LightweightCharts.LineStyle.Dashed,
      labelVisible: false,
    };
    const chart = LightweightCharts.createChart(container, {
      layout: { background: { color: 'transparent' }, textColor: '#8e8e93' },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { visible: true, borderVisible: false },
      timeScale: { visible: false },
      crosshair: { mode: LightweightCharts.CrosshairMode.Magnet, vertLine: guide, horzLine: guide },
      autoSize: true,
      handleScroll: false,
      handleScale: false,
    });
    const line = chart.addLineSeries({
      color: GREEN,
      lineWidth: 2,
      priceLineStyle: LightweightCharts.LineStyle.Dotted,
    });
    const candles = chart.addCandlestickSeries({
      upColor: GREEN, downColor: RED, wickUpColor: GREEN, wickDownColor: RED,
      borderVisible: false, visible: false,
    });
    return { chart, line, candles };
  }

  function precisionFor(price) {
    const precision = price >= 1000 ? 2 : price >= 1 ? 3 : price >= 0.01 ? 5 : 8;
    return { type: 'price', precision, minMove: 1 / 10 ** precision };
  }

  function setData(c, data) {
    c.line.setData(data.map((d) => ({ time: d.time, value: d.close })));
    c.candles.setData(data);
    if (data.length) {
      const priceFormat = precisionFor(data[data.length - 1].close);
      c.line.applyOptions({ priceFormat });
      c.candles.applyOptions({ priceFormat });
    }
    c.chart.timeScale().fitContent();
  }

  function setTrend(c, isUp) {
    c.line.applyOptions({ color: isUp ? GREEN : RED });
  }

  function setType(c, type) {
    c.line.applyOptions({ visible: type === 'line' });
    c.candles.applyOptions({ visible: type === 'candles' });
  }

  return { create, setData, setTrend, setType };
})();
