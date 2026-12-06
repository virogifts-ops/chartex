// Indicator pane manager: resize, reorder and remove secondary chart panels.
(() => {
  const init = () => {
    const stack = document.getElementById('indicator-stack');
    const chartArea = document.getElementById('chart-area');
    const chartWrap = chartArea?.querySelector('.chart-wrapper');
    if (!stack || !chartArea || !chartWrap || stack.dataset.panesReady) return;
    stack.dataset.panesReady = '1';

    const titles = {
      'panel-rsi':'RSI 14', 'panel-macd':'MACD 12 26 9',
      'panel-orderflow':'Order Flow', 'harmonic-info':'Harmonics',
      'elliott-info':'Elliott Waves'
    };
    const panes = [...stack.querySelectorAll('.panel, .harmonic-info')];

    // Main chart gets its own splitter so adding indicators cannot progressively
    // squeeze the chart horizontally or force it to collapse vertically.
    const chartGrip = document.createElement('div');
    chartGrip.className = 'main-chart-resize';
    chartGrip.setAttribute('role','separator');
    chartGrip.setAttribute('aria-orientation','horizontal');
    chartGrip.setAttribute('aria-label','Resize main chart');
    chartGrip.tabIndex = 0;
    chartArea.after(chartGrip);

    const resizeElement = (element, startY, startHeight, delta, min, max) => {
      const next = Math.max(min, Math.min(max, startHeight + delta));
      element.style.setProperty('--pane-height', next + 'px');
      window.dispatchEvent(new Event('resize'));
      return next;
    };
    const bindVerticalResize = (grip, element, getHeight, min, max) => {
      grip.addEventListener('pointerdown', (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        grip.setPointerCapture?.(event.pointerId);
        const startY = event.clientY, startHeight = getHeight();
        grip.classList.add('resizing');
        const move = (e) => resizeElement(element, startY, startHeight, e.clientY-startY, min, max);
        const stop = () => {
          grip.classList.remove('resizing');
          window.removeEventListener('pointermove',move);
          window.removeEventListener('pointerup',stop);
          window.removeEventListener('pointercancel',stop);
        };
        window.addEventListener('pointermove',move);
        window.addEventListener('pointerup',stop);
        window.addEventListener('pointercancel',stop);
      });
      grip.addEventListener('keydown',(event) => {
        if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        resizeElement(element,0,getHeight(),event.key==='ArrowDown'?16:-16,min,max);
      });
    };
    bindVerticalResize(chartGrip,chartArea,()=>chartArea.getBoundingClientRect().height||340,180,900);
    chartGrip.addEventListener('pointerup',()=>{ chartArea.style.flex='0 0 auto'; },{passive:true});

    panes.forEach((panel) => {
      const oldHeading = panel.querySelector('h2');
      const header = document.createElement('div');
      header.className = 'pane-head';
      const title = document.createElement('h2');
      title.textContent = titles[panel.id] || oldHeading?.textContent || 'Indicator';
      const actions = document.createElement('div');
      actions.className = 'pane-actions';
      const makeButton = (cls, label, text) => {
        const b=document.createElement('button'); b.type='button'; b.className=cls;
        b.setAttribute('aria-label',label); b.title=label; b.textContent=text; return b;
      };
      const up=makeButton('pane-move','Move indicator up','↑');
      const down=makeButton('pane-move','Move indicator down','↓');
      const close=makeButton('pane-close','Remove indicator','×');
      actions.append(up,down,close); header.append(title,actions);
      if(oldHeading) oldHeading.replaceWith(header); else panel.prepend(header);
      const chart=panel.querySelector('[id$="-chart"]');
      if(chart) chart.classList.add('pane-chart');
      else panel.classList.add('pane-text-panel');

      const grip=document.createElement('div');
      grip.className='pane-resize'; grip.setAttribute('role','separator');
      grip.setAttribute('aria-orientation','horizontal'); grip.setAttribute('aria-label','Resize '+title.textContent);
      grip.tabIndex=0; panel.append(grip);

      const key=panel.id==='harmonic-info'?'harmonics':panel.id==='elliott-info'?'elliott':panel.id.replace('panel-','');
      close.addEventListener('click',()=>{
        const toggle=document.querySelector('[data-ind="'+key+'"]');
        if(toggle?.getAttribute('aria-pressed')==='true') toggle.click();
        else if(toggle) toggle.click();
      });
      up.addEventListener('click',()=>{const prev=panel.previousElementSibling;if(prev)stack.insertBefore(panel,prev);});
      down.addEventListener('click',()=>{const next=panel.nextElementSibling;if(next)stack.insertBefore(next,panel);});
      bindVerticalResize(grip,panel,()=>chart?.getBoundingClientRect().height||panel.getBoundingClientRect().height||110,64,300);
    });

    // Drag reordering is desktop-friendly; the visible arrow controls also work on touch.
    panes.forEach(panel=>{
      const handle=panel.querySelector('.pane-head');
      if(!handle) return;
      handle.draggable=true;
      handle.addEventListener('dragstart',event=>{
        event.dataTransfer?.setData('text/plain',panel.id);
        if(event.dataTransfer) event.dataTransfer.effectAllowed='move';
        panel.classList.add('pane-dragging');
      });
      handle.addEventListener('dragend',()=>panel.classList.remove('pane-dragging'));
      panel.addEventListener('dragover',event=>{
        event.preventDefault();
        const moving=stack.querySelector('.pane-dragging');
        if(!moving||moving===panel)return;
        const r=panel.getBoundingClientRect();
        stack.insertBefore(moving,event.clientY<r.top+r.height/2?panel:panel.nextSibling);
      });
    });
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
