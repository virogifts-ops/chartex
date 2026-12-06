// panel-layout.js — resizable, reorderable indicator panes.
(() => {
  const init = () => {
    const stack = document.getElementById('indicator-stack');
    if (!stack) return;
    const panels = [...stack.querySelectorAll('.panel, .harmonic-info')];
    const labels = { 'panel-rsi': 'RSI 14', 'panel-macd': 'MACD 12 26 9', 'panel-orderflow': 'Order Flow', 'harmonic-info': 'Harmonics', 'elliott-info': 'Elliott Waves' };

    panels.forEach((panel) => {
      const heading = panel.querySelector('h2');
      const head = document.createElement('div');
      head.className = 'pane-head';
      const title = document.createElement('h2');
      title.textContent = labels[panel.id] || heading?.textContent || 'Indicator';
      const actions = document.createElement('div');
      actions.className = 'pane-actions';
      const up = document.createElement('button');
      up.type = 'button'; up.className = 'pane-move'; up.textContent = '↑'; up.setAttribute('aria-label', 'Move indicator up');
      const down = document.createElement('button');
      down.type = 'button'; down.className = 'pane-move'; down.textContent = '↓'; down.setAttribute('aria-label', 'Move indicator down');
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'pane-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Remove indicator');
      actions.append(up, down, close);
      head.append(title, actions);
      heading?.replaceWith(head);
      const chart = panel.querySelector('[id$="-chart"]');
      if (chart) chart.classList.add('pane-chart');
      if (!chart) panel.classList.add('pane-text-panel');
      const grip = document.createElement('div');
      grip.className = 'pane-resize';
      grip.setAttribute('role', 'separator');
      grip.setAttribute('aria-orientation', 'horizontal');
      grip.setAttribute('aria-label', 'Resize indicator panel');
      grip.tabIndex = 0;
      panel.append(grip);

      close.addEventListener('click', () => {
        const key = panel.id === 'harmonic-info' ? 'harmonics' : panel.id === 'elliott-info' ? 'elliott' : panel.id.replace('panel-', '');
        const toggle = document.querySelector('[data-ind="' + key + '"]');
        if (toggle) toggle.click();
      });
      up.addEventListener('click', () => {
        const previous = panel.previousElementSibling;
        if (previous) stack.insertBefore(panel, previous);
      });
      down.addEventListener('click', () => {
        const next = panel.nextElementSibling;
        if (next) stack.insertBefore(next, panel);
      });

      let startY = 0, startHeight = 0;
      const resizeStart = (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        startY = event.clientY;
        startHeight = chart?.getBoundingClientRect().height || 100;
        grip.classList.add('resizing');
        const move = (e) => {
          const height = Math.max(64, Math.min(280, startHeight + e.clientY - startY));
          panel.style.setProperty('--pane-height', height + 'px');
          window.dispatchEvent(new Event('resize'));
        };
        const stop = () => {
          grip.classList.remove('resizing');
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', stop);
          window.removeEventListener('pointercancel', stop);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
      };
      grip.addEventListener('pointerdown', resizeStart);
      grip.addEventListener('keydown', (event) => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const current = chart?.getBoundingClientRect().height || 100;
        const next = Math.max(64, Math.min(280, current + (event.key === 'ArrowDown' ? 16 : -16)));
        panel.style.setProperty('--pane-height', next + 'px');
        window.dispatchEvent(new Event('resize'));
      });
    });

    // Native drag-and-drop reordering, with touch-friendly arrow controls above.
    panels.forEach((panel) => {
      const handle = panel.querySelector('.pane-head');
      if (handle) handle.draggable = true;
      (handle || panel).addEventListener('dragstart', (event) => {
        event.dataTransfer?.setData('text/plain', panel.id);
        event.dataTransfer.effectAllowed = 'move';
        panel.classList.add('pane-dragging');
      });
      (handle || panel).addEventListener('dragend', () => panel.classList.remove('pane-dragging'));
      panel.addEventListener('dragover', (event) => {
        event.preventDefault();
        const dragged = stack.querySelector('.pane-dragging');
        if (!dragged || dragged === panel) return;
        const rect = panel.getBoundingClientRect();
        stack.insertBefore(dragged, event.clientY < rect.top + rect.height / 2 ? panel : panel.nextSibling);
      });
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
