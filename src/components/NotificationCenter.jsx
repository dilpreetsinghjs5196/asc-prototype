import React, { useState, useEffect, useMemo } from 'react';
import {
  Bell,
  X,
  CheckCheck,
  AlertTriangle,
  AlertCircle,
  Info,
  CheckCircle2,
  ArrowUpRight,
  RotateCcw,
  Trash2
} from 'lucide-react';
import {
  NOTIFICATION_CATEGORIES,
  buildLiveSystemNotifications,
  filterNotifications,
  countUnreadNotifications
} from '../services/notificationCenterService';
import './NotificationCenter.css';

const CATEGORY_TABS = [
  { id: NOTIFICATION_CATEGORIES.ALL, label: 'All' },
  { id: NOTIFICATION_CATEGORIES.BILLING_AR, label: 'Pre-Bill / AR' },
  { id: NOTIFICATION_CATEGORIES.CLAIMS_835, label: 'Claims & 835' },
  { id: NOTIFICATION_CATEGORIES.PATIENT_BALANCES, label: 'Patient Bal' },
  { id: NOTIFICATION_CATEGORIES.SURGEON_SCHEDULE, label: 'Surgeon Schedule' },
  { id: NOTIFICATION_CATEGORIES.DATA_QUALITY, label: 'Data Quality' },
  { id: NOTIFICATION_CATEGORIES.SYSTEM_SYNC, label: 'Sync & Ops' }
];

const SEVERITY_ICON = {
  critical: AlertCircle,
  warning: AlertTriangle,
  info: Info,
  success: CheckCircle2
};

