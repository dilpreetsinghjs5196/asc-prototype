/* global chrome */
// Bidirectional content-script bridge for ASCANALYST SIS Unified Connector v6.5.
// Runs only on pinned ASC Analyst origins; never injected into unrelated websites.
// Wrapped in an IIFE so re-injection after extension reload never re-declares top-level constants.
(() => {
const STAGED_STORAGE_KEY = 'asc_sis_staged_payload';
const BRIDGE_VERSION = '6.5.1';
const BRIDGE_TOKEN = `${BRIDGE_VERSION}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

try {
  if (document?.documentElement?.dataset) {
    document.documentElement.dataset.ascSisBridgeVersion = BRIDGE_VERSION;
    document.documentElement.dataset.ascSisBridgeToken = BRIDGE_TOKEN;
  }
} catch {
  // ignore DOM dataset errors
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender?.id !== chrome.runtime.id) return false;

  if (message?.type === 'SIS_PUSH_TO_ASC' && message.payload) {
    try {
      window.sessionStorage.setItem(STAGED_STORAGE_KEY, JSON.stringify(message.payload));
      window.postMessage(
        {
          type: 'ASC_SIS_EXTENSION_PAYLOAD',
          version: BRIDGE_VERSION,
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
    sendResponse({ ok: true, ready: true, version: BRIDGE_VERSION, origin: window.location.origin });
    return true;
  }

  return false;
});

function safeSendRuntimeMessage(message, onReply, attempt = 0) {
  const isSuperseded = () => {
    try {
      const activeToken = document?.documentElement?.dataset?.ascSisBridgeToken;
      return Boolean(activeToken && activeToken !== BRIDGE_TOKEN);
    } catch {
      return false;
    }
  };
  const clearVersionIfOwner = () => {
    try {
      if (document?.documentElement?.dataset?.ascSisBridgeToken === BRIDGE_TOKEN) {
        delete document.documentElement.dataset.ascSisBridgeVersion;
      }
    } catch {
      // ignore
    }
  };

  if (!chrome?.runtime?.id) {
    if (isSuperseded()) {
      window.removeEventListener('message', onWindowMessage);
      return;
    }
    clearVersionIfOwner();
    onReply(null, 'Extension was reloaded — refresh this ASC tab (Ctrl+R) to reconnect.');
    return;
  }
  try {
    chrome.runtime.sendMessage(message, (reply) => {
      const lastErr = chrome?.runtime?.lastError;
      if (lastErr) {
        const msg = String(lastErr.message || 'Extension worker unavailable');
        if (attempt === 0 && /receiving end does not exist|message port closed/i.test(msg)) {
          setTimeout(() => safeSendRuntimeMessage(message, onReply, 1), 250);
          return;
        }
        onReply(null, msg);
        return;
      }
      onReply(reply, null);
    });
  } catch (err) {
    const errMsg = String(err?.message || err || '');
    if (/context invalidated/i.test(errMsg)) {
      if (isSuperseded()) {
        window.removeEventListener('message', onWindowMessage);
        return;
      }
      clearVersionIfOwner();
      onReply(null, 'Extension was reloaded — refresh this ASC tab (Ctrl+R) to reconnect.');
      return;
    }
    onReply(null, errMsg || 'Extension worker unavailable');
  }
}

function onWindowMessage(event) {
  try {
    const activeToken = document?.documentElement?.dataset?.ascSisBridgeToken;
    if (activeToken && activeToken !== BRIDGE_TOKEN) {
      window.removeEventListener('message', onWindowMessage);
      return;
    }
  } catch {
    // ignore
  }
  if (event.source !== window || event.origin !== window.location.origin) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'ASC_SIS_EXTENSION_PING') {
    const requestId = msg.requestId || null;
    const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
    safeSendRuntimeMessage({ shaBridgeAction: 'PING', requestId, payload }, (reply, error) => {
      window.postMessage(
        {
          type: 'ASC_SIS_EXTENSION_PONG',
          requestId,
          bridgeKind: 'v6_5_unified',
          version: BRIDGE_VERSION,
          capabilities: ['PING', 'OPEN_SIS_DATE', 'EXTRACT_DATE_GRID', 'CAPTURE_TRACKER', 'EXTRACT_BLOCK_SCHEDULE', 'START_LEDGER_BATCH', 'GET_LEDGER_BATCH_STATUS', 'STOP_LEDGER_BATCH', 'INSPECT_SIS_VISUAL', 'CLICK_SIS_ELEMENT'],
          ok: error ? false : Boolean(reply?.ok),
          data: error ? null : (reply?.data || null),
          error: error || (reply?.error || null)
        },
        window.location.origin
      );
    });
    return;
  }

  if (msg.type === 'ASC_SIS_TOOL_REQUEST') {
    const requestId = msg.requestId || null;
    const action = msg.action || '';
    const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};

    safeSendRuntimeMessage({ shaBridgeAction: action, requestId, payload }, (reply, error) => {
      if (error) {
        window.postMessage(
          {
            type: 'ASC_SIS_TOOL_RESPONSE',
            requestId,
            bridgeKind: 'v6_5_unified',
            action,
            ok: false,
            error
          },
          window.location.origin
        );
        return;
      }
      window.postMessage(
        {
          type: 'ASC_SIS_TOOL_RESPONSE',
          requestId,
          bridgeKind: 'v6_5_unified',
          action,
          ok: Boolean(reply?.ok),
          authRequired: Boolean(reply?.authRequired),
          data: reply?.data ?? null,
          error: reply?.error || null
        },
        window.location.origin
      );
    });
  }
}

window.addEventListener('message', onWindowMessage);
})();
