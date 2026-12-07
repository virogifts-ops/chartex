// Optional Cloudflare Worker: stock proxy for static hosting such as GitHub Pages.
// Deploy it, then set STOCK_PROXY in js/api.js to the Worker's URL.
// Set ALLOWED_ORIGIN to your site's origin, e.g. https://yourname.github.io
const ALLOWED_ORIGIN = 'https://virogifts-ops.github.io';

// Background price alerts. The app sends its alerts here (POST /push/sync); a cron
// trigger checks prices every two minutes and sends a Web Push when one is hit.
// Needs: the ALERTS KV namespace, VAPID_PUBLIC (a variable) and the secret VAPID_PRIVATE_JWK.
const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com|[\w.-]+\.push\.apple\.com)$/;
const MAX_ALERTS = 50;
const MAX_SYMBOLS = 30; // per run, to stay inside the subscription request limit

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (value) => new TextEncoder().encode(value);

async function recordId(endpoint) {
  return `s:${b64url(await crypto.subtle.digest('SHA-256', text(endpoint))).slice(0, 32)}`;
}

function cleanAlerts(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const a of list.slice(0, MAX_ALERTS)) {
    const [market, symbol] = String(a?.key || '').split(':');
    const okSymbol = market === 'crypto' ? /^[A-Z0-9]{3,20}USDT$/.test(symbol) : ['stocks', 'metals', 'forex'].includes(market) && /^[A-Z0-9.^=-]{1,15}$/.test(symbol || '');
    if (!okSymbol || !(a.target > 0) || typeof a.above !== 'boolean') continue;
    out.push({ market, symbol, target: Number(a.target), above: a.above, text: String(a.text || `${symbol} reached ${a.target}`).slice(0, 120) });
  }
  return out;
}

// Authorisation for the push service, signed with our private key.
async function vapidHeader(endpoint, env) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(text(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64url(text(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: ALLOWED_ORIGIN + '/chartex/' })));
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64url(signature)}, k=${env.VAPID_PUBLIC}`;
}

async function sendPush(endpoint, env) {
  return fetch(endpoint, { method: 'POST', headers: { Authorization: await vapidHeader(endpoint, env), TTL: '3600', Urgency: 'high', 'Content-Length': '0' } });
}

async function prices(markets, report) {
  const out = {};
  const coins = [...new Set(markets.filter((x) => x.market === 'crypto').map((x) => x.symbol))];
  if (coins.length) {
    try {
      const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbols=${encodeURIComponent(JSON.stringify(coins))}`);
      report.binance = res.status;
      if (res.ok) for (const x of await res.json()) out[`crypto:${x.symbol}`] = Number(x.price);
    } catch (error) {
      report.binance = String(error.message || error).slice(0, 80);
    }
  }
  // Yahoo has the other markets, and the coins Binance did not answer for.
  const yahoo = markets.filter((x) => x.market !== 'crypto' || !(`crypto:${x.symbol}` in out))
    .map((x) => (x.market === 'crypto' ? { market: 'crypto', symbol: x.symbol, yahoo: `${x.symbol.slice(0, -4)}-USD` } : { ...x, yahoo: x.symbol }));
  const others = [...new Map(yahoo.map((x) => [`${x.market}:${x.symbol}`, x])).values()].slice(0, MAX_SYMBOLS);
  await Promise.all(others.map(async (x) => {
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(x.yahoo)}?range=1d&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      const price = (await res.json()).chart?.result?.[0]?.meta?.regularMarketPrice;
      if (Number.isFinite(price)) out[`${x.market}:${x.symbol}`] = price;
    } catch { /* tried again next run */ }
  }));
  return out;
}

