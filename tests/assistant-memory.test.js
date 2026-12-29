import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SIS_EXTRACTION_PLAYBOOKS,
  getAssistantMemories,
  saveAssistantMemory,
  deleteAssistantMemory,
  resetAssistantMemoryDefaults,
  buildAssistantMemoryContextBlock
} from '../src/services/assistantMemoryService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool
} from '../src/services/assistantControlRegistry.js';

describe('Assistant SHA Persistent Zero-PHI Procedural Memory', () => {
  it('auto-seeds all 6 SIS Surgery & Block Extraction Playbooks on first access', () => {
    const fac = `fac-seed-${Date.now()}`;
    const memories = getAssistantMemories(fac);
    assert.equal(memories.length, DEFAULT_SIS_EXTRACTION_PLAYBOOKS.length);
    assert.equal(memories.length, 6);
    const keys = memories.map((m) => m.memoryKey);
    assert.ok(keys.includes('sis_coding_op_note'));
    assert.ok(keys.includes('sis_case_details'));
    assert.ok(keys.includes('sis_inventory_implants_supplies_meds'));
    assert.ok(keys.includes('sis_patient_ledger_financials'));
    assert.ok(keys.includes('sis_block_schedule_sync'));
    assert.ok(keys.includes('sis_navigation_routing'));
    assert.equal(memories.every((m) => m.category === 'sis_extraction'), true);
  });

  it('saves, updates by memoryKey, searches, deletes, and restores defaults cleanly', () => {
    const fac = `fac-crud-${Date.now()}`;
    getAssistantMemories(fac);

    // Save custom workflow
    const s1 = saveAssistantMemory(fac, {
      memoryKey: 'custom_pref_cards',
      title: 'Check Preference Cards',
      category: 'workflow',
      steps: ['Open Surgeon Preference Cards', 'Compare trays against implants'],
      tags: ['preference', 'trays']
    });
    assert.equal(s1.ok, true);
    assert.equal(s1.totalCount, 7);

    // Update same memoryKey without duplicating
    const s2 = saveAssistantMemory(fac, {
      memoryKey: 'custom_pref_cards',
      title: 'Check Preference Cards v2',
      category: 'facility_rule',
      steps: ['Open Preference Cards', 'Verify vendor SKU', 'Flag missing cost']
    });
    assert.equal(s2.ok, true);
    assert.equal(s2.totalCount, 7);
    assert.equal(s2.memory.title, 'Check Preference Cards v2');
    assert.equal(s2.memory.steps.length, 3);

    // Search
    const found = getAssistantMemories(fac, { query: 'implants medications' });
    assert.ok(found.some((m) => m.memoryKey === 'sis_inventory_implants_supplies_meds'));

    // Delete a built-in playbook and verify it stays deleted until reset
    const delBuiltIn = deleteAssistantMemory(fac, 'sis_coding_op_note');
    assert.equal(delBuiltIn.ok, true);
    assert.equal(getAssistantMemories(fac).some((m) => m.memoryKey === 'sis_coding_op_note'), false);

    // Restore defaults brings back built-in while keeping custom entry
    const restored = resetAssistantMemoryDefaults(fac);
    assert.equal(restored.ok, true);
    const keysAfter = restored.memories.map((m) => m.memoryKey);
    assert.ok(keysAfter.includes('sis_coding_op_note'));
    assert.ok(keysAfter.includes('custom_pref_cards'));
  });

  it('strictly scrubs PHI before storing or building context block', () => {
    const fac = `fac-phi-${Date.now()}`;
    const res = saveAssistantMemory(fac, {
      title: 'Contact jane.doe@example.com for billing check',
      category: 'workflow',
      steps: [
        'Verify MRN: 987654 and DOB: 01/02/1980 stay local only',
        'Do not email SSN 123-45-6789 or phone 239-555-0199'
      ],
      notes: 'Keep patient info safe.'
    });
    assert.equal(res.ok, true);
    const json = JSON.stringify(res.memory);
    assert.ok(!json.includes('jane.doe@example.com'));
    assert.ok(!json.includes('987654'));
    assert.ok(!json.includes('123-45-6789'));
    assert.ok(!json.includes('239-555-0199'));

    const ctxBlock = buildAssistantMemoryContextBlock(fac, { query: 'op note coding' });
    assert.ok(ctxBlock.includes('SIS Coding Tab & Op Note Extraction'));
    assert.ok(!ctxBlock.includes('jane.doe@example.com'));
    assert.ok(!ctxBlock.includes('987654'));
    assert.ok(!ctxBlock.includes('123-45-6789'));
    assert.ok(!ctxBlock.includes('239-555-0199'));
  });

  it('registers tools #19 & #20 and enforces RBAC in executeAssistantControlTool', async () => {
    const names = ASSISTANT_CONTROL_TOOL_DECLARATIONS.map((d) => d.name);
    assert.ok(names.includes('save_assistant_memory'));
    assert.ok(names.includes('manage_assistant_memory'));

    const fac = `fac-rbac-${Date.now()}`;
    const audits = [];
    const bridge = {
      getAppViewState: () => ({ facilityId: fac }),
      logSisAuditEvent: async (evt) => { audits.push(evt); }
    };

    // Viewer can list/search but cannot save/delete/reset
    const viewerList = await executeAssistantControlTool(
      'manage_assistant_memory',
      { action: 'list' },
      bridge,
      { userRole: 'viewer', facilityId: fac }
    );
    assert.equal(viewerList.ok, true);
    assert.equal(viewerList.data.count, 6);

    const viewerSave = await executeAssistantControlTool(
      'save_assistant_memory',
      { title: 'Should Fail', steps: ['Step 1'] },
      bridge,
      { userRole: 'viewer', facilityId: fac }
    );
    assert.equal(viewerSave.ok, false);

    const viewerDelete = await executeAssistantControlTool(
      'manage_assistant_memory',
      { action: 'delete', memoryId: 'sis_coding_op_note' },
      bridge,
      { userRole: 'viewer', facilityId: fac }
    );
    assert.equal(viewerDelete.ok, false);

    // Facility admin can save, search, delete, and restore
    const adminSave = await executeAssistantControlTool(
      'save_assistant_memory',
      {
        title: 'Anesthesia Sign-Off Check',
        category: 'sis_extraction',
        steps: ['Open Case Details', 'Verify Anesthesia Type']
      },
      bridge,
      { userRole: 'facility_admin', facilityId: fac }
    );
    assert.equal(adminSave.ok, true);
    assert.equal(adminSave.actionBadge, 'Memory Saved');
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'ASSISTANT_SAVE_MEMORY');
  });
});
