// push.js — background price alerts. The app tells the Worker which alerts are set,
// and the Worker sends a Web Push when one is reached, even with the app closed.

const Push = (() => {
  const SERVER = 'https://chartex.virogifts.workers.dev/';
  const PUBLIC_KEY = 'BNIY2w39TbJdBBr35fetRFMwhyPJ07_K72WWKC3jc7NgNQCgTWliPcL4eJ2fGHcrYsXW0ANanubcSKqo3Aw_Jwo';

  const live = location.hostname.endsWith('github.io'); // locally there is no Worker to talk to
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const key = () => Uint8Array.from(atob(PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  let lastError = '';

  // Returns 'on', 'off' (no permission yet), 'unsupported' or 'error' (see lastError).
  async function sync(alerts, create = false) {
    lastError = '';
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
      if (res.ok) return 'on';
      const body = await res.json().catch(() => ({}));
      lastError = `the alert server said ${res.status}${body.error ? ': ' + body.error : ''}`;
      return 'error';
    } catch (error) {
      lastError = `${error.name || 'Error'}: ${error.message}`;
      return 'error';
    }
  }

  // Sends a test notification to this device. Returns a sentence saying how it went.
  async function test(alerts = []) {
    if (!live) return 'Test notifications only work on the live site.';
    if (!supported) return 'This browser cannot receive background alerts. Add CharteX to your Home Screen.';
    if (Notification.permission !== 'granted') return 'Notifications are not allowed for CharteX. Turn them on in Settings.';
    try {
      // Register this device and its alerts first, and say so if that fails.
      const state = await sync(alerts, true);
      if (state === 'error') return `Could not register this device: ${lastError}`;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return 'This device has no push subscription. Add CharteX to your Home Screen and open it from there.';
      const res = await fetch(`${SERVER}push/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      const out = await res.json();
      if (!res.ok) return `The alert server refused it (${res.status}${out.error ? `: ${out.error}` : ''}).`;
      if (out.status >= 200 && out.status < 300) return `Test sent. ${alerts.length} alert${alerts.length === 1 ? '' : 's'} registered. A notification should arrive within seconds.`;
      return `The push service refused it (${out.status}${out.detail ? `: ${out.detail}` : ''}).`;
    } catch (error) {
      return `Could not send the test: ${error.message}`;
    }
  }

  return { sync, test, supported, live };
})();
