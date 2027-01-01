import React, { useEffect, useState } from 'react';
import {
  Target,
  ShieldCheck,
  Landmark,
  ClipboardCheck,
  Save,
  RotateCcw,
  CheckCircle2,
  Sparkles
} from 'lucide-react';
import {
  getAscOperationsInputs,
  saveAscOperationsInputs,
  resetAscOperationsInputs
} from '../services/ascOperationsInputsService.js';
import './AssistantVoiceCommandsView.css';

const cardStyle = {
  background: 'var(--bg-card)',
  border: '1px solid var(--border-color)',
  borderRadius: '12px',
  padding: '18px 20px',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px'
};

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
  gap: '12px'
};

const fieldStyle = { display: 'flex', flexDirection: 'column', gap: '4px' };
const labelStyle = { fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' };
const inputStyle = {
  padding: '8px 10px',
  borderRadius: '6px',
  border: '1px solid var(--border-color)',
  background: 'var(--bg-main)',
  color: 'var(--text-primary)',
  fontSize: '0.85rem'
};

export default function OperationalTargetsHub({ activeFacility, onAskAssistant }) {
  const facilityId = activeFacility?.id || null;
  const [form, setForm] = useState(() => getAscOperationsInputs(facilityId));
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setForm(getAscOperationsInputs(facilityId));
    setSavedNotice('');
  }, [facilityId]);

  const updateSection = (section, field, value) => {
    setForm((prev) => ({
      ...prev,
      [section]: { ...prev[section], [field]: value }
    }));
    if (savedNotice) setSavedNotice('');
  };

  const handleSave = () => {
    const saved = saveAscOperationsInputs(facilityId, form);
    setForm(saved);
    setSavedNotice('Saved! Assistant SHA now uses these exact values in live answers.');
  };

  const handleReset = () => {
    setForm(resetAscOperationsInputs(facilityId));
    setSavedNotice('Reset to defaults.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '32px' }}>
      <div
        style={{
          ...cardStyle,
          borderLeft: '4px solid #0d9488',
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}
      >
        <div>
          <h1 style={{ margin: '0 0 4px 0', fontSize: '1.35rem', color: 'var(--text-primary)' }}>
            Operational Targets, Quality &amp; Governance Inputs
          </h1>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Enter facility-level targets, CMS ASCQR clinical quality counts, verified cash/debt covenants, and QA/credentialing metrics for{' '}
            <strong>{activeFacility?.name || 'Active Surgery Center'}</strong> (Zero-PHI). Assistant SHA reads these automatically.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleReset}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 12px', borderRadius: '8px',
              border: '1px solid var(--border-color)', background: 'var(--bg-main)',
              color: 'var(--text-secondary)', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer'
            }}
          >
            <RotateCcw size={14} /> Reset
          </button>
          <button
            type="button"
            onClick={handleSave}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 14px', borderRadius: '8px',
              border: '1px solid #0d9488', background: '#0d9488',
              color: '#ffffff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer'
            }}
          >
            <Save size={14} /> Save &amp; Sync to Assistant SHA
          </button>
        </div>
      </div>

      {savedNotice && (
        <div
          role="status"
          style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            padding: '10px 14px', borderRadius: '8px',
            background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.35)',
            color: 'var(--text-primary)', fontSize: '0.84rem', fontWeight: 600
          }}
        >
          <CheckCircle2 size={16} color="#059669" /> {savedNotice}
        </div>
      )}

      {/* 1. Management Targets */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.02rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <Target size={18} color="#0d9488" /> Management Targets &amp; Benchmarks (Category 3)
          </h2>
          {onAskAssistant && (
            <button type="button" onClick={() => onAskAssistant('Are we meeting our monthly revenue target?')} className="vc-btn-ask">
              <Sparkles size={13} /> Ask SHA
            </button>
          )}
        </div>
        <div style={gridStyle}>
          <label style={fieldStyle}><span style={labelStyle}>Monthly Case Volume Target</span><input type="number" style={inputStyle} value={form.targets.monthlyCaseVolume} onChange={(e) => updateSection('targets', 'monthlyCaseVolume', e.target.value)} placeholder="e.g. 120" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Monthly Net Revenue Target ($)</span><input type="number" style={inputStyle} value={form.targets.monthlyNetRevenue} onChange={(e) => updateSection('targets', 'monthlyNetRevenue', e.target.value)} placeholder="e.g. 600000" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Target EBITDA Margin (%)</span><input type="number" step="0.1" style={inputStyle} value={form.targets.ebitdaMarginPct} onChange={(e) => updateSection('targets', 'ebitdaMarginPct', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Target OR Utilization (%)</span><input type="number" step="0.1" style={inputStyle} value={form.targets.orUtilizationPct} onChange={(e) => updateSection('targets', 'orUtilizationPct', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Turnover Benchmark (mins)</span><input type="number" style={inputStyle} value={form.targets.turnoverBenchmarkMins} onChange={(e) => updateSection('targets', 'turnoverBenchmarkMins', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Target Denial Rate (%)</span><input type="number" step="0.1" style={inputStyle} value={form.targets.denialRatePct} onChange={(e) => updateSection('targets', 'denialRatePct', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Monthly Labor Budget ($)</span><input type="number" style={inputStyle} value={form.targets.monthlyLaborBudget} onChange={(e) => updateSection('targets', 'monthlyLaborBudget', e.target.value)} placeholder="e.g. 150000" /></label>
        </div>
      </section>

      {/* 2. Clinical Quality & CMS ASCQR */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.02rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <ShieldCheck size={18} color="#0d9488" /> Clinical Quality &amp; CMS ASCQR (Category 37)
          </h2>
          {onAskAssistant && (
            <button type="button" onClick={() => onAskAssistant('Are we ready for our required CMS ASC quality reporting submissions?')} className="vc-btn-ask">
              <Sparkles size={13} /> Ask SHA
            </button>
          )}
        </div>
        <div style={gridStyle}>
          <label style={fieldStyle}><span style={labelStyle}>Unplanned Hospital Transfers</span><input type="number" style={inputStyle} value={form.clinicalQuality.unplannedHospitalTransfers} onChange={(e) => updateSection('clinicalQuality', 'unplannedHospitalTransfers', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Patient Safety Incidents</span><input type="number" style={inputStyle} value={form.clinicalQuality.patientSafetyIncidents} onChange={(e) => updateSection('clinicalQuality', 'patientSafetyIncidents', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Unresolved Clinical Incidents</span><input type="number" style={inputStyle} value={form.clinicalQuality.unresolvedIncidents} onChange={(e) => updateSection('clinicalQuality', 'unresolvedIncidents', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Surgical Site Infections (SSI)</span><input type="number" style={inputStyle} value={form.clinicalQuality.surgicalSiteInfections} onChange={(e) => updateSection('clinicalQuality', 'surgicalSiteInfections', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Post-Op Complications</span><input type="number" style={inputStyle} value={form.clinicalQuality.postopComplications} onChange={(e) => updateSection('clinicalQuality', 'postopComplications', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Incomplete Safety Docs</span><input type="number" style={inputStyle} value={form.clinicalQuality.incompleteSafetyDocs} onChange={(e) => updateSection('clinicalQuality', 'incompleteSafetyDocs', e.target.value)} placeholder="Count" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Patient Satisfaction (%)</span><input type="number" step="0.1" style={inputStyle} value={form.clinicalQuality.patientSatisfactionPct} onChange={(e) => updateSection('clinicalQuality', 'patientSatisfactionPct', e.target.value)} placeholder="e.g. 96.5" /></label>
          <label style={fieldStyle}>
            <span style={labelStyle}>CMS ASCQR Readiness</span>
            <select style={inputStyle} value={form.clinicalQuality.cmsAscqrStatus} onChange={(e) => updateSection('clinicalQuality', 'cmsAscqrStatus', e.target.value)}>
              <option value="Not Reviewed">Not Reviewed</option>
              <option value="In Progress">In Progress</option>
              <option value="Ready for Submission">Ready for Submission</option>
              <option value="Submitted">Submitted</option>
            </select>
          </label>
        </div>
      </section>

      {/* 3. Verified Cash, Debt & Covenants */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.02rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <Landmark size={18} color="#0d9488" /> Verified Cash, Debt &amp; Covenants (Categories 23 &amp; 27)
          </h2>
          {onAskAssistant && (
            <button type="button" onClick={() => onAskAssistant('What is our current debt service coverage ratio?')} className="vc-btn-ask">
              <Sparkles size={13} /> Ask SHA
            </button>
          )}
        </div>
        <div style={gridStyle}>
          <label style={fieldStyle}><span style={labelStyle}>Verified Bank Cash Balance ($)</span><input type="number" style={inputStyle} value={form.cashAndDebt.verifiedCashBalance} onChange={(e) => updateSection('cashAndDebt', 'verifiedCashBalance', e.target.value)} placeholder="e.g. 450000" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Total Outstanding Debt ($)</span><input type="number" style={inputStyle} value={form.cashAndDebt.outstandingDebt} onChange={(e) => updateSection('cashAndDebt', 'outstandingDebt', e.target.value)} placeholder="e.g. 1200000" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Monthly Debt Payment ($)</span><input type="number" style={inputStyle} value={form.cashAndDebt.monthlyDebtPayment} onChange={(e) => updateSection('cashAndDebt', 'monthlyDebtPayment', e.target.value)} placeholder="e.g. 22000" /></label>
          <label style={fieldStyle}><span style={labelStyle}>Min DSCR Covenant</span><input type="number" step="0.05" style={inputStyle} value={form.cashAndDebt.minDscrCovenant} onChange={(e) => updateSection('cashAndDebt', 'minDscrCovenant', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Last Bank Reconciled Date</span><input type="date" style={inputStyle} value={form.cashAndDebt.lastBankReconciledDate} onChange={(e) => updateSection('cashAndDebt', 'lastBankReconciledDate', e.target.value)} /></label>
        </div>
      </section>

      {/* 4. Credentialing, Procurement & Governance */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.02rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <ClipboardCheck size={18} color="#0d9488" /> Credentialing, Procurement &amp; QA (Categories 17, 18, 36 &amp; 40)
          </h2>
          {onAskAssistant && (
            <button type="button" onClick={() => onAskAssistant('Are our latest backups and restore-test results satisfactory?')} className="vc-btn-ask">
              <Sparkles size={13} /> Ask SHA
            </button>
          )}
        </div>
        <div style={gridStyle}>
          <label style={fieldStyle}><span style={labelStyle}>Surgeons in Credentialing</span><input type="number" style={inputStyle} value={form.governance.pendingCredentialingCount} onChange={(e) => updateSection('governance', 'pendingCredentialingCount', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Expiring Surgeon Credentials</span><input type="number" style={inputStyle} value={form.governance.expiringCredentialsCount} onChange={(e) => updateSection('governance', 'expiringCredentialsCount', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Restricted Surgeons</span><input type="number" style={inputStyle} value={form.governance.restrictedSurgeonsCount} onChange={(e) => updateSection('governance', 'restrictedSurgeonsCount', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Expiring Staff Licenses</span><input type="number" style={inputStyle} value={form.governance.expiringStaffLicensesCount} onChange={(e) => updateSection('governance', 'expiringStaffLicensesCount', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Open Purchase Orders</span><input type="number" style={inputStyle} value={form.governance.openPurchaseOrdersCount} onChange={(e) => updateSection('governance', 'openPurchaseOrdersCount', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Last Backup/Restore Test</span><input type="date" style={inputStyle} value={form.governance.lastBackupRestoreTestDate} onChange={(e) => updateSection('governance', 'lastBackupRestoreTestDate', e.target.value)} /></label>
          <label style={fieldStyle}>
            <span style={labelStyle}>Backup / Restore Status</span>
            <select style={inputStyle} value={form.governance.backupRestoreStatus} onChange={(e) => updateSection('governance', 'backupRestoreStatus', e.target.value)}>
              <option value="Not Verified">Not Verified</option>
              <option value="Passed">Passed</option>
              <option value="Issues Found">Issues Found</option>
            </select>
          </label>
          <label style={fieldStyle}><span style={labelStyle}>Last Access Review Date</span><input type="date" style={inputStyle} value={form.governance.lastAccessReviewDate} onChange={(e) => updateSection('governance', 'lastAccessReviewDate', e.target.value)} /></label>
          <label style={fieldStyle}><span style={labelStyle}>Unresolved Security Incidents</span><input type="number" style={inputStyle} value={form.governance.unresolvedSecurityIncidents} onChange={(e) => updateSection('governance', 'unresolvedSecurityIncidents', e.target.value)} /></label>
        </div>
      </section>
    </div>
  );
}
