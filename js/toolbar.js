// toolbar.js — the pop-out menus that group drawing tools and indicators.
// A button with data-fly="id" opens the menu with that id.

const Toolbar = (() => {
  const GAP = 6;
  let open = null; // { trigger, menu }

  function close() {
    if (!open) return;
    open.menu.hidden = true;
    open.trigger.setAttribute('aria-expanded', 'false');
    open = null;
  }

  // Beside the button when the tools run down the side, otherwise above or below it.
  function place(trigger, menu) {
    const at = trigger.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = menu;
    const side = getComputedStyle(trigger.parentElement).flexDirection === 'column';
    let x = side ? at.right + GAP : at.left + at.width / 2 - w / 2;
    let y = side ? at.top : at.top - h - GAP;
    if (!side && y < GAP) y = at.bottom + GAP;
    menu.style.left = `${Math.max(GAP, Math.min(window.innerWidth - w - GAP, x))}px`;
    menu.style.top = `${Math.max(GAP, Math.min(window.innerHeight - h - GAP, y))}px`;
  }

  function toggle(trigger) {
    const same = open?.trigger === trigger;
    close();
    if (same) return;
    const menu = document.getElementById(trigger.dataset.fly);
    menu.hidden = false;
    place(trigger, menu);
    trigger.setAttribute('aria-expanded', 'true');
    open = { trigger, menu };
  }

  // Highlights the tool in use, and shows its icon on its group's button.
  function showTool(tool) {
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    document.querySelectorAll('#tools [data-fly]').forEach((trigger) => {
      const chosen = tool && document.getElementById(trigger.dataset.fly).querySelector(`[data-tool="${tool}"]`);
      trigger.classList.toggle('active', Boolean(chosen));
      if (chosen) trigger.querySelector('svg').innerHTML = chosen.querySelector('svg').innerHTML;
    });
  }

  function init() {
    document.querySelectorAll('[data-fly]').forEach((trigger) => {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.addEventListener('click', () => toggle(trigger));
    });
    // Choosing a drawing tool closes its menu; switches and lists stay open.
    document.addEventListener('click', (e) => {
      if (open && e.target.closest('.fly [data-tool], .fly [data-close]')) close();
    });
    document.addEventListener('pointerdown', (e) => {
      if (open && !open.menu.contains(e.target) && !open.trigger.contains(e.target)) close();
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    window.addEventListener('resize', close);
    // The menu stays with its button while the page scrolls.
    window.addEventListener('scroll', () => { if (open) place(open.trigger, open.menu); }, { passive: true, capture: true });
  }

  return { init, close, showTool };
})();
