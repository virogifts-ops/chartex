// extras.js — holdings, price alerts and the Fear & Greed index.

const Extras = (() => {
  const KEY = 'chartex-extras';
  let data = {};
  try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage unavailable */ }
  data.alerts ||= {};
  if (!data.portfolios?.length) {
    // Holdings saved before there were several portfolios move into the first one.
    data.portfolios = [{ id: 'p1', name: 'My portfolio', holdings: data.holdings || {}, costs: data.costs || {} }];
    delete data.holdings;
    delete data.costs;
  }
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
  };

  const current = () => data.portfolios.find((p) => p.id === data.active) || data.portfolios[0];
  const portfolios = () => data.portfolios.map(({ id, name }) => ({ id, name }));
  const active = () => ({ id: current().id, name: current().name });

  function selectPortfolio(id) {
    data.active = id;
    persist();
  }

  function addPortfolio() {
    const id = `p${Date.now()}`;
    data.portfolios.push({ id, name: `Portfolio ${data.portfolios.length + 1}`, holdings: {}, costs: {} });
    selectPortfolio(id);
  }

  function renamePortfolio(name) {
    if (!name.trim()) return;
    current().name = name.trim().slice(0, 30);
    persist();
  }

  // The last portfolio can't be deleted.
  function deletePortfolio() {
    if (data.portfolios.length < 2) return false;
    const { id } = current();
    data.portfolios = data.portfolios.filter((p) => p.id !== id);
    selectPortfolio(data.portfolios[0].id);
    return true;
  }

  // Holdings and buy prices below belong to the selected portfolio.
  const holding = (key) => current().holdings[key] || 0;
  const alertFor = (key) => data.alerts[key] || null;

  function setHolding(key, amount) {
    if (amount > 0) current().holdings[key] = amount;
    else {
      delete current().holdings[key];
      delete current().costs[key];
    }
    persist();
  }

  // Average buy price, in the currency the symbol is quoted in.
  function setCost(key, price) {
    if (price > 0) current().costs[key] = price;
    else delete current().costs[key];
    persist();
  }
  const holdings = () => Object.entries(current().holdings).map(([key, amount]) => ({ key, amount, cost: current().costs[key] || 0 }));

  // The direction is fixed when the alert is set, from where the price is then.
  function setAlert(key, target, price, text = '') {
    if (!(target > 0)) delete data.alerts[key];
    else if (data.alerts[key]?.target !== target) data.alerts[key] = { target, above: target >= price, text };
    persist();
  }
  const alerts = () => Object.entries(data.alerts).map(([key, a]) => ({ key, ...a }));

  // Returns the alert once, when the price reaches it.
  function check(key, price) {
    const a = data.alerts[key];
    if (!a || !Number.isFinite(price)) return null;
    if (a.above ? price < a.target : price > a.target) return null;
    delete data.alerts[key];
    persist();
    return a;
  }

  // A dot on the installed app's icon, where the device supports it.
  const setBadge = () => navigator.setAppBadge?.().catch(() => {});
  const clearBadge = () => navigator.clearAppBadge?.().catch(() => {});

  async function notify(message) {
    setBadge();
    navigator.vibrate?.(200);
    // Some mobile browsers expose Notification but throw when it is used.
    try {
      if (window.Notification?.permission !== 'granted') return;
      // The visible app already displays its in-app banner. A system notification
      // here would duplicate the foreground alert.
      if (document.visibilityState === 'visible') return;
      const options = { body: message, icon: 'img/icon-192.png' };
      const worker = await navigator.serviceWorker?.getRegistration();
      if (worker) await worker.showNotification('CharteX price alert', options);
      else new Notification('CharteX price alert', options);
    } catch { /* the on-screen banner still shows */ }
  }

  async function askPermission() {
    try {
      if (window.Notification?.permission === 'default') await Notification.requestPermission();
    } catch { /* not supported */ }
    return window.Notification?.permission || 'denied';
  }

  async function fearAndGreed() {
    const res = await fetch('https://api.alternative.me/fng/', { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('Unavailable');
    const item = (await res.json()).data[0];
    return { value: Number(item.value), label: item.value_classification };
  }

  return { portfolios, active, selectPortfolio, addPortfolio, renamePortfolio, deletePortfolio, holding, holdings, setCost, alertFor, alerts, setHolding, setAlert, check, notify, askPermission, clearBadge, fearAndGreed };
})();
