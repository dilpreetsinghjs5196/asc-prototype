/**
 * src/lib/rbacService.js
 * Production Role-Based Access Control & User Management Service Contract.
 * Specification: docs/phases/22-RBAC-ROLES-AND-PERMISSIONS.md
 */

import { supabase, db } from './supabase.js';

export const CANONICAL_ROLES = [
  { id: '00000000-0000-0000-0001-000000000001', slug: 'super_admin', name: 'Super Admin', tier: 1, is_system: true, description: 'Global Enterprise Platform Administrator' },
  { id: '00000000-0000-0000-0001-000000000002', slug: 'org_admin', name: 'Organization Admin', tier: 2, is_system: true, description: 'Healthcare Network Executive Administrator' },
  { id: '00000000-0000-0000-0001-000000000003', slug: 'facility_admin', name: 'Facility Administrator', tier: 3, is_system: true, description: 'ASC Executive Center Administrator' },
  { id: '00000000-0000-0000-0001-000000000004', slug: 'cfo', name: 'CFO / Finance Lead', tier: 4, is_system: true, description: 'Financial Analyst, Margin & Budget Lead' },
  { id: '00000000-0000-0000-0001-000000000005', slug: 'clinical_manager', name: 'Clinical Manager', tier: 4, is_system: true, description: 'Clinical Director, OR Nurse & Quality Manager' },
  { id: '00000000-0000-0000-0001-000000000006', slug: 'scheduler', name: 'Surgical Scheduler', tier: 5, is_system: true, description: 'Operating Room Booking & Calendar Coordinator' },
  { id: '00000000-0000-0000-0001-000000000007', slug: 'biller', name: 'Billing / RCM Specialist', tier: 5, is_system: true, description: 'Revenue Cycle Management & Claim Specialist' },
  { id: '00000000-0000-0000-0001-000000000008', slug: 'coder', name: 'Medical Coder', tier: 6, is_system: true, description: 'Medical Records, CPT & Coding Specialist' },
  { id: '00000000-0000-0000-0001-000000000009', slug: 'surgeon', name: 'Attending Surgeon', tier: 7, is_system: true, description: 'Physician Provider with Personal Case Scope' },
  { id: '00000000-0000-0000-0001-000000000010', slug: 'viewer', name: 'Read Only / Observer', tier: 8, is_system: true, description: 'Non-PHI Operational Dashboard Observer' }
];

