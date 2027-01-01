import React from 'react';
import { Sliders, RotateCcw } from 'lucide-react';
import { DEFAULT_FACILITY_OPEX_CONFIG, saveFacilityOpexConfig } from '../utils/facilityOpexConfig.js';

const INPUT_FIELDS = [
  { key: 'monthlyFixedOpex', label: 'Monthly Fixed OpEx ($)' },
  { key: 'monthlyDepAmort', label: 'Dep & Amort ($)' },
  { key: 'budgetNpr', label: 'Monthly Budget NPR ($)' },
  { key: 'budgetCases', label: 'Budget Cases' },
  { key: 'budgetEbitda', label: 'Budget EBITDA ($)' },
  { key: 'openingCashBalance', label: 'Opening Cash ($)' },
  { key: 'minimumCashCovenant', label: 'Cash Covenant Floor ($)' },
  { key: 'operatingDaysPerMonth', label: 'OR Days / Month' }
];

/**
 * Compact shared Facility Baseline Inputs bar rendered across CFO modules so fixed GL/budget
 * assumptions remain explicitly user-configured and never masquerade as database actuals.
 */
export function FacilityBaselineInputsBar({ config, onUpdate, facilityId, title = 'Facility Baseline Inputs (Client-Side — No GL Feed Connected)', extraFields = [], readOnly = false }) {
  const fields = [...INPUT_FIELDS, ...extraFields];
  const safeConfig = config || DEFAULT_FACILITY_OPEX_CONFIG;

  const handleFieldChange = (key, rawVal, type = 'number') => {
    if (readOnly) return;
    const value = type === 'date' ? (rawVal || null) : Math.max(0, Number(rawVal) || 0);
    const updated = saveFacilityOpexConfig(facilityId, { ...safeConfig, [key]: value });
    if (onUpdate) onUpdate(updated);
  };

  const handleReset = () => {
    const reset = saveFacilityOpexConfig(facilityId, DEFAULT_FACILITY_OPEX_CONFIG);
    if (onUpdate) onUpdate(reset);
  };

  return (
    <div style={{
      background: 'var(--bg-card, #ffffff)',
      border: '1px solid rgba(14, 116, 144, 0.28)',
      borderRadius: '10px',
      padding: '12px 16px',
      marginBottom: '16px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: '700', color: '#0e7490' }}>
          <Sliders size={15} />
          <span>{title}</span>
        </div>
        <button
          type="button"
          onClick={handleReset}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '0.8125rem',
            padding: '4px 10px',
            borderRadius: '6px',
            border: '1px solid var(--border-color, #cbd5e1)',
            background: 'transparent',
            color: 'var(--text-secondary, #475569)',
            cursor: 'pointer'
          }}
        >
          <RotateCcw size={12} />
          Reset to $0
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
        {fields.map((f) => (
          <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', fontWeight: '600' }}>
            <span>{f.label}</span>
            <input
              type={f.type === 'date' ? 'date' : 'number'}
              min={f.type === 'date' ? undefined : '0'}
              value={f.type === 'date' ? (safeConfig[f.key] || '') : (safeConfig[f.key] ?? 0)}
              disabled={readOnly}
              onChange={(e) => handleFieldChange(f.key, e.target.value, f.type)}
              style={{
                padding: '6px 8px',
                borderRadius: '6px',
                border: '1px solid var(--border-color, #cbd5e1)',
                background: 'var(--bg-main, #f8fafc)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.8rem',
                fontWeight: '600'
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
