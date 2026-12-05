// money.js — the currency the user picked, and conversion into it.

const Money = (() => {
  const KEY = 'chartex-currency';
  const CODES = ['GBP', 'USD', 'EUR', 'CHF', 'CAD', 'AUD', 'NZD', 'JPY', 'CNY', 'HKD', 'SGD', 'INR', 'AED', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'BRL'];
  // Some exchanges quote in hundredths of the currency, e.g. pence.
  const MINOR = { GBp: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
  const FRESH = 10 * 60 * 1000;
  const cache = {}; // pair -> { rate, at, pending }
  let code = 'GBP';
  try { const saved = localStorage.getItem(KEY); if (CODES.includes(saved)) code = saved; } catch { /* storage unavailable */ }
  let onRate = () => {};

  const current = () => code;
  function set(next) {
    if (!CODES.includes(next)) return;
    code = next;
    try { localStorage.setItem(KEY, code); } catch { /* storage unavailable */ }
  }

  // A quoted price as [value, currency] in whole units. USDT is treated as US dollars.
  function major(value, quoted = 'USD') {
    if (MINOR[quoted]) return [value / 100, MINOR[quoted]];
    return [value, quoted === 'USDT' ? 'USD' : quoted];
  }

  // How much one unit of `from` is worth in `to`.
  async function rate(from, to = code) {
    if (from === to) return 1;
    const entry = (cache[from + to] ||= {});
    if (entry.rate && Date.now() - entry.at < FRESH) return entry.rate;
    entry.pending ||= API.yahooChart(`${from}${to}=X`, '1d', '5m')
      .then(({ meta }) => {
        if (!(meta.price > 0)) throw new Error('Exchange rate unavailable');
        Object.assign(entry, { rate: meta.price, at: Date.now() });
        onRate();
        return meta.price;
      })
      .finally(() => { entry.pending = null; });
    return entry.pending;
  }

  // A quoted value in the user's currency.
  async function convert(value, quoted) {
    const [amount, from] = major(value, quoted);
    return amount * await rate(from);
  }

  // The same without waiting: null until the rate has arrived (onRate then fires).
  function now(value, quoted) {
    const [amount, from] = major(value, quoted);
    if (from === code) return amount;
    const entry = cache[from + code];
    if (!entry?.rate || Date.now() - entry.at >= FRESH) {
      // After a failure, wait a minute before asking again.
      if (!entry?.failed || Date.now() - entry.failed > 60000) {
        rate(from).catch(() => { cache[from + code].failed = Date.now(); });
      }
    }
    return entry?.rate ? amount * entry.rate : null;
  }

  function format(n, currency = code) {
    if (!Number.isFinite(n)) return '—';
    try {
      return n.toLocaleString('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' });
    } catch {
      return `${n.toFixed(2)} ${currency}`;
    }
  }
  const signed = (n, currency) => `${n >= 0 ? '+' : '−'}${format(Math.abs(n), currency)}`;

  return { CODES, current, set, major, rate, convert, now, format, signed, onRate: (fn) => { onRate = fn; } };
})();
