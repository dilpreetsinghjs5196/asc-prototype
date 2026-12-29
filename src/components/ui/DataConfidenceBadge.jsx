import React from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Calculator,
  TrendingUp,
  AlertTriangle,
  HelpCircle,
  MinusCircle
} from 'lucide-react';
import './DataConfidenceBadge.css';

const DATA_CONFIDENCE_META = Object.freeze({
  verified_actual: {
    label: 'Verified Actual',
    shortLabel: 'Verified',
    description: 'Reconciled against an authoritative source system (e.g., posted remittance, verified SIS record).',
    tone: 'verified',
    Icon: CheckCircle2
  },
  recorded_actual: {
    label: 'Recorded Actual',
    shortLabel: 'Actual',
    description: 'Logged directly in the facility database; external bank/ERA confirmation may still be pending.',
    tone: 'actual',
    Icon: ClipboardCheck
  },
  estimated: {
    label: 'Estimated',
    shortLabel: 'Est.',
    description: 'Calculated from fee schedules, benchmarks, or approved default rules (e.g., 25m default turnover).',
    tone: 'estimated',
    Icon: Calculator
  },
  forecast: {
    label: 'Forecast',
    shortLabel: 'Forecast',
    description: 'Forward-looking projection or scenario model — not historical actual performance.',
    tone: 'forecast',
    Icon: TrendingUp
  },
  requires_review: {
    label: 'Requires Review',
    shortLabel: 'Review',
    description: 'Incomplete, conflicting, or unverified record requiring administrator or billing review.',
    tone: 'review',
    Icon: AlertTriangle
  },
  unavailable: {
    label: 'Unavailable',
    shortLabel: 'N/A',
    description: 'Required source data or external feed is not connected. Never represented as a verified zero.',
    tone: 'unavailable',
    Icon: HelpCircle
  },
  no_activity: {
    label: 'No Activity',
    shortLabel: 'No Activity',
    description: 'Zero qualifying events occurred during the selected facility and reporting period.',
    tone: 'neutral',
    Icon: MinusCircle
  }
});

/**
 * Accessible enterprise data-confidence label (WCAG 2.2 AA: always icon + text, never color alone).
 */
export default function DataConfidenceBadge({
  status = 'recorded_actual',
  compact = false,
  className = ''
}) {
  const key = String(status || 'recorded_actual').trim().toLowerCase().replace(/\s+/g, '_');
  const meta = DATA_CONFIDENCE_META[key] || DATA_CONFIDENCE_META.recorded_actual;
  const StatusIcon = meta.Icon;

  return (
    <span
      className={`dcb-badge dcb-${meta.tone} ${compact ? 'dcb-compact' : ''} ${className}`.trim()}
      title={meta.description}
      aria-label={`${meta.label}: ${meta.description}`}
    >
      <StatusIcon size={compact ? 11 : 12} aria-hidden="true" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