function loadIdSet(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export default function NotificationCenter({
  surgeries = [],
  activeFacility = null,
  lastSyncReceipt = null,
  realtimeAgentAlerts = [],
  realtimeStatus = null,
  onNavigateTab
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState(NOTIFICATION_CATEGORIES.ALL);
  const facKey = activeFacility?.id || 'default';
  const readStorageKey = `asc_notif_read_${facKey}`;
  const dismissedStorageKey = `asc_notif_dismissed_${facKey}`;

  const [readIds, setReadIds] = useState(() => loadIdSet(readStorageKey));
  const [dismissedIds, setDismissedIds] = useState(() => loadIdSet(dismissedStorageKey));

  useEffect(() => {
    setReadIds(loadIdSet(readStorageKey));
    setDismissedIds(loadIdSet(dismissedStorageKey));
  }, [readStorageKey, dismissedStorageKey]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const allNotifications = useMemo(() => {
    const safeAgentAlerts = Array.isArray(realtimeAgentAlerts) ? realtimeAgentAlerts : [];
    const base = buildLiveSystemNotifications({
      surgeries,
      facility: activeFacility,
      lastSyncReceipt,
      realtimeAgentAlerts: safeAgentAlerts
    });
    if (safeAgentAlerts.length === 0) return base;
    const existingIds = new Set(base.map((n) => n.id));
    const extras = safeAgentAlerts.filter((a) => a && a.id && !existingIds.has(a.id));
    return extras.length > 0 ? [...extras, ...base] : base;
  }, [surgeries, activeFacility, lastSyncReceipt, realtimeAgentAlerts]);

  const visibleNotifications = useMemo(
    () => filterNotifications(allNotifications, activeCategory, dismissedIds),
    [allNotifications, activeCategory, dismissedIds]
  );

  const unreadCount = useMemo(
    () => countUnreadNotifications(allNotifications, readIds, dismissedIds),
    [allNotifications, readIds, dismissedIds]
  );

  const persistSet = (key, setter, nextSet) => {
    setter(nextSet);
    try {
      localStorage.setItem(key, JSON.stringify(Array.from(nextSet)));
    } catch {
      // ignore storage quota failure cleanly
    }
  };

  const handleMarkRead = (id) => {
    const next = new Set(readIds);
    next.add(id);
    persistSet(readStorageKey, setReadIds, next);
  };

  const handleDismiss = (id) => {
    const next = new Set(dismissedIds);
    next.add(id);
    persistSet(dismissedStorageKey, setDismissedIds, next);
  };

  const handleMarkAllRead = () => {
    const next = new Set(readIds);
    allNotifications.forEach((n) => next.add(n.id));
    persistSet(readStorageKey, setReadIds, next);
  };

  const handleRestoreDismissed = () => {
    persistSet(dismissedStorageKey, setDismissedIds, new Set());
  };

  const handleOpenTarget = (notif) => {
    handleMarkRead(notif.id);
    if (notif.targetTab && typeof onNavigateTab === 'function') {
      onNavigateTab(notif.targetTab);
      setIsOpen(false);
    }
  };

  const dismissedVisibleCount = allNotifications.filter((n) => dismissedIds.has(n.id)).length;

  return (
    <div className="asc-notif-root">
      <button
        type="button"
        className={`asc-notif-trigger ${isOpen ? 'open' : ''} ${unreadCount > 0 ? 'has-unread' : ''}`}
        onClick={() => setIsOpen((prev) => !prev)}
        title="Open Notification Center (Live Billing, 835, Patient Balance & Sync Alerts)"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={isOpen}
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="asc-notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {isOpen && (
        <>
          <div className="asc-notif-backdrop" onClick={() => setIsOpen(false)} />
          <aside className="asc-notif-drawer" role="dialog" aria-label="Notification Center">
            <div className="asc-notif-drawer-header">
              <div>
                <div className="asc-notif-title-row">
                  <Bell size={17} className="asc-notif-title-icon" />
                  <h3>Notification Center</h3>
                  <span className="asc-notif-unread-pill">
                    {unreadCount} unread
                  </span>
                  {realtimeStatus && (
                    <span
                      className={`asc-notif-realtime-pill ${
                        realtimeStatus === 'SUBSCRIBED' ? 'is-live' : 'is-local'
                      }`}
                      title={`Live monitor status: ${realtimeStatus}`}
                    >
                      <span className="asc-notif-realtime-dot" />
                      {realtimeStatus === 'SUBSCRIBED' ? 'Realtime Live' : 'Local Live Monitor'}
                    </span>
                  )}
                </div>
                <p className="asc-notif-subtitle">
                  Live billing, 835 remittance, patient AR, data quality &amp; SIS sync alerts
                  {activeFacility?.name ? ` · ${activeFacility.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="asc-notif-close-btn"
                onClick={() => setIsOpen(false)}
                aria-label="Close Notification Center"
              >
                <X size={18} />
              </button>
            </div>

            <div className="asc-notif-toolbar">
              <div className="asc-notif-chips">
                {CATEGORY_TABS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`asc-notif-chip ${activeCategory === cat.id ? 'active' : ''}`}
                    onClick={() => setActiveCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="asc-notif-toolbar-actions">
                {unreadCount > 0 && (
                  <button type="button" className="asc-notif-link-btn" onClick={handleMarkAllRead}>
                    <CheckCheck size={13} />
                    <span>Mark all read</span>
                  </button>
                )}
                {dismissedVisibleCount > 0 && (
                  <button type="button" className="asc-notif-link-btn" onClick={handleRestoreDismissed}>
                    <RotateCcw size={13} />
                    <span>Restore ({dismissedVisibleCount})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="asc-notif-list">
              {visibleNotifications.length === 0 ? (
                <div className="asc-notif-empty">
                  <CheckCircle2 size={28} />
                  <strong>All clear in this view</strong>
                  <span>No active operational, billing, or sync notifications match your filter.</span>
                </div>
              ) : (
                visibleNotifications.map((item) => {
                  const Icon = SEVERITY_ICON[item.severity] || Info;
                  const isRead = readIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`asc-notif-card severity-${item.severity} ${isRead ? 'read' : 'unread'}`}
                    >
                      <div className="asc-notif-card-top">
                        <div className={`asc-notif-sev-icon severity-${item.severity}`}>
                          <Icon size={16} />
                        </div>
                        <div className="asc-notif-card-content">
                          <div className="asc-notif-card-title-line">
                            <span className="asc-notif-card-title">{item.title}</span>
                            {!isRead && <span className="asc-notif-unread-dot" aria-label="Unread" />}
                          </div>
                          <p className="asc-notif-card-msg">{item.message}</p>
                          <div className="asc-notif-card-meta">
                            {item.severity && (
                              <span className={`asc-notif-meta-tag severity-${item.severity}`}>{item.severity}</span>
                            )}
                            {item.category && (
                              <span className="asc-notif-meta-tag">{item.category}</span>
                            )}
                            {item.actionLabel && (
                              <span className="asc-notif-meta-tag">Module: {item.actionLabel}</span>
                            )}
                            {(item.timestamp || item.created_at) && (
                              <span className="asc-notif-meta-time">
                                {new Date(item.timestamp || item.created_at).toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="asc-notif-card-actions">
                        {item.targetTab && (
                          <button
                            type="button"
                            className="asc-notif-open-btn"
                            onClick={() => handleOpenTarget(item)}
                          >
                            <span>{item.actionLabel || 'Open Module'}</span>
                            <ArrowUpRight size={13} />
                          </button>
                        )}
                        <div className="asc-notif-card-secondary">
                          {!isRead && (
                            <button
                              type="button"
                              className="asc-notif-ghost-btn"
                              onClick={() => handleMarkRead(item.id)}
                            >
                              Mark read
                            </button>
                          )}
                          <button
                            type="button"
                            className="asc-notif-ghost-btn"
                            aria-label="Dismiss notification"
                            title="Dismiss"
                            onClick={() => handleDismiss(item.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
