// extras.js — holdings, price alerts and the Fear & Greed index.

const Extras = (() => {
  const KEY = 'chartex-extras';
  let data = { holdings: {}, alerts: {} };
  try { data = { ...data, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* storage unavailable */ }
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
  };

  const holding = (key) => data.holdings[key] || 0;
  const alertFor = (key) => data.alerts[key] || null;

  function setHolding(key, amount) {
    if (amount > 0) data.holdings[key] = amount;
    else delete data.holdings[key];
    persist();
  }

  // The direction is fixed when the alert is set, from where the price is then.
  function setAlert(key, target, price) {
    if (!(target > 0)) delete data.alerts[key];
    else if (data.alerts[key]?.target !== target) data.alerts[key] = { target, above: target >= price };
    persist();
  }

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
      const options = { body: message, icon: 'img/icon-192.png' };
      // Installed and mobile apps must notify through the service worker.
      const worker = await navigator.serviceWorker?.getRegistration();
      if (worker) await worker.showNotification('CharteX price alert', options);
      else new Notification('CharteX price alert', options);
    } catch { /* the on-screen banner still shows */ }
  }

  function askPermission() {
    try {
      if (window.Notification?.permission === 'default') Notification.requestPermission();
    } catch { /* not supported */ }
  }

  async function fearAndGreed() {
    const res = await fetch('https://api.alternative.me/fng/', { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('Unavailable');
    const item = (await res.json()).data[0];
    return { value: Number(item.value), label: item.value_classification };
  }

  return { holding, alertFor, setHolding, setAlert, check, notify, askPermission, clearBadge, fearAndGreed };
})();
