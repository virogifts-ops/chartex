// markets.js — the Metals and Forex sections: their starting lists, friendly names,
// symbol tidying and type-ahead. Prices come from Yahoo like stocks do.

const Markets = (() => {
  const METALS = [
    { symbol: 'GC=F', name: 'Gold', words: 'XAU GOLD BULLION' },
    { symbol: 'SI=F', name: 'Silver', words: 'XAG SILVER' },
    { symbol: 'PL=F', name: 'Platinum', words: 'XPT PLATINUM' },
    { symbol: 'PA=F', name: 'Palladium', words: 'XPD PALLADIUM' },
    { symbol: 'HG=F', name: 'Copper', words: 'HG COPPER' },
    { symbol: 'ALI=F', name: 'Aluminium', words: 'ALUMINUM ALUMINIUM' },
    { symbol: 'MGC=F', name: 'Micro Gold', words: 'MICRO GOLD' },
    { symbol: 'SIL=F', name: 'Micro Silver', words: 'MICRO SILVER' },
  ];
  const CURRENCIES = {
    USD: 'US Dollar', EUR: 'Euro', GBP: 'British Pound', JPY: 'Japanese Yen', CHF: 'Swiss Franc',
    AUD: 'Australian Dollar', CAD: 'Canadian Dollar', NZD: 'New Zealand Dollar', CNY: 'Chinese Yuan',
    HKD: 'Hong Kong Dollar', SGD: 'Singapore Dollar', SEK: 'Swedish Krona', NOK: 'Norwegian Krone',
    DKK: 'Danish Krone', PLN: 'Polish Zloty', CZK: 'Czech Koruna', HUF: 'Hungarian Forint',
    TRY: 'Turkish Lira', ZAR: 'South African Rand', MXN: 'Mexican Peso', BRL: 'Brazilian Real',
    INR: 'Indian Rupee', KRW: 'South Korean Won', AED: 'UAE Dirham', ILS: 'Israeli Shekel', THB: 'Thai Baht',
  };
  const MAJORS = ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'EURGBP', 'EURJPY', 'GBPJPY'];

  const DEFAULTS = {
    metals: ['GC=F', 'SI=F', 'PL=F', 'HG=F'],
    forex: ['GBPUSD=X', 'EURUSD=X', 'USDJPY=X', 'EURGBP=X'],
  };
  const MARKETS = ['crypto', 'stocks', 'metals', 'forex'];
  const NOUN = { crypto: 'coins', stocks: 'shares', metals: 'units', forex: 'units of the first currency' };
  const KIND = { crypto: 'Crypto', stocks: 'Stock', metals: 'Metal', forex: 'Forex' };
  const PLACEHOLDER = {
    crypto: 'Add coin, e.g. DOGE',
    stocks: 'Add stock, ETF or index',
    metals: 'Add metal, e.g. gold',
    forex: 'Add pair, e.g. EUR/USD',
  };

  const pair = (symbol) => /^([A-Z]{3})([A-Z]{3})=X$/.exec(symbol);
  const metal = (symbol) => METALS.find((m) => m.symbol === symbol);

  // A readable name for a symbol, or null when it has none of its own.
  function label(symbol) {
    const m = metal(symbol);
    if (m) return m.name;
    const p = pair(symbol);
    return p ? `${p[1]}/${p[2]}` : null;
  }

  // Turns what was typed into a Yahoo symbol, or null if it can't be one.
  function normalise(market, raw) {
    const text = raw.trim().toUpperCase().replace(/\s+/g, ' ');
    if (market === 'forex') {
      const letters = text.replace(/[^A-Z]/g, '');
      if (/^[A-Z]{6}$/.test(letters) && !text.includes('=')) return `${letters}=X`;
      if (/^[A-Z]{3}$/.test(letters)) return letters === 'USD' ? null : `USD${letters}=X`;
      return /^[A-Z]{6}=X$/.test(text) ? text : null;
    }
    if (market === 'metals') {
      const byWord = METALS.find((m) => m.words.split(' ').includes(text) || m.name.toUpperCase() === text);
      if (byWord) return byWord.symbol;
      const spot = /^(XAU|XAG|XPT|XPD)(USD)?$/.exec(text);
      if (spot) return METALS.find((m) => m.words.startsWith(spot[1]))?.symbol || null;
    }
    return /^[A-Z0-9.^=-]{1,15}$/.test(text) ? text : null;
  }

  function search(market, text) {
    const q = text.trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '');
    if (!q) return [];
    if (market === 'metals') {
      return METALS
        .filter((m) => m.symbol.startsWith(q) || m.name.toUpperCase().includes(q) || m.words.includes(q))
        .map((m) => ({ value: m.symbol, title: m.name, detail: `${m.symbol} · futures` }));
    }
    const out = [];
    const add = (base, quote) => {
      if (base === quote) return;
      const code = `${base}${quote}`;
      if (!out.some((x) => x.value === `${code}=X`)) {
        out.push({ value: `${code}=X`, title: `${base}/${quote}`, detail: `${CURRENCIES[base]} to ${CURRENCIES[quote]}` });
      }
    };
    const plain = q.replace(/ /g, '');
    if (plain.length >= 6) add(plain.slice(0, 3), plain.slice(3, 6));
    MAJORS.forEach((m) => { if (m.startsWith(plain)) add(m.slice(0, 3), m.slice(3)); });
    const named = Object.keys(CURRENCIES).filter((c) => c.startsWith(plain) || CURRENCIES[c].toUpperCase().includes(q));
    for (const c of named) {
      if (c === 'USD') continue;
      add(c, 'USD');
      add('USD', c);
      add(c, 'GBP');
    }
    return out.filter((x) => CURRENCIES[x.title.slice(0, 3)] && CURRENCIES[x.title.slice(4)]).slice(0, 8);
  }

  return { DEFAULTS, MARKETS, NOUN, KIND, PLACEHOLDER, label, normalise, search, isYahoo: (m) => m !== 'crypto' };
})();