export const PERMISSIONS_CATALOG = [
  // Patients
  { code: 'patients.view', category: 'patients', name: 'View Patient Records', risk_level: 'standard' },
  { code: 'patients.view_phi', category: 'patients', name: 'View Patient PHI', risk_level: 'sensitive' },
  { code: 'patients.create', category: 'patients', name: 'Create Patient Record', risk_level: 'standard' },
  { code: 'patients.edit', category: 'patients', name: 'Edit Patient Demographics', risk_level: 'standard' },
  { code: 'patients.delete', category: 'patients', name: 'Delete Patient Record', risk_level: 'critical' },

  // Surgeons
  { code: 'surgeons.view', category: 'surgeons', name: 'View Surgeon Directory', risk_level: 'standard' },
  { code: 'surgeons.create', category: 'surgeons', name: 'Onboard Surgeon', risk_level: 'sensitive' },
  { code: 'surgeons.edit', category: 'surgeons', name: 'Edit Surgeon Profile', risk_level: 'standard' },
  { code: 'surgeons.delete', category: 'surgeons', name: 'Deactivate Surgeon', risk_level: 'critical' },

  // Surgeries
  { code: 'surgeries.view', category: 'surgeries', name: 'View Surgical Cases', risk_level: 'standard' },
  { code: 'surgeries.schedule', category: 'surgeries', name: 'Schedule Surgery Case', risk_level: 'standard' },
  { code: 'surgeries.edit', category: 'surgeries', name: 'Edit Surgical Case', risk_level: 'standard' },
  { code: 'surgeries.delete', category: 'surgeries', name: 'Delete / Cancel Case', risk_level: 'sensitive' },
  { code: 'surgeries.approve', category: 'surgeries', name: 'Approve Case Logs', risk_level: 'sensitive' },

  // OR Scheduling
  { code: 'or.view', category: 'or_scheduling', name: 'View OR Schedule', risk_level: 'standard' },
  { code: 'or.reserve_blocks', category: 'or_scheduling', name: 'Reserve OR Blocks', risk_level: 'standard' },
  { code: 'or.edit_allocations', category: 'or_scheduling', name: 'Edit OR Allocations', risk_level: 'standard' },
  { code: 'or.release_blocks', category: 'or_scheduling', name: 'Release OR Blocks', risk_level: 'standard' },
  { code: 'or.approve_schedule', category: 'or_scheduling', name: 'Approve Block Schedule', risk_level: 'sensitive' },

  // CPT Codes
  { code: 'cpt.view', category: 'cpt_codes', name: 'View CPT Catalog', risk_level: 'standard' },
  { code: 'cpt.create', category: 'cpt_codes', name: 'Import / Add CPT Codes', risk_level: 'standard' },
  { code: 'cpt.edit', category: 'cpt_codes', name: 'Edit CPT Rates', risk_level: 'sensitive' },
  { code: 'cpt.delete', category: 'cpt_codes', name: 'Delete CPT Mapping', risk_level: 'sensitive' },
  { code: 'coding.assist', category: 'cpt_codes', name: 'Generate AI Coding Candidates', risk_level: 'standard' },
  { code: 'coding.review', category: 'cpt_codes', name: 'Review & Reject Coding Candidates', risk_level: 'standard' },
  { code: 'coding.approve', category: 'cpt_codes', name: 'Commit Approved CPT Codes to Case', risk_level: 'sensitive' },
  { code: 'coding.override_validation', category: 'cpt_codes', name: 'Override Coding Validation Warnings', risk_level: 'sensitive' },
  { code: 'coding.export', category: 'reports', name: 'Export Coding Provenance Audit Logs', risk_level: 'sensitive' },

  // Finance
  { code: 'finance.view_margins', category: 'finance', name: 'View Profit Margins', risk_level: 'sensitive' },
  { code: 'finance.manage_overtime', category: 'finance', name: 'Manage Extra / OT Costs', risk_level: 'sensitive' },
  { code: 'finance.approve_budgets', category: 'finance', name: 'Approve Facility Budgets', risk_level: 'critical' },

  // Billing
  { code: 'billing.view_yield', category: 'billing', name: 'View Payer Yields', risk_level: 'standard' },
  { code: 'billing.apply_mppr', category: 'billing', name: 'Apply Medicare MPPR', risk_level: 'sensitive' },
  { code: 'billing.freeze_monthly', category: 'billing', name: 'Freeze Monthly Billing', risk_level: 'critical' },
  { code: 'billing.view_completeness', category: 'billing', name: 'View Charge Completeness Findings', risk_level: 'standard' },
  { code: 'billing.override_blocker', category: 'billing', name: 'Override Charge Completeness Blocker', risk_level: 'critical' },
  { code: 'billing.signoff_prebill', category: 'billing', name: 'Sign-off Pre-Bill Completeness', risk_level: 'sensitive' },

  // Medicare Base Rate Engine (Domain: billing / finance)
  { code: 'medicare_rates.view', category: 'billing', name: 'View Published Medicare Base Rates', risk_level: 'standard' },
  { code: 'medicare_rates.import', category: 'billing', name: 'Upload & Stage Medicare Rate Addenda', risk_level: 'sensitive' },
  { code: 'medicare_rates.validate', category: 'billing', name: 'Validate Staged Rate Batches & Diff Analysis', risk_level: 'standard' },
  { code: 'medicare_rates.approve', category: 'finance', name: 'Approve Medicare Rate Release for Publication', risk_level: 'critical' },
  { code: 'medicare_rates.publish', category: 'billing', name: 'Publish Approved Medicare Rate Release', risk_level: 'critical' },
  { code: 'medicare_rates.calculate', category: 'billing', name: 'Execute Authoritative Baseline Rate Resolution', risk_level: 'standard' },
  { code: 'medicare_rates.export', category: 'reports', name: 'Export Medicare Rate Schedules', risk_level: 'sensitive' },
  { code: 'medicare_rates.audit', category: 'reports', name: 'View Rate Calculation & Provenance Audit Logs', risk_level: 'standard' },

  // Geographic Wage Adjustment (Domain: billing / finance / tenancy / reports)
  { code: 'geographic.view_rates', category: 'billing', name: 'View Published CBSA Wage Index Schedules', risk_level: 'standard' },
  { code: 'geographic.view_facility_settings', category: 'tenancy', name: 'View Facility Geographic CBSA Settings', risk_level: 'standard' },
  { code: 'geographic.edit_facility_assignment', category: 'tenancy', name: 'Create/Update Facility CBSA Geographic Assignment', risk_level: 'sensitive' },
  { code: 'geographic.verify_assignment', category: 'tenancy', name: 'Approve & Verify Facility CBSA Assignment with CMS Documentation', risk_level: 'critical' },
  { code: 'geographic.import_wage_index_table', category: 'billing', name: 'Upload & Stage CMS National Wage Index Tables', risk_level: 'sensitive' },
  { code: 'geographic.publish_wage_release', category: 'billing', name: 'Publish Approved Annual Wage Index Release', risk_level: 'critical' },
  { code: 'geographic.override_calculation', category: 'finance', name: 'Override Wage Index Calculation in Test Workbench', risk_level: 'sensitive' },
  { code: 'geographic.audit_export', category: 'reports', name: 'Export Facility Geographic Compliance & Wage Index Audit Logs', risk_level: 'standard' },

  // Device-Intensive Payment Rules (Phase 63)
  { code: 'device.view_offsets', category: 'billing', name: 'View CMS Device Offset Percentages & Schedules', risk_level: 'standard' },
  { code: 'device.view_categories', category: 'billing', name: 'View Statutory HCPCS Level II Device Categories', risk_level: 'standard' },
  { code: 'device.view_crosswalk', category: 'billing', name: 'View CPT-to-Device Edit Crosswalk', risk_level: 'standard' },
  { code: 'device.edit_crosswalk', category: 'billing', name: 'Manage Facility CPT-to-Device Category Mappings', risk_level: 'sensitive' },
  { code: 'device.view_margin_ledger', category: 'finance', name: 'View Case Device Reimbursement vs Invoice Margin', risk_level: 'sensitive' },
  { code: 'device.override_offset', category: 'finance', name: 'Administrative Override of Empirical Offset', risk_level: 'critical' },
  { code: 'device.audit_reconciliation', category: 'reports', name: 'Reconcile Case Device Ledger Against Vendor Invoices', risk_level: 'standard' },
  { code: 'device.export_data', category: 'reports', name: 'Export Device-Intensive Financial & Margin Reports', risk_level: 'sensitive' },

  // Multiple Procedure Payment Rules (Phase 64)
  { code: 'mppr.view_rules', category: 'billing', name: 'View Multiple Procedure Reduction Rules & Cascades', risk_level: 'standard' },
  { code: 'mppr.view_calculations', category: 'billing', name: 'View Line-by-Line Encounter MPPR Calculations', risk_level: 'standard' },
  { code: 'mppr.manage_payer_rules', category: 'finance', name: 'Manage Commercial Payer MPPR Reduction Cascades', risk_level: 'sensitive' },
  { code: 'mppr.toggle_facility_setting', category: 'finance', name: 'Toggle Facility Medicare MPPR Configuration', risk_level: 'critical' },
  { code: 'mppr.override_discount', category: 'billing', name: 'Override Multiple Procedure Discount on Encounter', risk_level: 'sensitive' },
  { code: 'mppr.approve_override', category: 'finance', name: 'Approve Multiple Procedure Billing Override', risk_level: 'critical' },
  { code: 'mppr.audit_export', category: 'reports', name: 'Export MPPR Financial Audit Snapshots & Impact Reports', risk_level: 'sensitive' },

  // Payer Master & Payer Plan Master (Phase 65)
  { code: 'payer.view', category: 'billing', name: 'View Payer Master, Plans & Routing Identifiers', risk_level: 'standard' },
  { code: 'payer.create', category: 'finance', name: 'Create Payer Master & Benefit Plan Records', risk_level: 'sensitive' },
  { code: 'payer.edit', category: 'finance', name: 'Edit Payer Details & Metadata', risk_level: 'sensitive' },
  { code: 'payer.activate', category: 'finance', name: 'Activate or Suspend Payer Entity', risk_level: 'critical' },
  { code: 'payer.deactivate', category: 'finance', name: 'Deactivate Payer Master Record', risk_level: 'critical' },
  { code: 'payer.archive', category: 'finance', name: 'Archive Payer Master Record', risk_level: 'critical' },
  { code: 'payer.manage_plans', category: 'finance', name: 'Manage Payer Benefit Plans & Timely Filing', risk_level: 'sensitive' },
  { code: 'payer.plan.manage', category: 'finance', name: 'Manage Payer Benefit Plans Specification', risk_level: 'sensitive' },
  { code: 'payer.manage_identifiers', category: 'billing', name: 'Manage Electronic EDI Payer Routing IDs', risk_level: 'sensitive' },
  { code: 'payer.edi.route', category: 'billing', name: 'Resolve EDI Electronic Payer Route & Clearinghouse', risk_level: 'standard' },
  { code: 'payer.configure_facility', category: 'finance', name: 'Configure Facility Participation & In-Network Settings', risk_level: 'sensitive' },
  { code: 'payer.facility.enable', category: 'finance', name: 'Enable Payer for Specific Facility Scope', risk_level: 'sensitive' },
  { code: 'payer.manage_contracts', category: 'finance', name: 'Manage Commercial Payer Reimbursement Contracts', risk_level: 'critical' },
  { code: 'payer.contract.manage', category: 'finance', name: 'Author & Sign Commercial Contracts', risk_level: 'critical' },
  { code: 'payer.manage_coverages', category: 'billing', name: 'Manage Patient Insurance Coverages & COB', risk_level: 'sensitive' },
  { code: 'payer.patient.coverage.view', category: 'billing', name: 'View Patient Insurance Coverage Roster', risk_level: 'standard' },
  { code: 'payer.patient.coverage.edit', category: 'billing', name: 'Edit Patient Insurance Coverages & Policy IDs', risk_level: 'sensitive' },
  { code: 'payer.import', category: 'finance', name: 'Upload & Stage External Payer Directories', risk_level: 'sensitive' },
  { code: 'payer.export', category: 'reports', name: 'Export Master Payer Directory & Contract Matrices', risk_level: 'sensitive' },
  // Payer Contract Model & Commercial Reimbursement (Phase 66)
  { code: 'payer.contract.view', category: 'billing', name: 'View Payer Contracts', risk_level: 'standard' },
  { code: 'payer.contract.terms.view', category: 'finance', name: 'View Contract Financial Terms & Fee Schedules', risk_level: 'sensitive' },
  { code: 'payer.contract.document.view', category: 'finance', name: 'View Executed Contract Documents', risk_level: 'sensitive' },
  { code: 'payer.contract.history.view', category: 'audit', name: 'View Contract Amendment & Version History', risk_level: 'standard' },
  { code: 'payer.contract.create', category: 'finance', name: 'Create Payer Contract Draft', risk_level: 'sensitive' },
  { code: 'payer.contract.edit', category: 'finance', name: 'Edit Draft Contract Terms & Multipliers', risk_level: 'sensitive' },
  { code: 'payer.contract.scope.manage', category: 'finance', name: 'Manage Facility & Plan Contract Scopes', risk_level: 'sensitive' },
  { code: 'payer.contract.terms.manage', category: 'finance', name: 'Manage Contract Fee Schedules & Case Rates', risk_level: 'critical' },
  { code: 'payer.contract.document.upload', category: 'finance', name: 'Upload Signed Contract Documents', risk_level: 'sensitive' },
  { code: 'payer.contract.submit', category: 'finance', name: 'Submit Contract Version for Approval', risk_level: 'sensitive' },
  { code: 'payer.contract.approve', category: 'finance', name: 'Approve Contract Version (CFO Sign-Off)', risk_level: 'critical' },
  { code: 'payer.contract.reject', category: 'finance', name: 'Reject Contract Version', risk_level: 'sensitive' },
  { code: 'payer.contract.activate', category: 'finance', name: 'Activate Approved Contract Version', risk_level: 'critical' },
  { code: 'payer.contract.suspend', category: 'finance', name: 'Suspend Contract for Legal Dispute', risk_level: 'critical' },
  { code: 'payer.contract.terminate', category: 'finance', name: 'Terminate Contract Early', risk_level: 'critical' },
  { code: 'payer.contract.export', category: 'reports', name: 'Export Contract Terms & Rate Matrices', risk_level: 'sensitive' },


  // Medicare Base Rate Engine (Domain: billing / finance)
  { code: 'medicare_rates.view', category: 'billing', name: 'View Published Medicare Base Rates', risk_level: 'standard' },
  { code: 'medicare_rates.import', category: 'billing', name: 'Upload & Stage Medicare Rate Addenda', risk_level: 'sensitive' },
  { code: 'medicare_rates.validate', category: 'billing', name: 'Validate Staged Rate Batches & Diff Analysis', risk_level: 'standard' },
  { code: 'medicare_rates.approve', category: 'finance', name: 'Approve Medicare Rate Release for Publication', risk_level: 'critical' },
  { code: 'medicare_rates.publish', category: 'billing', name: 'Publish Approved Medicare Rate Release', risk_level: 'critical' },
  { code: 'medicare_rates.calculate', category: 'billing', name: 'Execute Authoritative Baseline Rate Resolution', risk_level: 'standard' },
  { code: 'medicare_rates.export', category: 'reports', name: 'Export Medicare Rate Schedules', risk_level: 'sensitive' },
  { code: 'medicare_rates.audit', category: 'reports', name: 'View Rate Calculation & Provenance Audit Logs', risk_level: 'standard' },

  // Claims & Scrubbing (Domain: billing)
  { code: 'claims.view_scrub', category: 'billing', name: 'View Claim Scrub Findings', risk_level: 'standard' },
  { code: 'claims.run_scrubber', category: 'billing', name: 'Execute Claim Scrubbing Engine', risk_level: 'standard' },
  { code: 'claims.apply_edits', category: 'billing', name: 'Apply Proposed Claim Edits', risk_level: 'sensitive' },
  { code: 'claims.override_error', category: 'billing', name: 'Override Claim Scrubbing Blocker', risk_level: 'critical' },
  { code: 'claims.approve_claim', category: 'billing', name: 'Approve & Release Clean Claim', risk_level: 'critical' },
  { code: 'claims.export_edi', category: 'billing', name: 'Generate & Export EDI 837P / 1500', risk_level: 'sensitive' },

  // Implants & Devices (Domains: finance / surgeries / reports)
  { code: 'implants.view_catalog', category: 'finance', name: 'View Implant Catalog', risk_level: 'standard' },
  { code: 'implants.manage_catalog', category: 'finance', name: 'Manage Global Implant Catalog', risk_level: 'sensitive' },
  { code: 'implants.view_contracts', category: 'finance', name: 'View Facility Vendor Contracts', risk_level: 'sensitive' },
  { code: 'implants.manage_contracts', category: 'finance', name: 'Manage Facility Vendor Contracts', risk_level: 'critical' },
  { code: 'implants.view_costs', category: 'finance', name: 'View Implant Acquisition Costs', risk_level: 'sensitive' },
  { code: 'implants.override_pricing', category: 'finance', name: 'Override Implant Pricing Tier', risk_level: 'critical' },
  { code: 'implants.manage_preference_cards', category: 'surgeries', name: 'Manage Surgeon Preference Cards', risk_level: 'standard' },
  { code: 'implants.log_usage', category: 'surgeries', name: 'Log Case Implant Usage', risk_level: 'standard' },
  { code: 'implants.approve_invoice', category: 'finance', name: 'Approve Implant Invoice Reconciliation', risk_level: 'sensitive' },
  { code: 'implants.view_variance', category: 'finance', name: 'View Implant Cost Variance Analytics', risk_level: 'standard' },
  { code: 'implants.export_reports', category: 'reports', name: 'Export Implant Intelligence Reports', risk_level: 'sensitive' },

  // Reports
  { code: 'reports.export_volume', category: 'reports', name: 'Export Case Volume', risk_level: 'standard' },
  { code: 'reports.export_margins', category: 'reports', name: 'Export Financial Data', risk_level: 'sensitive' },
  { code: 'reports.export_phi_unredacted', category: 'reports', name: 'Export Unredacted PHI Logs', risk_level: 'critical' },

  // AI Tools
  { code: 'ai.run_insights', category: 'ai', name: 'Run AI Operations Insights', risk_level: 'standard' },
  { code: 'ai.run_simulation', category: 'ai', name: 'Run Scheduling Simulation', risk_level: 'standard' },
  { code: 'ai.auto_schedule', category: 'ai', name: 'Auto-Commit Cases via Agent', risk_level: 'sensitive' },
  { code: 'ai.edit_instructions', category: 'ai', name: 'Edit AI System Instructions', risk_level: 'critical' },

  // Users
  { code: 'users.view', category: 'users', name: 'View User Directory', risk_level: 'standard' },
  { code: 'users.invite', category: 'users', name: 'Invite New Users', risk_level: 'sensitive' },
  { code: 'users.edit_roles', category: 'users', name: 'Assign Facility Roles', risk_level: 'sensitive' },
  { code: 'users.deactivate', category: 'users', name: 'Deactivate User Accounts', risk_level: 'sensitive' },

  // Roles
  { code: 'roles.view', category: 'roles', name: 'View Roles & Permissions', risk_level: 'standard' },
  { code: 'roles.create_custom', category: 'roles', name: 'Create Custom Roles', risk_level: 'sensitive' },
  { code: 'roles.edit_custom', category: 'roles', name: 'Edit Custom Roles', risk_level: 'sensitive' },
  { code: 'roles.delete_custom', category: 'roles', name: 'Delete Custom Roles', risk_level: 'sensitive' },

  // Tenancy
  { code: 'tenancy.edit_facility_config', category: 'tenancy', name: 'Edit Facility Settings', risk_level: 'sensitive' },
  { code: 'tenancy.toggle_mppr', category: 'tenancy', name: 'Toggle Facility MPPR', risk_level: 'sensitive' },
  { code: 'tenancy.provision_facility', category: 'tenancy', name: 'Provision New Facility', risk_level: 'critical' },

  // Audit
  { code: 'audit.view_clinical', category: 'audit', name: 'View Clinical Audit Trail', risk_level: 'standard' },
  { code: 'audit.view_financial', category: 'audit', name: 'View Financial Audit Trail', risk_level: 'sensitive' },
  { code: 'audit.view_security', category: 'audit', name: 'View Security Audit Logs', risk_level: 'critical' },

  // Commercial Reimbursement Engine (Phase 68)
  { code: 'reimbursement.calculation.view', category: 'billing', name: 'View Contract Calculation Ledger', risk_level: 'standard' },
  { code: 'reimbursement.explanation.view', category: 'billing', name: 'View Calculation Step Trace & Audit Logic', risk_level: 'standard' },
  { code: 'reimbursement.calculation.execute', category: 'billing', name: 'Execute Authoritative Reimbursement Engine', risk_level: 'standard' },
  { code: 'reimbursement.calculation.recalculate', category: 'billing', name: 'Execute Calculation Recalculation Sequence', risk_level: 'sensitive' },
  { code: 'reimbursement.calculation.approve', category: 'finance', name: 'Approve & Release Expected Reimbursement', risk_level: 'critical' },
  { code: 'reimbursement.snapshot.view', category: 'audit', name: 'View Cryptographic Calculation Ledger', risk_level: 'standard' },
  { code: 'reimbursement.margin.view', category: 'finance', name: 'View Case Direct Margin Breakdown', risk_level: 'sensitive' },
  { code: 'reimbursement.margin.aggregate.view', category: 'finance', name: 'View Facility & Surgeon Aggregate Margins', risk_level: 'sensitive' },
  { code: 'reimbursement.report.export', category: 'reports', name: 'Export Financial Reimbursement Datasets', risk_level: 'sensitive' },
  { code: 'reimbursement.config.manage', category: 'finance', name: 'Configure Facility Reimbursement Parameters', risk_level: 'critical' }
];

