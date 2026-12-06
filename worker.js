// Optional Cloudflare Worker: stock proxy for static hosting such as GitHub Pages.
// Deploy it, then set STOCK_PROXY in js/api.js to the Worker's URL.
// Set ALLOWED_ORIGIN to your site's origin, e.g. https://yourname.github.io
const ALLOWED_ORIGIN = 'https://virogifts-ops.github.io';

export default {
  async fetch(request) {
    const headers = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Content-Type': 'application/json',
    };
    const q = new URL(request.url).searchParams;

    // ?search=text returns matching tickers for the suggestions list.
    const search = q.get('search');
    if (search !== null) {
      if (!search.trim() || search.length > 30) {
        return new Response('{"error":"Bad parameters"}', { status: 400, headers });
      }
      const found = await fetch(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(search)}&quotesCount=8&newsCount=0`,
        { headers: { 'User-Agent': 'Mozilla/5.0' } },
      );
      return new Response(found.body, { status: found.status, headers });
    }

    // ?bitstamp=btcusd&start=time returns Bitcoin's early daily prices.
    if (q.has('bitstamp')) {
      const start = q.get('start') || '';
      if (q.get('bitstamp') !== 'btcusd' || !/^\d{9,10}$/.test(start)) {
        return new Response('{"error":"Bad parameters"}', { status: 400, headers });
      }
      const old = await fetch(`https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=${start}`);
      return new Response(old.body, { status: old.status, headers });
    }

    const symbol = q.get('symbol') || '';
    const period1 = q.get('period1'); // instead of range: everything since this time
    const range = q.get('range') || '';
    const interval = q.get('interval') || '';
    if (!/^[A-Z0-9.^=-]{1,15}$/.test(symbol) || !(period1 === null ? /^[0-9a-z]{1,4}$/.test(range) : /^-?\d{1,10}$/.test(period1)) || !/^[0-9a-z]{1,4}$/.test(interval)) {
      return new Response('{"error":"Bad parameters"}', { status: 400, headers });
    }
    const span = period1 === null ? `range=${range}` : `period1=${period1}&period2=${Math.floor(Date.now() / 1000)}`;
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${span}&interval=${interval}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    return new Response(res.body, { status: res.status, headers });
  },
};
