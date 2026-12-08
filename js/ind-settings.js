// ind-settings.js — what can be changed on each indicator (its lengths and the colour
// of each line), the defaults, and the dialog that edits them.

const IndSettings = (() => {
  const GREEN = '#a9d676';
  const RED = '#e57b86';
  const length = (k, label, def, min = 1, max = 500) => ({ k, label, def, min, max, step: 1 });
  const decimal = (k, label, def, min, max, step) => ({ k, label, def, min, max, step });
  const line = (k, label, color) => ({ k, label, color });
  const band = (upper, mid, lower) => [line('upper', 'Upper', upper), line('mid', 'Middle', mid), line('lower', 'Lower', lower)];

  const SCHEMA = {
    sma: { title: 'SMA', params: [length('period', 'Length', 20)], lines: [line('line', 'Line', '#d9ad6c')] },
    sma50: { title: 'SMA', params: [length('period', 'Length', 50)], lines: [line('line', 'Line', '#6fc3c9')] },
    sma200: { title: 'SMA', params: [length('period', 'Length', 200)], lines: [line('line', 'Line', '#e0e0a0')] },
    ema20: { title: 'EMA', params: [length('period', 'Length', 20)], lines: [line('line', 'Line', '#e39a6f')] },
    ema: { title: 'EMA', params: [length('period', 'Length', 50)], lines: [line('line', 'Line', '#7e9ce6')] },
    bb: { title: 'Bollinger Bands', params: [length('period', 'Length', 20), decimal('mult', 'Deviations', 2, 0.5, 6, 0.5)], lines: band('#a592e0', '#5d548c', '#a592e0') },
    keltner: { title: 'Keltner Channels', params: [length('period', 'EMA length', 20), length('atr', 'ATR length', 10), decimal('mult', 'Multiplier', 2, 0.5, 6, 0.5)], lines: band('#6fc3c9', '#3f7f84', '#6fc3c9') },
    donchian: { title: 'Donchian Channels', params: [length('period', 'Length', 20)], lines: band('#e39a6f', '#8c5f45', '#e39a6f') },
    ichimoku: { title: 'Ichimoku Cloud', params: [length('conversion', 'Conversion', 9), length('base', 'Base', 26), length('spanB', 'Span B', 52)], lines: [line('tenkan', 'Conversion', '#6fa8e6'), line('kijun', 'Base', '#e0645c'), line('spanA', 'Span A', '#a9d676'), line('spanB', 'Span B', '#e57b86')] },
    supertrend: { title: 'Supertrend', params: [length('period', 'ATR length', 10), decimal('mult', 'Multiplier', 3, 0.5, 10, 0.5)], lines: [line('up', 'Uptrend', GREEN), line('down', 'Downtrend', RED)] },
    psar: { title: 'Parabolic SAR', params: [decimal('step', 'Step', 0.02, 0.005, 0.2, 0.005), decimal('max', 'Maximum', 0.2, 0.05, 1, 0.05)], lines: [line('line', 'Dots', '#f2c66d')] },
    vwap: { title: 'VWAP', params: [], lines: [line('line', 'Line', '#f2c66d')] },
    volume: { title: 'Volume', params: [], lines: [line('up', 'Up candles', GREEN), line('down', 'Down candles', RED)] },
    rsi: { title: 'RSI', params: [length('period', 'Length', 14, 2, 200)], lines: [line('line', 'Line', '#d885b4')] },
    macd: { title: 'MACD', params: [length('fast', 'Fast', 12), length('slow', 'Slow', 26), length('signal', 'Signal', 9)], lines: [line('macd', 'MACD', '#7e9ce6'), line('signal', 'Signal', '#d9ad6c'), line('up', 'Histogram up', GREEN), line('down', 'Histogram down', RED)] },
    stoch: { title: 'Stochastic', params: [length('period', '%K length', 14), length('smooth', '%K smoothing', 3), length('dSmooth', '%D smoothing', 3)], lines: [line('k', '%K', '#7e9ce6'), line('d', '%D', '#e39a6f')] },
    willr: { title: 'Williams %R', params: [length('period', 'Length', 14, 2, 200)], lines: [line('value', 'Line', '#d885b4')] },
    cci: { title: 'CCI', params: [length('period', 'Length', 20, 2, 200)], lines: [line('value', 'Line', '#6fc3c9')] },
    mfi: { title: 'MFI', params: [length('period', 'Length', 14, 2, 200)], lines: [line('value', 'Line', '#a592e0')] },
    adx: { title: 'ADX', params: [length('period', 'Length', 14, 2, 100)], lines: [line('adx', 'ADX', '#f2c66d'), line('plus', '+DI', GREEN), line('minus', '-DI', RED)] },
    atr: { title: 'ATR', params: [length('period', 'Length', 14, 2, 200)], lines: [line('value', 'Line', '#e0e0a0')] },
    obv: { title: 'On-Balance Volume', params: [], lines: [line('value', 'Line', '#7e9ce6')] },
  };

  // `all` is the saved settings: { indicator: { values: {...}, colors: {...}, width } }.
  const value = (all, key, name) => {
    const mine = all?.[key]?.values?.[name];
    return Number.isFinite(mine) ? mine : SCHEMA[key].params.find((p) => p.k === name).def;
  };
  const color = (all, key, name) => all?.[key]?.colors?.[name] || SCHEMA[key].lines.find((l) => l.k === name).color;
  const width = (all, key) => all?.[key]?.width || 0; // 0 leaves each line at its own default

  // Title for a pane, such as "RSI 14" or "MACD 12 26 9".
  const title = (all, key) => {
    const spec = SCHEMA[key];
    return [spec.title, ...spec.params.map((p) => value(all, key, p.k))].join(' ');
  };

  let dialog = null;

  function open(key, all, change) {
    const spec = SCHEMA[key];
    if (!spec) return;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'settings-dialog';
      document.body.append(dialog);
    }
    const mine = () => (all[key] ||= {});
    const row = (html) => Object.assign(document.createElement('div'), { className: 'settings-row', innerHTML: html });
    const body = document.createElement('div');
    body.append(Object.assign(document.createElement('h3'), { textContent: `${spec.title} settings` }));
    for (const p of spec.params) {
      body.append(row(`<label>${p.label} <input type="number" data-p="${p.k}" min="${p.min}" max="${p.max}" step="${p.step}" value="${value(all, key, p.k)}"></label>`));
    }
    for (const l of spec.lines) {
      body.append(row(`<label>${l.label} <input type="color" data-c="${l.k}" value="${color(all, key, l.k)}"></label>`));
    }
    if (!['volume', 'psar'].includes(key)) {
      body.append(row(`<label>Line thickness <select data-w>${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${width(all, key) === n ? 'selected' : ''}>${n ? `${n}px` : 'Default'}</option>`).join('')}</select></label>`));
    }
    body.append(row('<button type="button" data-reset>Reset to default</button><button type="button" data-close class="settings-done">Done</button>'));
    dialog.replaceChildren(body);
    dialog.oninput = (e) => {
      const t = e.target;
      if (t.dataset.p) {
        const n = Number(t.value), p = spec.params.find((x) => x.k === t.dataset.p);
        if (!Number.isFinite(n) || n < p.min || n > p.max) return;
        (mine().values ||= {})[t.dataset.p] = n;
      } else if (t.dataset.c) (mine().colors ||= {})[t.dataset.c] = t.value;
      else if (t.dataset.w !== undefined) mine().width = Number(t.value);
      else return;
      change();
    };
    dialog.onclick = (e) => {
      if (e.target.dataset.reset !== undefined) { delete all[key]; change(); open(key, all, change); }
      if (e.target === dialog || e.target.dataset.close !== undefined) dialog.close();
    };
    dialog.showModal();
  }

  return { GREEN, RED, SCHEMA, value, color, width, title, open };
})();
