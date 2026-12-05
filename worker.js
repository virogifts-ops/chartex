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

    const symbol = q.get('symbol') || '';
    const range = q.get('range') || '';
    const interval = q.get('interval') || '';
    if (!/^[A-Z0-9.^=-]{1,15}$/.test(symbol) || !/^[0-9a-z]{1,4}$/.test(range) || !/^[0-9a-z]{1,4}$/.test(interval)) {
      return new Response('{"error":"Bad parameters"}', { status: 400, headers });
    }
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    return new Response(res.body, { status: res.status, headers });
  },
};
