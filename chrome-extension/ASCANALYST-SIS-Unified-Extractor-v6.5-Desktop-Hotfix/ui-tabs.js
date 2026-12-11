/* UI-only navigation: preserve all existing nodes/IDs/handlers. */
(() => {
  const main = document.querySelector('main');
  const nav = document.querySelector('.quick-nav');
  if (!main || !nav) return;
  const extract = document.createElement('section');
  extract.id = 'extractSection';
  extract.className = 'view-panel';
  for (const selector of ['.heading', '.steps', '#run', '#status', '#result', 'main > details']) {
    const element = main.querySelector(selector);
    if (element) extract.appendChild(element);
  }
  nav.insertAdjacentElement('afterend', extract);
  const views = ['extractSection', 'dailySection', 'monthlySection', 'excelSection', 'dailySync'];
  for (const id of views) {
    const node = document.getElementById(id);
    if (node) { node.classList.add('view-panel'); node.setAttribute('role', 'tabpanel'); }
  }
  const tabs = Array.from(nav.querySelectorAll('[data-target]'));
  function select(id, updateHash = true) {
    if (!views.includes(id)) id = 'dailySection';
    for (const viewId of views) {
      const panel = document.getElementById(viewId);
      if (panel) panel.hidden = viewId !== id;
    }
    for (const tab of tabs) {
      const active = tab.dataset.target === id;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      tab.classList.toggle('is-active', active);
    }
    if (updateHash) history.replaceState(null, '', '#' + id);
    main.scrollTop = 0;
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }
  tabs.forEach(tab => tab.addEventListener('click', event => {
    event.preventDefault(); select(tab.dataset.target);
  }));
  nav.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    select(next.dataset.target);
    next.focus();
  });
  window.addEventListener('hashchange', () => select(location.hash.slice(1), false));
  select(location.hash.slice(1), false);
})();
