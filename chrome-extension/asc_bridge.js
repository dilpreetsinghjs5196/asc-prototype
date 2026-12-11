/* global chrome */
const STAGED_STORAGE_KEY = 'asc_sis_staged_payload';

// Listen for messages from extension popup and forward into the open ASC Analyst tab
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
  if (event.origin !== window.location.origin) return;
  if (event.data?.type === 'ASC_SIS_EXTENSION_PING') {
    window.postMessage(
      { type: 'ASC_SIS_EXTENSION_PONG', version: '1.0.0' },
      window.location.origin
    );
  }
});
