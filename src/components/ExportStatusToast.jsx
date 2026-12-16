import React, { useEffect, useState } from 'react';

/**
 * Shows the outcome of secure report exports (src/utils/secureExport.js dispatches
 * 'asc-export-status'): denied exports, removed patient-identifying columns, or success.
 * Non-blocking (no window.alert) and auto-dismissed.
 */
export default function ExportStatusToast() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let timer = null;
    const onStatus = (event) => {
      setStatus(event.detail || null);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setStatus(null), 7000);
    };
    window.addEventListener('asc-export-status', onStatus);
    return () => {
      window.removeEventListener('asc-export-status', onStatus);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!status) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="export-status-toast"
      style={{
        position: 'fixed', right: 24, bottom: 24, zIndex: 10000, maxWidth: 420,
        padding: '12px 16px', borderRadius: 8, fontSize: '0.85rem', fontWeight: 600,
        background: status.ok ? 'var(--bg-card, #ffffff)' : '#fef2f2',
        color: status.ok ? 'var(--text-primary, #0f172a)' : '#b91c1c',
        border: `1px solid ${status.ok ? 'var(--border-color, #cbd5e1)' : '#fecaca'}`,
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.18)',
      }}
    >
      {status.message}
      <button
        type="button"
        onClick={() => setStatus(null)}
        aria-label="Dismiss export status"
        style={{ marginLeft: 12, background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
      >
        ×
      </button>
    </div>
  );
}
