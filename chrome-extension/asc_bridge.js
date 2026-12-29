/* global chrome */
(() => {
  const STAGED_STORAGE_KEY = 'asc_sis_staged_payload';
  if (typeof window !== 'undefined' && window.__ASC_LEGACY_BRIDGE_LOADED__) return;
  if (typeof window !== 'undefined') window.__ASC_LEGACY_BRIDGE_LOADED__ = true;

  // Listen for messages from this extension's popup/worker and forward into the open ASC Analyst tab
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender?.id !== chrome.runtime.id) return false;

    if (message?.type === 'SIS_PUSH_TO_ASC' && message.payload) {
      try {
        window.sessionStorage.setItem(STAGED_STORAGE_KEY, JSON.stringify(message.payload));
        window.postMessage(
          {
            type: 'ASC_SIS_EXTENSION_PAYLOAD',
            payload: message.payload
          },
          window.location.origin
        );
        sendResponse({ ok: true, origin: window.location.origin });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Bridge delivery error' });
      }
      return true;
    }

    if (message?.type === 'ASC_BRIDGE_PING') {
      sendResponse({ ok: true, ready: true, origin: window.location.origin });
      return true;
    }

    return false;
  });

  // Respond to ping events emitted by the ASC web app
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (event.data?.type === 'ASC_SIS_EXTENSION_PING') {
      // Do not hijack v6.5/Assistant SHA targeted pings carrying a requestId.
      if (event.data.requestId) return;
      window.postMessage(
        { type: 'ASC_SIS_EXTENSION_PONG', bridgeKind: 'v1_legacy', version: '1.0.0' },
        window.location.origin
      );
    }
    if (event.data?.type === 'ASC_SIS_REQUEST_EXTRACTION') {
      window.postMessage(
        {
          type: 'ASC_SIS_EXTRACTION_ACK',
          version: '1.0.0',
          requiresPopupAction: true,
          message: 'Click the ASCANALYST extension icon on your open SIS Complete tab to scan and push the active page.'
        },
        window.location.origin
      );
    }
  });
})();