// Checks every saved alert once. The report says what happened, for GET /push/status.
async function checkAlerts(env) {
  const report = { at: new Date().toISOString(), devices: 0, alerts: 0, prices: {}, missing: [], sent: [] };
  const records = [];
  let cursor;
  do {
    const page = await env.ALERTS.list({ prefix: 's:', cursor });
    for (const k of page.keys) records.push([k.name, await env.ALERTS.get(k.name, 'json')]);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  report.devices = records.length;
  const wanted = records.flatMap(([, r]) => r?.alerts || []);
  report.alerts = wanted.length;
  if (wanted.length) {
    const now = await prices(wanted, report);
    for (const a of wanted) {
      const price = now[`${a.market}:${a.symbol}`];
      if (Number.isFinite(price)) report.prices[`${a.market}:${a.symbol}`] = price;
      else report.missing.push(`${a.market}:${a.symbol}`);
    }
    for (const [name, record] of records) {
      if (!record) continue;
      const hit = record.alerts.filter((a) => {
        const price = now[`${a.market}:${a.symbol}`];
        return Number.isFinite(price) && (a.above ? price >= a.target : price <= a.target);
      });
      if (!hit.length) continue;
      record.alerts = record.alerts.filter((a) => !hit.includes(a));
      record.pending = [...(record.pending || []), ...hit.map((a) => a.text)].slice(-10);
      await env.ALERTS.put(name, JSON.stringify(record));
      try {
        const res = await sendPush(record.subscription.endpoint, env);
        report.sent.push({ status: res.status, detail: res.ok ? '' : (await res.text()).slice(0, 120) });
        // The device no longer exists: forget it.
        if (res.status === 404 || res.status === 410) await env.ALERTS.delete(name);
      } catch (error) {
        report.sent.push({ status: 0, detail: String(error.message || error).slice(0, 120) });
      }
    }
  }
  // Saved at most every ten minutes, unless something was sent, to stay inside the free write limit.
  const previous = await env.ALERTS.get('meta:last', 'json');
  if (report.sent.length || !previous || Date.now() - Date.parse(previous.at) > 600000) await env.ALERTS.put('meta:last', JSON.stringify(report));
  return report;
}

async function pushRoute(request, env, headers) {
  const path = new URL(request.url).pathname;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  let input;
  try { input = await request.json(); } catch { return reply({ error: 'Bad request' }, 400); }
  if (path === '/push/sync') {
    const endpoint = input?.subscription?.endpoint;
    let host;
    try { host = new URL(endpoint).hostname; } catch { return reply({ error: 'Bad subscription' }, 400); }
    if (!PUSH_HOSTS.test(host) || !new URL(endpoint).protocol.startsWith('https')) return reply({ error: 'Bad subscription' }, 400);
    const alerts = cleanAlerts(input.alerts);
    if (!alerts) return reply({ error: 'Bad alerts' }, 400);
    const name = await recordId(endpoint);
    const old = await env.ALERTS.get(name, 'json');
    if (!alerts.length && !old?.pending?.length) await env.ALERTS.delete(name);
    else await env.ALERTS.put(name, JSON.stringify({ subscription: { endpoint }, alerts, pending: old?.pending || [] }));
    return reply({ ok: true, alerts: alerts.length });
  }
  if (path === '/push/test') {
    // Sends a test notification to this device and reports what the push service said.
    const endpoint = input?.endpoint;
    let host;
    try { host = new URL(endpoint).hostname; } catch { return reply({ error: 'Bad subscription' }, 400); }
    if (!PUSH_HOSTS.test(host) || !endpoint.startsWith('https://')) return reply({ error: 'Bad subscription' }, 400);
    const name = await recordId(endpoint);
    const old = await env.ALERTS.get(name, 'json');
    const record = old || { subscription: { endpoint }, alerts: [], pending: [] };
    record.pending = [...(record.pending || []), 'Test: background alerts are working.'].slice(-10);
    await env.ALERTS.put(name, JSON.stringify(record));
    try {
      const res = await sendPush(endpoint, env);
      return reply({ status: res.status, detail: (await res.text()).slice(0, 200) });
    } catch (error) {
      return reply({ status: 0, detail: String(error.message || error).slice(0, 200) });
    }
  }
  if (path === '/push/pending') {
    // The service worker asks what to show after a push arrives.
    if (typeof input?.endpoint !== 'string') return reply({ error: 'Bad request' }, 400);
    const name = await recordId(input.endpoint);
    const record = await env.ALERTS.get(name, 'json');
    if (!record) return reply({ messages: [] });
    const messages = record.pending || [];
    record.pending = [];
    if (record.alerts.length) await env.ALERTS.put(name, JSON.stringify(record));
    else await env.ALERTS.delete(name);
    return reply({ messages });
  }
  return reply({ error: 'Not found' }, 404);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkAlerts(env));
  },

  async fetch(request, env) {
    const headers = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    // GET /push/status says whether the alert setup is complete. It never reveals the key.
    if (request.method === 'GET' && new URL(request.url).pathname === '/push/status') {
      let signing = false;
      try {
        const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
        await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
        signing = true;
      } catch { /* missing or not valid */ }
      let devices = null;
      try { if (env.ALERTS) devices = (await env.ALERTS.list({ prefix: 's:' })).keys.length; } catch { /* no access */ }
      // ?run=1 checks the alerts right now (at most every 20 seconds) and returns what it found.
      let last = null;
      try {
        const q = new URL(request.url).searchParams;
        if (env.ALERTS && q.get('run') === '1') {
          const previous = await env.ALERTS.get('meta:manual');
          if (previous && Date.now() - Number(previous) < 20000) last = { error: 'Try again in a few seconds' };
          else { await env.ALERTS.put('meta:manual', String(Date.now())); last = await checkAlerts(env); }
        } else if (env.ALERTS) last = await env.ALERTS.get('meta:last', 'json');
      } catch (error) { last = { error: String(error.message || error).slice(0, 120) }; }
      return new Response(JSON.stringify({ storage: !!env.ALERTS, publicKey: !!env.VAPID_PUBLIC, privateKey: signing, devices, lastRun: last }), { headers });
    }
    if (request.method === 'POST' && new URL(request.url).pathname.startsWith('/push/')) {
      if (!env.ALERTS || !env.VAPID_PUBLIC) return new Response('{"error":"Alerts are not set up"}', { status: 503, headers });
      const size = Number(request.headers.get('Content-Length') || 0);
      if (size > 20000) return new Response('{"error":"Too large"}', { status: 413, headers });
      return pushRoute(request, env, headers);
    }
    const q = new URL(request.url).searchParams;

    // ?news=symbol returns recent Yahoo Finance news relevant to the selected asset.
    const news = q.get('news');
    if (news !== null) {
      if (!news.trim() || news.length > 60 || !/^[A-Za-z0-9 ._^=:-]+$/.test(news)) {
        return new Response('{"error":"Bad parameters"}', { status: 400, headers });
      }
      const found = await fetch(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(news)}&quotesCount=0&newsCount=10`,
        { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' } },
      );
      if (!found.ok) return new Response('{"news":[]}', { status: found.status, headers });
      const payload = await found.json();
      const articles = Array.isArray(payload.news) ? payload.news.slice(0, 10) : [];
      return new Response(JSON.stringify({ news: articles }), {
        status: 200,
        headers: { ...headers, 'Cache-Control': 'public, max-age=300' },
      });
    }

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
