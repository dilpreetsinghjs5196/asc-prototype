import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NOTIFICATION_CATEGORIES,
  buildLiveSystemNotifications,
  filterNotifications,
  countUnreadNotifications
} from '../src/services/notificationCenterService.js';
import { collectSidebarMenuEntries, filterSidebarMenuEntries } from '../src/utils/sidebarMenuSearchUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Notification Center Service & Left Sidebar Menu Search', () => {
  it('buildLiveSystemNotifications surfaces pre-bill, denied, 835 awaiting, patient AR, data anomalies, and sync alerts', () => {
    const sampleSurgeries = [
      {
        id: 101,
        date: '2026-12-01',
        status: 'Completed',
        cpt_codes: '29881',
        patient_mrn: '1001',
        expected_reimbursement: 4500,
        claim_status: 'READY_TO_BILL'
      },
      {
        id: 102,
        date: '2026-12-02',
        status: 'Completed',
        cpt_codes: '27447',
        patient_mrn: '1002',
        primary_payer_id: 'p-bcbs',
        payers: { id: 'p-bcbs', name: 'Florida Blue' },
        expected_reimbursement: 5200,
        claim_status: 'DENIED',
        carc_codes: 'CO-50'
      },
      {
        id: 103,
        date: '2026-12-03',
        status: 'Billed',
        cpt_codes: '29827',
        patient_mrn: '1003',
        primary_payer_id: 'p-aetna',
        payers: { id: 'p-aetna', name: 'Aetna' },
        billed_amount: 9000,
        expected_reimbursement: 4800,
        claim_status: 'PARTIALLY_PAID',
        insurance_paid: 3000,
        insurance_pending: 1200,
        patient_balance: 350
      },
      {
        id: 104,
        date: '2026-12-04',
        status: 'Completed',
        cpt_codes: '28296',
        patient_mrn: '1004',
        primary_payer_id: 'p-med',
        payers: { id: 'p-med', name: 'Medicare' },
        billed_amount: 3000,
        write_off: 7500,
        claim_status: 'SUBMITTED'
      },
      {
        id: 105,
        date: '2026-12-05',
        status: 'Cancelled',
        cpt_codes: '29881',
        patient_mrn: '1005'
      }
    ];

    const list = buildLiveSystemNotifications({
      surgeries: sampleSurgeries,
      facility: { id: 'fac-1', name: 'Naples Surgery Center' },
      lastSyncReceipt: { inserted: 1, updated: 2, provenanceSeal: 'seal-abc-123' }
    });

    const ids = new Set(list.map((n) => n.id));
    assert.equal(ids.has('claims-denied-queue'), true);
    assert.equal(ids.has('claims-ready-to-bill'), true);
    assert.equal(ids.has('era-835-awaiting-remit'), true);
    assert.equal(ids.has('patient-ar-outstanding'), true);
    assert.equal(ids.has('dq-writeoff-exceeds-gross'), true);
    assert.equal(ids.has('dq-missing-primary-payer'), true);
    assert.equal(ids.has('ops-cancelled-backfill'), true);
    assert.equal(list.some((n) => n.id.startsWith('sis-sync-')), true);
  });

  it('buildLiveSystemNotifications flags pending Migration 174 when cases lack synced billing columns', () => {
    const legacyCases = [
      { id: 1, status: 'Scheduled', cpt_codes: '29881', expected_reimbursement: 2500 }
    ];
    const list = buildLiveSystemNotifications({
      surgeries: legacyCases,
      facility: { id: 'fac-2', name: 'Naples Surgery Center' }
    });
    assert.equal(list.some((n) => n.id === 'schema-174-pending-fac-2'), true);

    const claimsOnly = filterNotifications(list, NOTIFICATION_CATEGORIES.BILLING_AR, new Set());
    assert.equal(claimsOnly.every((n) => n.category === NOTIFICATION_CATEGORIES.BILLING_AR), true);

    const unread = countUnreadNotifications(list, new Set(['schema-174-pending-fac-2']), new Set());
    assert.equal(unread, list.length - 1);
  });

  it('collectSidebarMenuEntries extracts section headings and active menu items in order', () => {
    const mockNodes = [
      {
        classList: { contains: (c) => c === 'sidebar-section-header' },
        textContent: '🏠 Dashboard'
      },
      {
        classList: { contains: (c) => c === 'menu-item' || c === 'active' },
        textContent: 'Executive Dashboard'
      },
      {
        classList: { contains: (c) => c === 'sidebar-section-header' },
        textContent: '💳 Revenue Cycle'
      },
      {
        classList: { contains: (c) => c === 'menu-item' },
        textContent: '835 Remittance & Adjudication'
      }
    ];
    const mockNav = { querySelectorAll: () => mockNodes };

    const entries = collectSidebarMenuEntries(mockNav);
    assert.equal(entries.length, 2);
    assert.equal(entries[0].label, 'Executive Dashboard');
    assert.equal(entries[0].section, 'Dashboard');
    assert.equal(entries[0].isActive, true);
    assert.equal(entries[1].label, '835 Remittance & Adjudication');
    assert.equal(entries[1].section, 'Revenue Cycle');
    assert.equal(entries[1].isActive, false);

    const byLabel = filterSidebarMenuEntries(entries, '835 remit');
    assert.equal(byLabel.length, 1);
    assert.equal(byLabel[0].label, '835 Remittance & Adjudication');

    const bySection = filterSidebarMenuEntries(entries, 'revenue cycle');
    assert.equal(bySection.length, 1);
    assert.equal(bySection[0].section, 'Revenue Cycle');
  });

  it('NotificationCenter and SidebarMenuSearch maintain Zero-Purple compliance', () => {
    const files = [
      'src/services/notificationCenterService.js',
      'src/components/NotificationCenter.jsx',
      'src/components/NotificationCenter.css',
      'src/components/SidebarMenuSearch.jsx'
    ];
    const purple = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\bpurple\b|\bindigo\b|\bviolet\b|\bmagenta\b|\bfuchsia\b/i;
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.equal(purple.test(src), false, `Purple token detected in ${f}`);
    }
  });
});
