// export.js — a picture or PDF of the portfolio, with its value over time.

const Report = (() => {
  const PERIODS = { '1M': { label: 'past month', days: 31, range: '1mo' }, '6M': { label: 'past 6 months', days: 183, range: '6mo' }, '1Y': { label: 'past year', days: 366, range: '1y' } };
  const C = { bg: '#14162b', card: '#1f2240', text: '#dcdef2', muted: '#8b8fb5', green: '#a9d676', red: '#e57b86', grid: '#363a63' };
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const $ = (id) => document.getElementById(id);
  let label, period = '1M', request = 0, files = null;

  const dayOf = (time) => Math.floor((time + 43200) / 86400);
  const byDay = (candles) => new Map(candles.map((c) => [dayOf(c.time), c.close]));

  // Today's value of each holding, and its daily closes in the user's currency.
  async function holdingData({ key, amount }, p) {
    const [market, symbol] = key.split(':');
    const quote = await Portfolio.fetchQuote(market, symbol);
    const candles = market === 'crypto'
      ? await API.binanceKlines(symbol, '1d', p.days)
      : (await API.yahooChart(symbol, p.range, '1d')).candles;
    const [, from] = Money.major(1, quote.currency);
    const rateNow = await Money.rate(from);
    const rates = from === Money.current() ? null : byDay((await API.yahooChart(`${from}${Money.current()}=X`, p.range, '1d')).candles);
    const value = amount * Money.major(quote.price, quote.currency)[0] * rateNow;
    const closes = new Map([...byDay(candles)].map(([day, close]) => [day, amount * Money.major(close, quote.currency)[0]]));
    return { name: label(symbol), market, value, closes, rates, rateNow, change: quote.prev > 0 ? (quote.price / quote.prev - 1) * 100 : null };
  }

  // Adds the holdings up day by day. Gaps (weekends, holidays) carry the last close.
  function series(items, p) {
    const today = dayOf(Date.now() / 1000);
    const first = today - p.days;
    const last = items.map(() => ({ close: null, rate: null }));
    const days = [...new Set(items.flatMap((x) => [...x.closes.keys()]))].sort((a, b) => a - b);
    const points = [];
    for (const day of days) {
      let sum = 0, complete = true;
      items.forEach((x, i) => {
        const state = last[i];
        if (x.closes.has(day)) state.close = x.closes.get(day);
        if (!x.rates) state.rate = 1;
        else if (x.rates.has(day)) state.rate = x.rates.get(day);
        if (state.close === null || state.rate === null) complete = false;
        else sum += state.close * state.rate;
      });
      if (complete && day >= first && day < today) points.push({ day, value: sum });
    }
    points.push({ day: today, value: items.reduce((s, x) => s + x.value, 0) });
    return points;
  }

  const dateText = (day) => new Date(day * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });

  function draw(items, points, p, skipped) {
    const W = 1080, rows = items.slice(0, 40);
    const H = 900 + rows.length * 76 + 170;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    const text = (s, x, y, size, color = C.text, align = 'left', weight = 400) => {
      g.font = `${weight} ${size}px ${FONT}`;
      g.fillStyle = color;
      g.textAlign = align;
      g.fillText(s, x, y);
    };
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);

    const total = points.at(-1).value;
    const change = total - points[0].value;
    text('CharteX', 60, 90, 36, C.green, 'left', 600);
    text(dateText(points.at(-1).day), W - 60, 90, 28, C.muted, 'right');
    text(Extras.active().name, 60, 170, 34, C.muted);
    text(Money.format(total), 60, 260, 80, C.text, 'left', 600);
    if (points.length > 1 && points[0].value > 0) {
      text(`${Money.signed(change)} (${(change / points[0].value * 100).toFixed(2)}%) ${p.label}`, 60, 320, 32, change >= 0 ? C.green : C.red);
    }

    // Trend chart
    const box = { x: 60, y: 370, w: W - 120, h: 430 };
    const values = points.map((x) => x.value);
    let min = Math.min(...values), max = Math.max(...values);
    if (max === min) { min *= 0.99; max = max * 1.01 || 1; }
    const x = (i) => box.x + (points.length > 1 ? i / (points.length - 1) : 1) * box.w;
    const y = (v) => box.y + 40 + (1 - (v - min) / (max - min)) * (box.h - 80);
    g.strokeStyle = C.grid;
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gy = box.y + 40 + i * (box.h - 80) / 4;
      g.beginPath(); g.moveTo(box.x, gy); g.lineTo(box.x + box.w, gy); g.stroke();
    }
    g.strokeStyle = change >= 0 ? C.green : C.red;
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.beginPath();
    points.forEach((pt, i) => (i ? g.lineTo(x(i), y(pt.value)) : g.moveTo(x(i), y(pt.value))));
    g.stroke();
    text(Money.format(max), box.x, box.y + 28, 24, C.muted);
    text(Money.format(min), box.x, box.y + box.h - 8, 24, C.muted);
    text(dateText(points[0].day), box.x, box.y + box.h + 36, 24, C.muted);
    text(dateText(points.at(-1).day), box.x + box.w, box.y + box.h + 36, 24, C.muted, 'right');

    // Holdings, largest first
    let top = 880;
    text('Holding', 60, top, 26, C.muted);
    text('Value', W - 60, top, 26, C.muted, 'right');
    top += 24;
    for (const item of rows) {
      g.fillStyle = C.card;
      g.fillRect(60, top, W - 120, 66);
      text(item.name, 84, top + 43, 30, C.text, 'left', 600);
      if (item.change !== null) text(`${item.change >= 0 ? '+' : ''}${item.change.toFixed(2)}% today`, 560, top + 43, 26, item.change >= 0 ? C.green : C.red, 'center');
      text(Money.format(item.value), W - 84, top + 43, 30, C.text, 'right');
      top += 76;
    }
    const notes = [
      'The trend shows what your current holdings would have been worth.',
      'It does not include past buys or sales. Not financial advice.',
    ];
    if (items.length > rows.length) notes.unshift(`Plus ${items.length - rows.length} smaller holdings, included in the total.`);
    if (skipped) notes.unshift(`${skipped} holding(s) without price data are left out.`);
    notes.forEach((line, i) => text(line, 60, top + 40 + i * 34, 24, C.muted));
    return canvas;
  }

  const toBlob = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('Could not make the picture'))), type, quality));

  // A one-page PDF holding the picture as a JPEG, so no PDF library is needed.
  async function toPdf(canvas) {
    const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
    const w = 540, h = Math.round(canvas.height * w / canvas.width);
    const parts = [], offsets = [];
    let length = 0;
    const add = (data) => {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      parts.push(bytes);
      length += bytes.length;
    };
    const object = (n, body) => {
      offsets[n] = length;
      add(`${n} 0 obj\n`);
      body.forEach(add);
      add('\nendobj\n');
    };
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    add('%PDF-1.4\n');
    object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    object(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
    object(3, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`]);
    object(4, [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream']);
    object(5, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
    const xref = length;
    add(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
    add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function build() {
    const id = ++request;
    const p = PERIODS[period];
    files = null;
    $('ex-periods').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.period === period));
    $('ex-preview').hidden = true;
    $('ex-image').disabled = $('ex-pdf').disabled = true;
    $('ex-status').textContent = 'Preparing…';
    try {
      const results = await Promise.allSettled(Extras.holdings().map((h) => holdingData(h, p)));
      const items = results.filter((r) => r.status === 'fulfilled').map((r) => r.value).sort((a, b) => b.value - a.value);
      if (!items.length) throw new Error('No price data available');
      const canvas = draw(items, series(items, p), p, results.length - items.length);
      const name = `CharteX ${Extras.active().name} ${period}`.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
      const png = new File([await toBlob(canvas, 'image/png')], `${name}.png`, { type: 'image/png' });
      const pdf = new File([await toPdf(canvas)], `${name}.pdf`, { type: 'application/pdf' });
      if (id !== request) return;
      files = { png, pdf };
      URL.revokeObjectURL($('ex-preview').src);
      $('ex-preview').src = URL.createObjectURL(png);
      $('ex-preview').hidden = false;
      $('ex-image').disabled = $('ex-pdf').disabled = false;
      $('ex-status').textContent = '';
    } catch (err) {
      if (id === request) $('ex-status').textContent = `Couldn't prepare the export: ${err.message}`;
    }
  }

  // Phones get the share sheet (save, send, print); computers download the file.
  async function share(file) {
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return; // the user closed the sheet
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function open(labelFn) {
    label = labelFn;
    $('ex-periods').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        period = b.dataset.period;
        build();
      };
    });
    $('ex-image').onclick = () => files && share(files.png);
    $('ex-pdf').onclick = () => files && share(files.pdf);
    build();
  }

  return { open };
})();
