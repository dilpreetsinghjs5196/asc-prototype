// SYNTHETIC PREVIEW shell: the real Report Center and Financial/Operational Inputs Center components,
// in the application's own layout and styles, backed by the in-memory synthetic backend.
// Not part of the production build (separate entry, separate Vite config). No real data, no network.
import { useMemo, useState } from 'react';
import ReportCenterView from '../components/ReportCenterView.jsx';
import { FACILITIES, USERS, setPreviewUser, previewUser, casesFor, auditLog } from './syntheticBackend.js';

const banner = { background: '#fff4d6', border: '1px solid #e0b84a', color: '#5c4400', padding: '8px 14px', borderRadius: 6, margin: '0 0 12px', fontSize: 13 };
const stickyBanner = { ...banner, position: 'sticky', top: 0, zIndex: 50 };

export default function PreviewApp() {
  const [userId, setUserId] = useState(previewUser().id);
  const [facId, setFacId] = useState(FACILITIES[0].id);
  const [showAudit, setShowAudit] = useState(false);
  const user = USERS.find((u) => u.id === userId);
  const facility = FACILITIES.find((f) => f.id === facId);
  const surgeries = useMemo(() => { setPreviewUser(userId); return casesFor(facId); }, [userId, facId]);
  return (
    <div className="app-container">
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="logo-icon">➕</div>
          <div className="logo-text"><span className="logo-title">ASC Analyst</span><span className="logo-subtitle">Synthetic preview</span></div>
        </div>
        <nav className="sidebar-menu">
          <div className="sidebar-section-header">📊 Reporting</div>
          <div className="menu-item active"><div className="menu-item-icon">📄</div>Report Center</div>
          <div className="sidebar-section-divider" />
          <div className="sidebar-section-header">Preview user</div>
          <div style={{ padding: '4px 12px' }}>
            <select value={userId} onChange={(e) => { setPreviewUser(e.target.value); setUserId(e.target.value); }} style={{ width: '100%' }} aria-label="Preview user">
              {USERS.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}
            </select>
          </div>
          <div className="sidebar-section-header">Facility</div>
          <div style={{ padding: '4px 12px' }}>
            <select value={facId} onChange={(e) => setFacId(e.target.value)} style={{ width: '100%' }} aria-label="Facility">
              {FACILITIES.map((f) => <option key={f.id} value={f.id}>{f.name}{user.facilities.includes(f.id) ? '' : ' (no access)'}</option>)}
            </select>
          </div>
          <div style={{ padding: '8px 12px' }}>
            <button type="button" className="btn-header" onClick={() => setShowAudit((v) => !v)}>{showAudit ? 'Hide' : 'Show'} export audit log</button>
          </div>
        </nav>
      </aside>
      <main className="main-content">
        <div style={stickyBanner} role="note">
          <b>SYNTHETIC DATA PREVIEW.</b> Generated test data only. No real patients, no database and no API calls.
          Sign-in, permissions and history are simulated in this browser tab to show the screens; the real application enforces them in the database.
          Signed in as <b>{user.name}</b> ({user.role}) · {facility.name}{user.facilities.includes(facId) ? '' : ' · NOT A MEMBER: access is refused'} · {surgeries.length} synthetic cases.
        </div>
        {showAudit && (
          <div style={{ ...banner, background: '#f5f7fb', borderColor: '#d5dbe3', color: '#1b2430' }}>
            <b>Export audit log (this tab)</b>
            {auditLog.length === 0 ? <div>No exports yet.</div> : <ul>{auditLog.slice(0, 20).map((a) => <li key={`${a.at}${a.tableName}${a.exportType}`}>{a.at.slice(11, 19)} · {a.user} · {a.exportType} · {a.tableName} · {a.recordCount} rows</li>)}</ul>}
          </div>
        )}
        <ReportCenterView key={`${userId}|${facId}`} activeFacility={facility} surgeries={surgeries} userRole={user.role} enabled synthetic />
      </main>
    </div>
  );
}
