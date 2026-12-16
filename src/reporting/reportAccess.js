// Client-side mirror of the server rule (fn_report_role_levels / fn_authorize_report, migration 181).
// Used only to hide reports in the UI; the server decides every generation and export.
import { ROLE_ACCESS } from './registry/categories.js';

export function canRoleAccess(role, report) {
  const levels = ROLE_ACCESS[role] || [];
  return Boolean(report && levels.includes(report.accessLevel));
}
