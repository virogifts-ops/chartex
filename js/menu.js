// menu.js — side menu listing both watchlists, with drag to reorder.

const Menu = (() => {
  let panel, opts;

  const items = (ul) => [...ul.children].map((li) => li.dataset.symbol);

  function row(market, symbol) {
    const li = document.createElement('li');
    li.dataset.symbol = symbol;

    const name = document.createElement('button');
    name.className = 'menu-name';
    name.textContent = opts.label(symbol);
    name.onclick = () => {
      panel.close();
      opts.onPick(market, symbol);
    };

    const handle = document.createElement('button');
    handle.className = 'menu-handle';
    handle.textContent = '≡';
    handle.setAttribute('aria-label', `Move ${opts.label(symbol)}. Drag, or use the arrow keys.`);
    handle.addEventListener('pointerdown', (e) => startDrag(e, market, li));
    handle.addEventListener('keydown', (e) => {
      const other = e.key === 'ArrowUp' ? li.previousElementSibling : e.key === 'ArrowDown' ? li.nextElementSibling : null;
      if (!other) return;
      e.preventDefault();
      if (e.key === 'ArrowUp') li.after(other); else li.before(other);
      opts.onReorder(market, items(li.parentElement));
      handle.focus();
    });

    li.append(name, handle);
    return li;
  }

  // The other rows are moved around the dragged one, so the element
  // being touched never leaves the page.
  function startDrag(e, market, li) {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    const ul = li.parentElement;
    li.classList.add('dragging');

    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const middle = (el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      };
      while (li.previousElementSibling && ev.clientY < middle(li.previousElementSibling)) li.after(li.previousElementSibling);
      while (li.nextElementSibling && ev.clientY > middle(li.nextElementSibling)) li.before(li.nextElementSibling);
      // Scroll a long list when the finger nears the top or bottom.
      const box = panel.getBoundingClientRect();
      if (ev.clientY < box.top + 60) panel.scrollTop -= 12;
      else if (ev.clientY > box.bottom - 60) panel.scrollTop += 12;
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      li.classList.remove('dragging');
      opts.onReorder(market, items(ul));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function open(lists, selected) {
    for (const market of ['crypto', 'stocks']) {
      const ul = document.getElementById(`menu-${market}`);
      ul.replaceChildren(...lists[market].map((symbol) => row(market, symbol)));
      [...ul.children].forEach((li) => li.classList.toggle('active', li.dataset.symbol === selected[market]));
    }
    panel.showModal();
  }

  function init(options) {
    opts = options;
    panel = document.getElementById('menu');
    document.getElementById('menu-close').onclick = () => panel.close();
    // A tap on the dimmed area outside the panel closes it.
    panel.addEventListener('click', (e) => {
      if (e.target === panel && e.clientX > panel.getBoundingClientRect().right) panel.close();
    });
  }

  return { init, open };
})();