// Index catalog by permission code for backwards-compatible dictionary lookup
PERMISSIONS_CATALOG.forEach(p => {
  PERMISSIONS_CATALOG[p.code] = p;
});

export const rbacService = {
  /**
   * Returns canonical permissions catalog
   */
  getPermissionsCatalog() {
    return PERMISSIONS_CATALOG;
  },

  /**
   * Evaluates if active permissions include required permission code
   */
  hasPermission(activeUserPermissions, requiredPermission) {
    if (!activeUserPermissions || !Array.isArray(activeUserPermissions)) return false;
    if (activeUserPermissions.includes('*') || activeUserPermissions.includes('admin.*')) return true;
    return activeUserPermissions.includes(requiredPermission);
  },

  /**
   * Normalizes role string to canonical slug
   */
  normalizeRole(roleStr) {
    if (!roleStr) return 'viewer';
    const s = String(roleStr).trim().toLowerCase();
    switch (s) {
      case 'clinical_director': return 'clinical_manager';
      case 'billing_rcm': return 'biller';
      case 'finance':
      case 'financial_analyst': return 'cfo';
      case 'read_only': return 'viewer';
      case 'admin': return 'facility_admin';
      default: return s;
    }
  },

  /**
   * Synchronously returns default canonical permissions for a role slug
   */
  getPermissionsForRole(role) {
    const roleSlug = this.normalizeRole(role);

    if (roleSlug === 'super_admin') {
      return PERMISSIONS_CATALOG.map(p => p.code);
    }
    if (roleSlug === 'org_admin') {
      return PERMISSIONS_CATALOG.filter(p => p.code !== 'ai.edit_instructions').map(p => p.code);
    }
    if (roleSlug === 'facility_admin') {
      return PERMISSIONS_CATALOG.filter(p => !['tenancy.provision_facility', 'ai.edit_instructions'].includes(p.code)).map(p => p.code);
    }
    if (roleSlug === 'cfo') {
      return [
        'patients.view', 'surgeons.view', 'surgeons.edit',
        'surgeries.view', 'or.view', 'cpt.view', 'cpt.create', 'cpt.edit',
        'finance.view_margins', 'finance.manage_overtime', 'finance.approve_budgets',
        'billing.view_yield', 'billing.apply_mppr', 'billing.freeze_monthly',
        'billing.view_completeness', 'billing.override_blocker', 'billing.signoff_prebill',
        'claims.view_scrub', 'claims.run_scrubber', 'claims.apply_edits', 'claims.override_error', 'claims.approve_claim', 'claims.export_edi',
        'implants.view_catalog', 'implants.view_contracts', 'implants.manage_contracts',
        'implants.view_costs', 'implants.override_pricing', 'implants.approve_invoice',
        'implants.view_variance', 'implants.export_reports',
        'reports.export_volume', 'reports.export_margins',
        'ai.run_insights', 'roles.view', 'tenancy.toggle_mppr',
        'payer.view', 'payer.create', 'payer.edit', 'payer.activate', 'payer.deactivate', 'payer.archive', 'payer.manage_plans', 'payer.plan.manage', 'payer.configure_facility', 'payer.facility.enable', 'payer.manage_contracts', 'payer.contract.manage', 'payer.manage_coverages', 'payer.patient.coverage.view', 'payer.patient.coverage.edit', 'payer.import', 'payer.export', 'payer.edi.route',
        'payer.contract.view', 'payer.contract.terms.view', 'payer.contract.document.view', 'payer.contract.history.view', 'payer.contract.create', 'payer.contract.edit', 'payer.contract.scope.manage', 'payer.contract.terms.manage', 'payer.contract.document.upload', 'payer.contract.submit', 'payer.contract.approve', 'payer.contract.reject', 'payer.contract.activate', 'payer.contract.suspend', 'payer.contract.terminate', 'payer.contract.export',
        'audit.view_clinical', 'audit.view_financial',
        'reimbursement.calculation.view', 'reimbursement.explanation.view', 'reimbursement.calculation.execute',
        'reimbursement.calculation.recalculate', 'reimbursement.calculation.approve', 'reimbursement.snapshot.view',
        'reimbursement.margin.view', 'reimbursement.margin.aggregate.view', 'reimbursement.report.export', 'reimbursement.config.manage'
      ];
    }
    if (roleSlug === 'clinical_manager') {
      return [
        'patients.view', 'patients.view_phi', 'patients.create', 'patients.edit',
        'surgeons.view', 'surgeons.create', 'surgeons.edit',
        'surgeries.view', 'surgeries.schedule', 'surgeries.edit', 'surgeries.delete', 'surgeries.approve',
        'or.view', 'or.reserve_blocks', 'or.edit_allocations', 'or.release_blocks', 'or.approve_schedule',
        'cpt.view', 'coding.override_validation', 'finance.view_margins', 'reports.export_volume',
        'implants.view_catalog', 'implants.view_costs', 'implants.manage_preference_cards',
        'implants.log_usage', 'implants.view_variance',
        'ai.run_insights', 'ai.run_simulation', 'ai.auto_schedule',
        'users.view', 'roles.view', 'audit.view_clinical'
      ];
    }
    if (roleSlug === 'scheduler') {
      return [
        'patients.view', 'patients.view_phi', 'patients.create', 'patients.edit',
        'surgeons.view',
        'surgeries.view', 'surgeries.schedule', 'surgeries.edit', 'surgeries.delete',
        'or.view', 'or.reserve_blocks', 'or.edit_allocations', 'or.release_blocks',
        'cpt.view', 'reports.export_volume',
        'payer.view', 'payer.contract.view', 'payer.manage_coverages',
        'implants.view_catalog', 'implants.manage_preference_cards',
        'ai.run_insights', 'ai.run_simulation', 'ai.auto_schedule'
      ];
    }
    if (roleSlug === 'biller') {
      return [
        'patients.view', 'patients.view_phi', 'patients.edit',
        'surgeons.view', 'surgeries.view', 'surgeries.edit',
        'or.view', 'cpt.view', 'cpt.create', 'cpt.edit', 'cpt.delete',
        'coding.override_validation',
        'finance.view_margins', 'finance.manage_overtime',
        'billing.view_yield', 'billing.apply_mppr', 'billing.freeze_monthly',
        'billing.view_completeness', 'billing.override_blocker', 'billing.signoff_prebill',
        'claims.view_scrub', 'claims.run_scrubber', 'claims.apply_edits', 'claims.approve_claim', 'claims.export_edi',
        'implants.view_catalog', 'implants.view_costs', 'implants.log_usage',
        'implants.approve_invoice', 'implants.view_variance',
        'reports.export_volume', 'reports.export_margins',
        'ai.run_insights', 'audit.view_financial',
        'geographic.view_rates', 'geographic.view_facility_settings', 'geographic.edit_facility_assignment', 'geographic.audit_export',
        'device.view_offsets', 'device.view_categories', 'device.view_crosswalk', 'mppr.view_rules', 'mppr.view_calculations', 'device.view_margin_ledger', 'device.export_data', 'mppr.view_rules', 'mppr.view_calculations', 'mppr.audit_export',
        'payer.view', 'payer.manage_coverages', 'payer.manage_identifiers', 'payer.edi.route', 'payer.patient.coverage.edit',
        'payer.contract.view', 'payer.contract.terms.view', 'payer.contract.history.view', 'payer.contract.submit', 'payer.contract.export',
        'reimbursement.calculation.view', 'reimbursement.explanation.view', 'reimbursement.calculation.execute',
        'reimbursement.calculation.recalculate', 'reimbursement.snapshot.view', 'reimbursement.report.export'
      ];
    }
    if (roleSlug === 'coder') {
      return [
        'patients.view', 'patients.view_phi',
        'surgeons.view', 'surgeries.view', 'surgeries.edit',
        'cpt.view', 'cpt.create',
        'coding.assist', 'coding.review', 'coding.approve', 'coding.override_validation', 'coding.export',
        'billing.view_completeness',
        'claims.view_scrub', 'claims.run_scrubber', 'claims.apply_edits',
        'implants.view_catalog', 'implants.log_usage',
        'reports.export_volume', 'ai.run_insights',
        'geographic.view_rates', 'geographic.view_facility_settings',
        'device.view_offsets', 'device.view_categories', 'device.view_crosswalk',
        'payer.view', 'payer.contract.view',
        'reimbursement.calculation.view', 'reimbursement.explanation.view'
      ];
    }
    if (roleSlug === 'surgeon') {
      return [
        'patients.view', 'patients.view_phi', 'patients.create', 'patients.edit',
        'surgeons.view', 'surgeons.edit',
        'surgeries.view', 'surgeries.schedule', 'surgeries.edit',
        'or.view', 'cpt.view',
        'claims.view_scrub',
        'finance.view_margins',
        'implants.view_catalog', 'implants.manage_preference_cards', 'implants.view_variance',
        'reports.export_volume',
        'ai.run_insights', 'ai.run_simulation', 'ai.auto_schedule',
        'reimbursement.calculation.view', 'reimbursement.margin.view'
      ];
    }
    // Default viewer
    return ['surgeries.view', 'or.view', 'cpt.view', 'implants.view_catalog', 'ai.run_insights'];
  },

  /**
   * Gets list of permissions for a user or role options in a facility.
   * If invoked with an options object specifying { role } or { roles: [...] },
   * resolves permissions synchronously for fast evaluation.
   */
  getPermissionsForUser(facilityOrOptions) {
    if (facilityOrOptions && typeof facilityOrOptions === 'object') {
      if (facilityOrOptions.role) {
        return this.getPermissionsForRole(facilityOrOptions.role);
      }
      if (Array.isArray(facilityOrOptions.roles) && facilityOrOptions.roles.length > 0) {
        return this.getPermissionsForRole(facilityOrOptions.roles[0]);
      }
    }
    return this._fetchPermissionsForUser(facilityOrOptions);
  },

  async _fetchPermissionsForUser(facilityId) {
    const activeFac = facilityId || db.getActiveFacility()?.id;
    let liveRpcFailed = false;
    try {
      // 1. Try server-side RPC if Migration 002 is applied
      const { data, error } = await supabase.rpc('get_auth_user_permissions', {
        p_facility_id: activeFac || null
      });

      if (!error && Array.isArray(data) && data.length > 0) {
        return data;
      }
      if (error) liveRpcFailed = true;
    } catch {
      liveRpcFailed = true;
    }

    // 2. Client-side fallback. UI-only: the database (RLS + SECURITY DEFINER guards, migration 176)
    //    is the security boundary. When a live backend is configured but the permission RPC fails,
    //    degrade to read-only rather than trusting a locally cached (localStorage) role.
    const session = db.getSession();
    const liveBackend = typeof db.isLiveMode === 'function' ? db.isLiveMode() : Boolean(import.meta.env?.VITE_SUPABASE_URL);
    if (liveRpcFailed && liveBackend) {
      return this.getPermissionsForRole('viewer');
    }
    return this.getPermissionsForRole(session?.role);
  },

  /**
   * Returns list of roles that the current actor role is authorized to assign
   */
  getAssignableRoles(actorRole) {
    const r = this.normalizeRole(actorRole);
    if (r === 'super_admin') {
      // Super Admin can assign all operational and administrative roles except creating a second super_admin
      return CANONICAL_ROLES.filter(role => role.slug !== 'super_admin');
    }
    if (r === 'org_admin') {
      return CANONICAL_ROLES.filter(role => !['super_admin', 'org_admin'].includes(role.slug));
    }
    if (r === 'facility_admin') {
      // Facility Admin cannot grant super_admin, org_admin, or facility_admin
      return CANONICAL_ROLES.filter(role => !['super_admin', 'org_admin', 'facility_admin'].includes(role.slug));
    }
    return [];
  },

  /**
   * Lists users and their memberships for a facility
   */
  async listUsers(facilityId) {
    await db.ensureAuthSession();
    const activeFac = facilityId || db.getActiveFacility()?.id;
    try {
      const { data, error } = await supabase
        .from('facility_memberships')
        .select('id, user_id, role, role_id, is_active, title, department, created_at, facilities(id, name, status)')
        .eq('facility_id', activeFac)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('listUsers query fallback:', err);
      return [];
    }
  },

  /**
   * Lists users across all facilities (Super Admin / Global Directory)
   */
  async listAllUsers(filters = {}) {
    await db.ensureAuthSession();
    try {
      let query = supabase
        .from('facility_memberships')
        .select('id, user_id, role, role_id, is_active, title, department, created_at, facility_id, facilities(id, name, status)')
        .order('created_at', { ascending: false });

      if (filters.facility_id && filters.facility_id !== 'all') {
        query = query.eq('facility_id', filters.facility_id);
      }
      if (filters.role && filters.role !== 'all') {
        query = query.eq('role', filters.role);
      }
      if (filters.status && filters.status !== 'all') {
        query = query.eq('is_active', filters.status === 'active');
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('listAllUsers query fallback:', err);
      return [];
    }
  },

  /**
   * Invites or registers new user and assigns facility membership (without cleartext passwords)
   */
  async inviteUser({ email, name: _name, role, facilityId, department, title }) {
    const activeFac = facilityId || db.getActiveFacility()?.id;
    if (!activeFac) throw new Error('Cannot invite user without active facility context.');
    if (!email || !email.includes('@')) throw new Error('Valid email address required.');

    const canonicalRole = this.normalizeRole(role);

    // Call Supabase GoTrue invite or create membership row securely
    const { data, error } = await supabase
      .from('facility_memberships')
      .insert([{
        facility_id: activeFac,
        user_id: (await supabase.auth.getUser())?.data?.user?.id || '00000000-0000-0000-0000-000000000000',
        role: canonicalRole,
        department: department || 'General',
        title: title || 'Staff Member',
        is_active: true
      }])
      .select();

    if (error) throw error;
    return data?.[0] || null;
  },

  /**
   * Updates an existing user membership
   */
  async updateMembership(membershipId, updates) {
    const { data, error } = await supabase
      .from('facility_memberships')
      .update({
        ...updates,
        updated_at: new Date().toISOString()
      })
      .eq('id', membershipId)
      .select();

    if (error) throw error;
    return data?.[0] || null;
  },

  /**
   * Reassigns user from one facility to another (Super Admin only)
   */
  async reassignUserFacility({ userId, fromFacilityId, toFacilityId, newRole, department, title }) {
    try {
      const { data, error } = await supabase.rpc('fn_admin_reassign_user_facility', {
        p_user_id: userId,
        p_from_facility_id: fromFacilityId,
        p_to_facility_id: toFacilityId,
        p_new_role: newRole || null,
        p_department: department || null,
        p_title: title || null
      });
      if (error) throw error;
      return data;
    } catch (rpcErr) {
      console.warn('fn_admin_reassign_user_facility RPC fallback:', rpcErr?.message);
      // Fallback: archive old membership and activate target
      await supabase
        .from('facility_memberships')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('facility_id', fromFacilityId);

      const { data, error } = await supabase
        .from('facility_memberships')
        .upsert([{
          facility_id: toFacilityId,
          user_id: userId,
          role: newRole || 'viewer',
          department: department || 'General',
          title: title || 'Staff Member',
          is_active: true
        }], { onConflict: 'facility_id,user_id' })
        .select()
        .single();

      if (error) throw error;
      return data;
    }
  },

  /**
   * Toggles active status of a user membership with server-side safety checks
   */
  async toggleUserActive(membershipId, isActive) {
    try {
      const { data, error } = await supabase.rpc('fn_admin_toggle_user_active', {
        p_membership_id: membershipId,
        p_is_active: isActive
      });
      if (error) throw error;
      return data;
    } catch (rpcErr) {
      console.warn('fn_admin_toggle_user_active RPC fallback:', rpcErr?.message);
      return this.updateMembership(membershipId, { is_active: isActive });
    }
  },

  /**
   * Deactivates a user with Last Admin check
   */
  async deactivateUser(membershipId, _facilityId) {
    return this.toggleUserActive(membershipId, false);
  },

  /**
   * Lists all available roles (built-in system and tenant custom roles)
   */
  async listRoles(facilityId) {
    const activeFac = facilityId || db.getActiveFacility()?.id;
    try {
      const { data, error } = await supabase
        .from('roles')
        .select('*')
        .or(`facility_id.is.null,facility_id.eq.${activeFac}`)
        .order('created_at', { ascending: true });

      if (!error && data && data.length > 0) return data;
    } catch {
      // Fallback
    }
    return CANONICAL_ROLES;
  },

  /**
   * Lists permissions catalog
   */
  async listPermissions() {
    try {
      const { data, error } = await supabase
        .from('permissions')
        .select('*')
        .order('category', { ascending: true });

      if (!error && data && data.length > 0) return data;
    } catch {
      // Fallback
    }
    return PERMISSIONS_CATALOG;
  },

  /**
   * Creates a custom role
   */
  async createCustomRole({ name, description, facilityId, permissionCodes = [] }) {
    const activeFac = facilityId || db.getActiveFacility()?.id;
    if (!activeFac) throw new Error('Cannot create custom role without facility context.');
    if (!name || !name.trim()) throw new Error('Role name is required.');

    const slug = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');

    const { data: roleData, error: roleError } = await supabase
      .from('roles')
      .insert([{
        facility_id: activeFac,
        name: name.trim(),
        slug,
        description: description || '',
        is_system: false,
        is_active: true
      }])
      .select()
      .single();

    if (roleError) throw roleError;

    // Bind permissions if provided
    if (permissionCodes.length > 0 && roleData) {
      const { data: perms } = await supabase
        .from('permissions')
        .select('id, code')
        .in('code', permissionCodes);

      if (perms && perms.length > 0) {
        const rows = perms.map(p => ({
          role_id: roleData.id,
          permission_id: p.id
        }));
        await supabase.from('role_permissions').insert(rows);
      }
    }

    return roleData;
  }
};
