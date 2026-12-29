// Client-side mirror of the server rule (fn_report_role_levels / fn_authorize_report, migration 181).
// Used only to hide reports in the UI; the server decides every generation and export.
import { ROLE_ACCESS } from './registry/categories.js';

const ROLE_ALIASES = Object.freeze({
  admin: 'facility_admin',
  facility_administrator: 'facility_admin',
  administrator: 'facility_admin',
  platform_admin: 'super_admin',
  platform_administrator: 'super_admin',
  super_administrator: 'super_admin',
  organization_admin: 'org_admin',
  org_administrator: 'org_admin',
  cfo_finance_lead: 'cfo',
  cfo_finance_manager: 'cfo',
  finance_manager: 'cfo',
  chief_financial_officer: 'cfo',
  billing_staff: 'biller',
  billing_specialist: 'biller',
  clinical_staff: 'clinical_manager',
});

export function normalizeReportRole(role) {
  if (!role) return '';
  const cleaned = String(role)
    .trim()
    .toLowerCase()
    .replace(/[\s/-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return ROLE_ALIASES[cleaned] || cleaned;
}

export function canRoleAccess(role, report) {
  const levels = ROLE_ACCESS[normalizeReportRole(role)] || [];
  return Boolean(report && levels.includes(report.accessLevel));
}
