/* CharteX Home Screen install suggestion. */
(() => {
  const promptBox = document.getElementById('install-prompt');
  const button = document.getElementById('install-app-btn');
  const dismiss = document.getElementById('install-prompt-close');
  const dialog = document.getElementById('install-help');
  const content = document.getElementById('install-help-content');
  const close = document.getElementById('install-help-close');
  if (!promptBox || !button || !dialog || !content) return;
  let deferredPrompt = null;
  let dismissed = false;
  try { dismissed = localStorage.getItem('chartex-install-prompt-dismissed') === '1'; } catch (_) {}
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = () => /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(navigator.userAgent);
  const refresh = () => { promptBox.hidden = standalone() || dismissed; };
  const help = (markup) => { content.innerHTML = markup; if (dialog.showModal) dialog.showModal(); };
  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredPrompt = event; refresh(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; promptBox.hidden = true; });
  dismiss?.addEventListener('click', () => {
    dismissed = true; promptBox.hidden = true;
    try { localStorage.setItem('chartex-install-prompt-dismissed', '1'); } catch (_) {}
  });
  button.addEventListener('click', async () => {
    if (standalone()) { promptBox.hidden = true; return; }
    if (deferredPrompt) {
      const prompt = deferredPrompt; deferredPrompt = null;
      try { await prompt.prompt(); await prompt.userChoice; }
      catch (error) { console.warn('CharteX install prompt unavailable:', error); }
      refresh(); return;
    }
    if (appleMobile()) {
      if (!safari()) help('<p>To add CharteX to your iPhone or iPad, first open this website in <strong>Safari</strong>.</p><p>Then tap the Share button <span class="install-share-symbol" aria-label="Share">↑</span> and choose <strong>Add to Home Screen</strong>.</p>');
      else help('<p>Add CharteX to your iPhone or iPad:</p><ol><li>Tap Safari’s <strong>Share</strong> button <span class="install-share-symbol" aria-label="Share">↑</span>.</li><li>Scroll down and tap <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong> to confirm.</li></ol><p>CharteX will appear on your Home Screen and open like an app.</p>');
    } else {
      help('<p>Your browser has not made its install prompt available yet.</p><ol><li>Open the browser menu.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>, if available.</li></ol><p>Chrome on Android generally supports the direct install prompt when the site meets its install requirements.</p>');
    }
  });
  close?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  refresh();
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', refresh);
})();
