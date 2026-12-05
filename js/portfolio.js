// portfolio.js — local profile and portfolio. Everything stays on this device.

const Portfolio = (() => {
  let opts;
  let quotes = {};   // "market:symbol" -> { price, prev, currency } or { error: true }
  let request = 0;
  const $ = (id) => document.getElementById(id);

  let suggest;

  async function fetchQuote(market, symbol) {
    if (market === 'crypto') {
      const t = await API.binanceTicker(symbol);
      return { price: t.price, prev: t.open, currency: 'USD' };
    }
    const { meta } = await API.yahooChart(symbol, '1d', '5m');
    return { price: meta.price, prev: meta.prevClose, currency: meta.currency };
  }

  // London prices come in pence; totals are shown in pounds.
  const inMajor = (value, currency) => (currency === 'GBp' ? [value / 100, 'GBP'] : [value, currency]);
  const signed = (n, currency) => `${n >= 0 ? '+' : '−'}${opts.money(Math.abs(n), currency)}`;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function render() {
    const holdings = Extras.holdings();
    const totals = {}; // currency -> { value, today, gain, hasGain }
    let missing = 0;

    const rows = holdings.map(({ key, amount, cost }) => {
      const [market, symbol] = key.split(':');
      const q = quotes[key];
      const li = el('li');
      const main = el('button', 'pf-main');
      main.type = 'button';
      main.append(el('b', '', opts.label(symbol)), el('small', '', `${amount} held`));
      main.onclick = () => fillForm(market, symbol, amount, cost);

      const side = el('div', 'pf-side');
      if (q && !q.error) {
        const value = amount * q.price;
        const [major, currency] = inMajor(value, q.currency);
        const total = (totals[currency] ||= { value: 0, today: 0, gain: 0, hasGain: false });
        total.value += major;
        if (q.prev > 0) total.today += inMajor(amount * (q.price - q.prev), q.currency)[0];
        side.append(el('b', '', opts.money(major, currency)));
        if (cost > 0) {
          const [gain] = inMajor(amount * (q.price - cost), q.currency);
          total.gain += gain;
          total.hasGain = true;
          side.append(el('small', gain >= 0 ? 'up' : 'down', `${signed(gain, currency)} (${((q.price / cost - 1) * 100).toFixed(2)}%)`));
        }
      } else {
        missing++;
        side.append(el('small', '', q?.error ? 'No price' : 'Loading…'));
      }

      const remove = el('button', 'pf-remove', '✕');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${opts.label(symbol)}`);
      remove.onclick = () => {
        if (!confirm(`Remove ${opts.label(symbol)} from your portfolio?`)) return;
        Extras.setHolding(key, 0);
        render();
      };
      li.append(main, side, remove);
      return li;
    });
    $('pf-list').replaceChildren(...rows);

    const blocks = Object.entries(totals).map(([currency, t]) => {
      const block = el('div', 'pf-total');
      block.append(el('span', '', `Total value (${currency})`), el('strong', '', opts.money(t.value, currency)));
      block.append(el('small', t.today >= 0 ? 'up' : 'down', `${signed(t.today, currency)} today`));
      if (t.hasGain) block.append(el('small', t.gain >= 0 ? 'up' : 'down', `${signed(t.gain, currency)} since you bought`));
      return block;
    });
    if (!holdings.length) blocks.push(el('p', 'pf-empty', 'No holdings yet. Add your first one below.'));
    else if (missing) blocks.push(el('p', 'pf-empty', `Totals leave out ${missing} without a price.`));
    $('pf-totals').replaceChildren(...blocks);
  }

  async function load() {
    const id = ++request;
    quotes = {};
    render();
    await Promise.all(Extras.holdings().map(async ({ key }) => {
      const [market, symbol] = key.split(':');
      let q;
      try { q = await fetchQuote(market, symbol); } catch { q = { error: true }; }
      if (id !== request) return;
      quotes[key] = q;
      render();
    }));
  }

  function fillForm(market, symbol, amount, cost) {
    $('pf-market').value = market;
    $('pf-symbol').value = opts.label(symbol);
    Amount.setup($('pf-mode'), $('pf-amount'), market); // saved amounts are units
    $('pf-amount').value = amount;
    $('pf-cost').value = cost || '';
    $('pf-message').textContent = `Editing ${opts.label(symbol)}.`;
    $('pf-amount').focus();
  }

  async function save(e) {
    e.preventDefault();
    const market = $('pf-market').value;
    let symbol = $('pf-symbol').value.trim().toUpperCase();
    const entered = Number($('pf-amount').value);
    const mode = $('pf-mode').value;
    const cost = Number($('pf-cost').value);
    const say = (text) => { $('pf-message').textContent = text; };
    if (!/^[A-Z0-9.^=-]{1,15}$/.test(symbol)) return say('Enter a valid symbol.');
    if (!(entered > 0)) return say('Enter how much you hold.');
    if (market === 'crypto' && !(symbol.length > 4 && symbol.endsWith('USDT'))) symbol += 'USDT';

    say('Checking…');
    const key = `${market}:${symbol}`;
    let amount;
    try {
      quotes[key] = await fetchQuote(market, symbol);
      amount = await Amount.toUnits(entered, mode, quotes[key]);
    } catch (err) {
      return say(`Couldn't add ${opts.label(symbol)}: ${err.message}`);
    }
    Extras.setHolding(key, amount);
    Extras.setCost(key, cost);
    $('pf-form').reset();
    $('pf-market').value = market;
    Amount.setup($('pf-mode'), $('pf-amount'), market);
    say(`Saved ${amount} ${opts.label(symbol)}.`);
    render();
  }

  function showPortfolios() {
    const { id, name } = Extras.active();
    const all = Extras.portfolios();
    $('pf-select').replaceChildren(...all.map((p) => new Option(p.name, p.id, false, p.id === id)));
    $('pf-name').value = name;
    $('pf-delete').hidden = all.length < 2;
  }

  // After switching, creating or deleting a portfolio.
  function refresh() {
    showPortfolios();
    $('pf-form').reset();
    Amount.setup($('pf-mode'), $('pf-amount'), 'crypto');
    $('pf-message').textContent = '';
    load();
  }

  function open() {
    showPortfolios();
    $('pf-message').textContent = '';
    $('pf-form').reset();
    Amount.setup($('pf-mode'), $('pf-amount'), 'crypto');
    $('portfolio').showModal();
    $('portfolio').scrollTop = 0;
    load();
  }

  function init(options) {
    opts = options;
    $('profile-btn').onclick = open;
    $('pf-close').onclick = () => $('portfolio').close();
    $('portfolio').addEventListener('close', () => {
      request++;
      opts.onClose();
    });
    $('pf-select').onchange = (e) => { Extras.selectPortfolio(e.target.value); refresh(); };
    $('pf-new').onclick = () => {
      Extras.addPortfolio();
      refresh();
      $('pf-name').focus();
      $('pf-name').select();
    };
    $('pf-name').oninput = (e) => {
      Extras.renamePortfolio(e.target.value);
      const option = $('pf-select').selectedOptions[0];
      if (option) option.textContent = Extras.active().name;
    };
    $('pf-name').onblur = showPortfolios; // restores the name if the box was left empty
    $('pf-delete').onclick = () => {
      if (!confirm(`Delete "${Extras.active().name}" and its holdings?`)) return;
      if (Extras.deletePortfolio()) refresh();
    };
    suggest = Suggest.attach($('pf-symbol'), () => $('pf-market').value, () => $('pf-amount').focus());
    $('pf-market').onchange = () => {
      suggest.close();
      $('pf-symbol').value = '';
      $('pf-amount').value = '';
      Amount.setup($('pf-mode'), $('pf-amount'), $('pf-market').value);
    };
    $('pf-form').onsubmit = save;
  }

  return { init };
})();
