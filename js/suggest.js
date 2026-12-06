// suggest.js — type-ahead suggestions under a symbol box.

const Suggest = (() => {
  // Names for popular coins, so typing "bitcoin" works. Others match by symbol.
  const NAMES = {
    BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', BNB: 'BNB', XRP: 'XRP', ADA: 'Cardano', DOGE: 'Dogecoin',
    AVAX: 'Avalanche', DOT: 'Polkadot', LINK: 'Chainlink', LTC: 'Litecoin', TRX: 'TRON', SHIB: 'Shiba Inu',
    BCH: 'Bitcoin Cash', UNI: 'Uniswap', XLM: 'Stellar', ATOM: 'Cosmos', ETC: 'Ethereum Classic',
    HBAR: 'Hedera', NEAR: 'NEAR Protocol', APT: 'Aptos', ARB: 'Arbitrum', OP: 'Optimism', PEPE: 'Pepe',
    SUI: 'Sui', TON: 'Toncoin', AAVE: 'Aave', ALGO: 'Algorand', FIL: 'Filecoin', ICP: 'Internet Computer',
  };
  const POPULAR = Object.keys(NAMES);
  let coins = null; // loaded once, on first use

  function allCoins() {
    coins ||= API.binanceCoins().catch((err) => {
      coins = null; // try again next time
      throw err;
    });
    return coins;
  }

  async function searchCrypto(text) {
    const q = text.toUpperCase().replace(/\/?USDT$/, '') || text.toUpperCase();
    const rank = (coin) => {
      const name = (NAMES[coin] || '').toUpperCase();
      if (coin === q) return 0;
      if (coin.startsWith(q)) return 1;
      if (name.startsWith(q)) return 2;
      if (coin.includes(q) || name.includes(q)) return 3;
      return null;
    };
    const popularity = (coin) => (POPULAR.indexOf(coin) + 1) || 999;
    return (await allCoins())
      .map((coin) => ({ coin, r: rank(coin) }))
      .filter((x) => x.r !== null)
      .sort((a, b) => a.r - b.r || popularity(a.coin) - popularity(b.coin) || a.coin.localeCompare(b.coin))
      .slice(0, 8)
      .map(({ coin }) => ({ value: coin, title: coin, detail: NAMES[coin] || `${coin} / USDT` }));
  }

  async function searchStocks(text) {
    return (await API.yahooSearch(text)).map((s) => ({
      value: s.symbol, title: s.symbol, detail: [s.name, s.exchange].filter(Boolean).join(' · '),
    }));
  }

  function attach(input, getMarket, onPick) {
    const wrap = document.createElement('div');
    wrap.className = 'suggest-wrap';
    input.replaceWith(wrap);
    const list = document.createElement('ul');
    list.className = 'suggest-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    wrap.append(input, list);

    let timer, blurTimer, request = 0, active = -1;

    const close = () => {
      clearTimeout(timer);
      request++;
      list.hidden = true;
      active = -1;
    };

    function pick(value) {
      close();
      input.value = value;
      onPick(value);
    }

    function show(items, message) {
      active = -1;
      list.replaceChildren(...items.map((item) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.dataset.value = item.value;
        const title = document.createElement('b');
        title.textContent = item.title;
        const detail = document.createElement('span');
        detail.textContent = item.detail;
        li.append(title, detail);
        li.onclick = () => pick(item.value);
        return li;
      }));
      if (!items.length) {
        const li = document.createElement('li');
        li.className = 'suggest-empty';
        li.textContent = message;
        list.append(li);
      }
      list.hidden = false;
    }

    function update() {
      close();
      const text = input.value.trim();
      if (!text) return;
      const id = request;
      timer = setTimeout(async () => {
        try {
          const market = getMarket();
          const items = market === 'crypto' ? await searchCrypto(text)
            : market === 'stocks' ? await searchStocks(text)
            : Markets.search(market, text);
          if (id === request) show(items, 'No matches');
        } catch {
          if (id === request) show([], 'Suggestions unavailable. You can still type the symbol.');
        }
      }, 250);
    }

    input.addEventListener('input', update);
    input.addEventListener('focus', () => {
      clearTimeout(blurTimer); // coming straight back mustn't close the new list
      update();
    });
    input.addEventListener('blur', () => { blurTimer = setTimeout(close, 200); });
    // Keeps the box focused while a suggestion is tapped.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    input.addEventListener('keydown', (e) => {
      const options = [...list.querySelectorAll('[role="option"]')];
      if (list.hidden || !options.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        options.forEach((o, i) => o.classList.toggle('active', i === active));
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        pick(options[active].dataset.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    input.form?.addEventListener('submit', close);
    return { close };
  }

  return { attach };
})();
