// portfolio.js — local profile and portfolios. Everything stays on this device.

const Portfolio = (() => {
  let opts;
  let quotes = {};   // "market:symbol" -> { price, prev, currency, value, today, gain } or { error: true }
  let request = 0;
  let editing = null; // { key, units, shown, mode } while changing a saved holding
  let suggest;
  const $ = (id) => document.getElementById(id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function fetchQuote(market, symbol) {
    if (market === 'crypto') {
      const t = await API.binanceTicker(symbol);
      return { price: t.price, prev: t.open, currency: 'USD' };
    }
    const { meta } = await API.yahooChart(symbol, '1d', '5m');
    return { price: meta.price, prev: meta.prevClose, currency: meta.currency };
  }

  // ---------- Holdings view ----------
  function render() {
    const holdings = Extras.holdings();
    const total = { value: 0, today: 0, gain: 0, hasGain: false, count: 0 };
    let missing = 0;

    const rows = holdings.map(({ key, amount, cost }) => {
      const [market, symbol] = key.split(':');
      const q = quotes[key];
      const li = el('li');
      const main = el('button', 'pf-main');
      main.type = 'button';
      const name = el('span', 'pf-name-col');
      name.append(el('b', '', opts.label(symbol)), el('small', '', Markets.KIND[market] || 'Stock'));
      const side = el('span', 'pf-side');
      main.append(name, side);
      main.onclick = () => edit(key);

      if (q && Number.isFinite(q.value)) {
        total.value += q.value;
        total.today += q.today;
        total.count++;
        side.append(el('b', '', Money.format(q.value)));
        if (cost > 0) {
          total.gain += q.gain;
          total.hasGain = true;
          side.append(el('small', q.gain >= 0 ? 'up' : 'down', `${Money.signed(q.gain)} (${((q.price / cost - 1) * 100).toFixed(2)}%)`));
        } else {
          side.append(el('small', q.today >= 0 ? 'up' : 'down', `${Money.signed(q.today)} today`));
        }
      } else {
        missing++;
        side.append(el('small', '', q?.error ? 'No price' : 'Loading…'));
      }
      li.append(main);
      return li;
    });
    $('pf-list').replaceChildren(...rows);

    const blocks = [];
    if (total.count) {
      const block = el('div', 'pf-total');
      block.append(el('span', '', `Total value (${Money.current()})`), el('strong', '', Money.format(total.value)));
      block.append(el('small', total.today >= 0 ? 'up' : 'down', `${Money.signed(total.today)} today`));
      if (total.hasGain) block.append(el('small', total.gain >= 0 ? 'up' : 'down', `${Money.signed(total.gain)} since you bought`));
      blocks.push(block);
    }
    if (!holdings.length) blocks.push(el('p', 'pf-empty', 'No holdings in this portfolio yet.'));
    else if (missing && total.count) blocks.push(el('p', 'pf-empty', `Total leaves out ${missing} without a price.`));
    $('pf-totals').replaceChildren(...blocks);
    $('pf-export').hidden = !total.count;
  }

  async function load() {
    const id = ++request;
    quotes = {};
    render();
    await Promise.all(Extras.holdings().map(async ({ key, amount, cost }) => {
      const [market, symbol] = key.split(':');
      let q;
      try {
        q = await fetchQuote(market, symbol);
        const unit = await Money.convert(q.price, q.currency);
        q.value = amount * unit;
        q.today = q.prev > 0 ? q.value - amount * await Money.convert(q.prev, q.currency) : 0;
        q.gain = cost > 0 ? q.value - amount * await Money.convert(cost, q.currency) : 0;
      } catch {
        q = { error: true };
      }
      if (id !== request) return;
      quotes[key] = q;
      render();
    }));
  }

  // ---------- Add and edit ----------
  function costLabel(market, symbol) {
    const q = quotes[`${market}:${symbol}`];
    const unit = market === 'crypto' ? 'USD' : market === 'forex' ? 'the second currency' : q?.currency === 'GBp' ? 'pence' : q?.currency || (symbol.endsWith('.L') ? 'pence' : 'the share’s currency');
    $('pf-cost-label').textContent = `Average buy price in ${unit} (optional)`;
  }

  function blankForm(market = 'crypto') {
    editing = null;
    suggest?.close();
    $('pf-form').reset();
    $('pf-market').value = market;
    Amount.setup($('pf-mode'), $('pf-amount'), market);
    $('pf-form-title').textContent = 'Add a holding';
    $('pf-remove').hidden = true;
    $('pf-market').disabled = false;
    $('pf-symbol').disabled = false;
    $('pf-cost-label').textContent = 'Average buy price (optional)';
    $('pf-message').textContent = '';
  }

  async function edit(key) {
    const [market, symbol] = key.split(':');
    const { amount, cost } = Extras.holdings().find((h) => h.key === key);
    showView('add');
    blankForm(market);
    $('pf-form-title').textContent = `Edit ${opts.label(symbol)}`;
    $('pf-symbol').value = opts.label(symbol);
    $('pf-market').disabled = true;
    $('pf-symbol').disabled = true;
    $('pf-remove').hidden = false;
    $('pf-cost').value = cost || '';
    costLabel(market, symbol);
    const mine = (editing = { key, units: amount });
    mine.shown = await Amount.show($('pf-mode'), $('pf-amount'), amount, quotes[key]);
    mine.mode = $('pf-mode').value;
  }

  async function save(e) {
    e.preventDefault();
    const market = $('pf-market').value;
    let symbol = Markets.normalise(market, $('pf-symbol').value);
    const entered = Number($('pf-amount').value);
    const mode = $('pf-mode').value;
    const cost = Number($('pf-cost').value);
    const say = (text) => { $('pf-message').textContent = text; };
    if (!symbol) return say(market === 'forex' ? 'Enter a pair such as EUR/USD.' : 'Enter a valid symbol.');
    if (!(entered > 0)) return say('Enter how much you hold.');
    if (market === 'crypto' && !(symbol.length > 4 && symbol.endsWith('USDT'))) symbol += 'USDT';

    say('Saving…');
    const key = `${market}:${symbol}`;
    // An untouched value keeps the exact number held, whatever the price has done since.
    const untouched = editing?.key === key && editing.mode === mode && editing.shown === $('pf-amount').value;
    let amount = editing?.units;
    if (!untouched) {
      try {
        const quote = await fetchQuote(market, symbol);
        amount = await Amount.toUnits(entered, mode, quote);
      } catch (err) {
        return say(`Couldn't save ${opts.label(symbol)}: ${err.message}`);
      }
    }
    Extras.setHolding(key, amount);
    Extras.setCost(key, cost);
    $('portfolio').close();
    opts.toast(`Saved ${opts.label(symbol)} to ${Extras.active().name}`);
  }

  function remove() {
    const [, symbol] = editing.key.split(':');
    if (!confirm(`Remove ${opts.label(symbol)} from this portfolio?`)) return;
    Extras.setHolding(editing.key, 0);
    showView('holdings');
    load();
  }

  // ---------- Views ----------
  function showView(name) {
    for (const section of $('portfolio').querySelectorAll('[data-view]')) section.hidden = section.dataset.view !== name;
    $('pf-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $('pf-tabs').hidden = name === 'export';
    $('portfolio').scrollTop = 0;
  }

  function showPortfolios() {
    const { id, name } = Extras.active();
    const all = Extras.portfolios();
    $('pf-select').replaceChildren(...all.map((p) => new Option(p.name, p.id, false, p.id === id)));
    $('pf-name').value = name;
    $('pf-delete').hidden = all.length < 2;
  }

  // After switching, creating or deleting a portfolio, or changing currency.
  function refresh() {
    showPortfolios();
    blankForm();
    load();
  }

  function open() {
    $('pf-currency').value = Money.current();
    showView('holdings');
    $('portfolio').showModal();
    refresh();
  }

  function init(options) {
    opts = options;
    $('profile-btn').onclick = open;
    $('pf-close').onclick = () => $('portfolio').close();
    $('portfolio').addEventListener('close', () => {
      request++;
      opts.onClose();
    });
    $('pf-tabs').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.tab === 'add') blankForm();
        showView(b.dataset.tab);
      };
    });
    $('pf-select').onchange = (e) => {
      Extras.selectPortfolio(e.target.value);
      refresh();
    };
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
      if (Extras.deletePortfolio()) {
        refresh();
        showView('holdings');
      }
    };
    $('pf-currency').replaceChildren(...Money.CODES.map((c) => new Option(c, c)));
    $('pf-currency').onchange = (e) => {
      Money.set(e.target.value);
      refresh();
      opts.onCurrency();
    };
    suggest = Suggest.attach($('pf-symbol'), () => $('pf-market').value, (symbol) => {
      costLabel($('pf-market').value, symbol);
      $('pf-amount').focus();
    });
    $('pf-market').onchange = () => {
      suggest.close();
      $('pf-symbol').value = '';
      $('pf-amount').value = '';
      Amount.setup($('pf-mode'), $('pf-amount'), $('pf-market').value);
    };
    $('pf-form').onsubmit = save;
    $('pf-remove').onclick = remove;
    $('pf-export').onclick = () => {
      showView('export');
      Report.open(opts.label);
    };
    $('ex-back').onclick = () => showView('holdings');
  }

  return { init, fetchQuote };
})();
