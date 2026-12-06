// push.js — background price alerts. The app tells the Worker which alerts are set,
// and the Worker sends a Web Push when one is reached, even with the app closed.

const Push = (() => {
  const SERVER = 'https://chartex.virogifts.workers.dev/';
  const PUBLIC_KEY = 'BNIY2w39TbJdBBr35fetRFMwhyPJ07_K72WWKC3jc7NgNQCgTWliPcL4eJ2fGHcrYsXW0ANanubcSKqo3Aw_Jwo';

  const live = location.hostname.endsWith('github.io'); // locally there is no Worker to talk to
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const key = () => Uint8Array.from(atob(PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  // Returns 'on', 'off' (no permission yet), 'unsupported' or 'error'.
  async function sync(alerts, create = false) {
    if (!live) return 'off';
    if (!supported) return 'unsupported';
    try {
      if (Notification.permission !== 'granted') return 'off';
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription && !create && !alerts.length) return 'off';
      subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() });
      const res = await fetch(`${SERVER}push/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: { endpoint: subscription.endpoint },
          alerts: alerts.map(({ key: k, target, above, text }) => ({ key: k, target, above, text })),
        }),
      });
      return res.ok ? 'on' : 'error';
    } catch {
      return 'error';
    }
  }

  return { sync, supported, live };
})();
