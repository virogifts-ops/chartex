// amount.js — lets a holding be entered as units or as a money value.

const Amount = (() => {
  // Fills the "enter as" list with wording for coins or shares, and clears
  // the number on a change so it can't be read the wrong way.
  function setup(select, input, market) {
    const units = market === 'crypto' ? 'Number of coins' : 'Number of shares';
    select.replaceChildren(new Option(units, 'units'), new Option('Value in £', 'GBP'), new Option('Value in $', 'USD'));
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
    let price = quote.price;
    let currency = quote.currency || 'USD'; // crypto is priced in USDT
    if (currency === 'GBp') { // pence to pounds
      price /= 100;
      currency = 'GBP';
    }
    let rate = 1;
    if (mode !== currency) {
      try {
        const { meta } = await API.yahooChart(`${mode}${currency}=X`, '1d', '5m');
        rate = meta.price;
      } catch {
        rate = 0;
      }
      if (!(rate > 0)) throw new Error('Exchange rate unavailable, so enter the number instead');
    }
    return Number(((value * rate) / price).toFixed(8));
  }

  return { setup, toUnits };
})();
