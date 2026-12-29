/* global chrome */
// Classic MV3 popup status script for Assistant SHA Live Vision Bridge (v6.5.1).
(function () {
  const byId = (id) => document.getElementById(id);
  const statusEl = byId('shaBridgeStatus');
  const reconnectBtn = byId('shaReconnectAsc');

  function renderPing(res) {
    if (!statusEl) return;
    if (!res?.ok || !res.data) {
      statusEl.textContent = res?.error
        ? `Bridge error: ${res.error}`
        : 'Assistant SHA worker not responding — click Reload in chrome://extensions.';
      return;
    }
    const d = res.data;
    const parts = [
      `v${d.version || '6.5.1'} active`,
      d.bound ? `Facility: ${d.facility}` : 'Not bound yet',
      d.tabConnected ? 'SIS tab ready' : 'Open SIS tab',
      `${Number(d.ascTabsCount || 0)} ASC tab(s)`
    ];
    statusEl.textContent = parts.join(' · ');
  }

  function refresh() {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    chrome.runtime.sendMessage({ shaBridgeAction: 'PING', payload: { fast: true } }, (res) => {
      if (chrome.runtime.lastError) {
        renderPing({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      renderPing(res);
    });
  }

  if (reconnectBtn) {
    reconnectBtn.addEventListener('click', () => {
      reconnectBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Reconnecting open ASC Command Center tabs...';
      chrome.runtime.sendMessage({ shaBridgeAction: 'REINJECT_ASC_BRIDGE', payload: {} }, (res) => {
        reconnectBtn.disabled = false;
        if (chrome.runtime.lastError || !res?.ok) {
          if (statusEl) {
            statusEl.textContent = `Reconnect failed: ${chrome.runtime.lastError?.message || res?.error || 'unknown error'}`;
          }
          return;
        }
        const n = Number(res.data?.reconnectedTabs || 0);
        if (statusEl) {
          statusEl.textContent = `Reconnected ${n} ASC tab(s) (v${res.data?.version || '6.5.1'}).`;
        }
      });
    });
  }

  refresh();
})();
