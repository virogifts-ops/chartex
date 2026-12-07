// panel-layout.js — the indicator panes under the chart: resize, reorder and remove them,
// and resize the main chart with its own splitter.

(() => {
  const TITLES = {
    'panel-rsi': 'RSI 14',
    'panel-macd': 'MACD 12 26 9',
    'panel-orderflow': 'Order Flow',
    'harmonic-info': 'Harmonics',
    'elliott-info': 'Elliott Waves',
  };
  // Which Indicators button each pane belongs to.
  const INDICATOR = { 'harmonic-info': 'harmonics', 'elliott-info': 'elliott' };
  const STEP = 16; // pixels moved by an arrow key

  const button = (className, label, text) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.textContent = text;
    return b;
  };

  // Drag the grip, or use the arrow keys, to change an element's height.
  function bindResize(grip, element, getHeight, min, max) {
    const set = (height) => {
      element.style.setProperty('--pane-height', `${Math.max(min, Math.min(max, height))}px`);
      window.dispatchEvent(new Event('resize'));
    };
    grip.addEventListener('pointerdown', (event) => {
      if (event.button) return;
      event.preventDefault();
      grip.setPointerCapture?.(event.pointerId);
      const startY = event.clientY;
      const startHeight = getHeight();
      grip.classList.add('resizing');
      const move = (e) => set(startHeight + e.clientY - startY);
      const stop = () => {
        grip.classList.remove('resizing');
        ['pointermove', 'pointerup', 'pointercancel'].forEach((type) => window.removeEventListener(type, type === 'pointermove' ? move : stop));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    });
    grip.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      set(getHeight() + (event.key === 'ArrowDown' ? STEP : -STEP));
    });
  }

  function init() {
    const stack = document.getElementById('indicator-stack');
    const chartArea = document.getElementById('chart-area');
    if (!stack || !chartArea || stack.dataset.panesReady) return;
    stack.dataset.panesReady = '1';

    // The main chart has its own splitter, so adding indicators can't squeeze it away.
    const chartGrip = document.createElement('div');
    chartGrip.className = 'main-chart-resize';
    chartGrip.tabIndex = 0;
    chartGrip.setAttribute('role', 'separator');
    chartGrip.setAttribute('aria-orientation', 'horizontal');
    chartGrip.setAttribute('aria-label', 'Resize main chart');
    chartArea.after(chartGrip);
    bindResize(chartGrip, chartArea, () => chartArea.getBoundingClientRect().height || 340, 180, 900);
    chartGrip.addEventListener('pointerup', () => { chartArea.style.flex = '0 0 auto'; });

    for (const pane of stack.querySelectorAll('.panel, .harmonic-info')) {
      const oldHeading = pane.querySelector('h2');
      const title = document.createElement('h2');
      title.textContent = TITLES[pane.id] || oldHeading?.textContent || 'Indicator';

      const up = button('pane-move', 'Move indicator up', '↑');
      const down = button('pane-move', 'Move indicator down', '↓');
      const close = button('pane-close', 'Remove indicator', '×');
      const actions = document.createElement('div');
      actions.className = 'pane-actions';
      actions.append(up, down, close);
      const header = document.createElement('div');
      header.className = 'pane-head';
      header.append(title, actions);
      if (oldHeading) oldHeading.replaceWith(header);
      else pane.prepend(header);

      const chart = pane.querySelector('[id$="-chart"]');
      if (chart) chart.classList.add('pane-chart');
      else pane.classList.add('pane-text-panel');

      const grip = document.createElement('div');
      grip.className = 'pane-resize';
      grip.tabIndex = 0;
      grip.setAttribute('role', 'separator');
      grip.setAttribute('aria-orientation', 'horizontal');
      grip.setAttribute('aria-label', `Resize ${title.textContent}`);
      pane.append(grip);
      bindResize(grip, pane, () => (chart || pane).getBoundingClientRect().height || 110, 64, 300);

      // Removing a pane switches its indicator off.
      const indicator = INDICATOR[pane.id] || pane.id.replace('panel-', '');
      close.addEventListener('click', () => document.querySelector(`[data-ind="${indicator}"]`)?.click());
      up.addEventListener('click', () => {
        const before = pane.previousElementSibling;
        if (before) stack.insertBefore(pane, before);
      });
      down.addEventListener('click', () => {
        const after = pane.nextElementSibling;
        if (after) stack.insertBefore(after, pane);
      });

      // Dragging the header reorders on desktop; the arrow buttons work on touch.
      header.draggable = true;
      header.addEventListener('dragstart', (event) => {
        if (event.dataTransfer) {
          event.dataTransfer.setData('text/plain', pane.id);
          event.dataTransfer.effectAllowed = 'move';
        }
        pane.classList.add('pane-dragging');
      });
      header.addEventListener('dragend', () => pane.classList.remove('pane-dragging'));
      pane.addEventListener('dragover', (event) => {
        event.preventDefault();
        const moving = stack.querySelector('.pane-dragging');
        if (!moving || moving === pane) return;
        const box = pane.getBoundingClientRect();
        stack.insertBefore(moving, event.clientY < box.top + box.height / 2 ? pane : pane.nextSibling);
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
