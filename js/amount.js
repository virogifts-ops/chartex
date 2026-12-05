// amount.js — lets a holding be entered as a money value or as units.

const Amount = (() => {
  // Fills the "enter as" list, with the user's currency first. The number is
  // cleared on a change so it can't be read the wrong way.
  function setup(select, input, market) {
    const cur = Money.current();
    const options = [
      new Option(`Value in ${cur}`, cur),
      new Option(market === 'crypto' ? 'Number of coins' : 'Number of shares', 'units'),
    ];
    if (cur !== 'USD') options.push(new Option('Value in USD', 'USD'));
    select.replaceChildren(...options);
    select.onchange = () => {
      input.value = '';
      input.focus();
    };
  }

  // Turns what was typed into a number of coins or shares, at the price now.
  // quote = { price, currency } in the symbol's own currency.
  async function toUnits(value, mode, quote) {
    if (mode === 'units') return value;
    if (!(quote?.price > 0)) throw new Error('No live price yet, so enter the number instead');
    const [price, currency] = Money.major(quote.price, quote.currency);
    let rate;
    try {
      rate = await Money.rate(mode, currency);
    } catch {
      throw new Error('Exchange rate unavailable, so enter the number instead');
    }
    return Number(((value * rate) / price).toFixed(8));
  }

  // Shows a saved holding as its value now, falling back to units without a price.
  // Returns the text put in the box, so an untouched box can be recognised.
  async function show(select, input, units, quote) {
    let text = String(units);
    let mode = 'units';
    try {
      if (quote?.price > 0) {
        text = (units * await Money.convert(quote.price, quote.currency)).toFixed(2);
        mode = Money.current();
      }
    } catch { /* no exchange rate: show units */ }
    select.value = mode;
    input.value = text;
    return text;
  }

  return { setup, toUnits, show };
})();
