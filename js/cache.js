// cache.js — keeps recent chart data on the device (IndexedDB) so a chart can show
// straight away while fresh prices load. Everything here is optional: if the browser
// refuses storage, the app simply loads from the network as before.

const Cache = (() => {
  const STORE = 'data';
  const MAX_ENTRIES = 60;
  let opening;

  const open = () => (opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('chartex-cache', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));

  async function get(key) {
    try {
      const db = await open();
      return await new Promise((resolve) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result?.value ?? null);
        request.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  // Forgets the least recently saved entries once there are too many.
  function prune(store) {
    const seen = [];
    store.openCursor().onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        seen.push([cursor.key, cursor.value.at]);
        cursor.continue();
      } else if (seen.length > MAX_ENTRIES) {
        seen.sort((a, b) => a[1] - b[1]).slice(0, seen.length - MAX_ENTRIES).forEach(([key]) => store.delete(key));
      }
    };
  }

  async function set(key, value) {
    try {
      const db = await open();
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      store.put({ value, at: Date.now() }, key);
      prune(store);
    } catch { /* storage full or unavailable */ }
  }

  return { get, set };
})();
