import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSurgeonPattern,
  evaluateCaseAgainstPattern,
  findUnprivilegedCodes,
  suggestDurationFromPattern
} from '../src/services/surgeonPatternService.js';
import { createSurgeonScheduleAgent, scanSurgeonSchedule } from '../src/agents/surgeon/SurgeonScheduleAgent.js';
import { createRealtimeAgentController } from '../src/services/realtimeAgentRunner.js';
import { executeORTimeTask } from '../src/agents/orTime/ORTimeAgent.js';

const TODAY = '2026-12-15'; // Tuesday
const surgeon = { id: 7, firstname: 'Ana', lastname: 'Reyes' };

// Twelve past Tuesdays, two morning cases each.
const history = Array.from({ length: 12 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 11, 8 - i * 7)).toISOString().slice(0, 10);
  return ['07:30:00', '09:30:00'].map((start_time, j) => ({
    id: i * 2 + j + 1, surgeon_id: 7, date, start_time, status: 'Completed',
    cpt_codes: '29881', duration_minutes: 60, actual_duration_minutes: 80 + i
  }));
}).flat();
const upcoming = (over = {}) => ({
  id: 900, surgeon_id: 7, date: '2026-12-22', start_time: '08:00:00', status: 'Scheduled',
  cpt_codes: '29881', patients: { firstname: 'Secret', lastname: 'Patient' }, ...over
});
const scan = (c, extra = {}) =>
  scanSurgeonSchedule({ surgeries: [...history, c], surgeons: [surgeon], today: TODAY, ...extra });
const typesFor = (surgery, extra = {}) => evaluateCaseAgainstPattern({
  surgery, pattern: buildSurgeonPattern({ surgeon, surgeries: history, asOfDate: TODAY }), casesThatDay: 1, ...extra
}).map((f) => f.type);

describe('surgeon pattern', () => {
  test('learns hours, days, volume and text CPT codes', () => {
    const p = buildSurgeonPattern({ surgeon, surgeries: [...history, upcoming()], asOfDate: TODAY });
    assert.equal(p.caseCount, 24);
    assert.equal(p.morningShare, 1);
    assert.deepEqual(p.usualDays, ['Tuesday']);
    assert.equal(p.avgCasesPerDay, 2);
    assert.deepEqual(p.procedures[0], { code: '29881', cases: 24, timedCases: 24, medianMinutes: 86 });
  });

  test('matches by name in either order only when ids are absent', () => {
    const named = history.map((s) => ({ ...s, surgeon_id: null, doctor_name: 'Dr. Reyes Ana' }));
    assert.equal(buildSurgeonPattern({ surgeon, surgeries: named, asOfDate: TODAY }).caseCount, 24);
    const other = history.map((s) => ({ ...s, surgeon_id: 8, doctor_name: 'Dr. Reyes Ana' }));
    assert.equal(buildSurgeonPattern({ surgeon, surgeries: other, asOfDate: TODAY }).caseCount, 0);
  });

  test('usual case is quiet; afternoon, odd day, new CPT and heavy day are flagged', () => {
    assert.deepEqual(typesFor(upcoming()), []);
    assert.deepEqual(typesFor(upcoming({ start_time: '14:00' })), ['UNUSUAL_TIME']);
    assert.deepEqual(typesFor(upcoming({ date: '2026-12-24' })), ['UNUSUAL_DAY']);
    assert.deepEqual(typesFor(upcoming({ cpt_codes: ['27447'] })), ['NEW_PROCEDURE']);
    assert.deepEqual(typesFor(upcoming(), { casesThatDay: 3 }), ['HEAVY_DAY']);
  });

  test('a surgeon with too little history raises no pattern flags', () => {
    const pattern = buildSurgeonPattern({ surgeon, surgeries: history.slice(0, 9), asOfDate: TODAY });
    assert.deepEqual(evaluateCaseAgainstPattern({ surgery: upcoming({ start_time: '14:00' }), pattern }), []);
  });

  test('privileges: unknown is not judged, expired and revoked do not count', () => {
    const grant = (over) => ({ privilege_status: 'Active', cpt_codes: { code: '29881' }, ...over });
    const check = (privileges) => findUnprivilegedCodes({ codes: ['29881'], privileges, date: TODAY });
    assert.deepEqual(check(null), []);
    assert.deepEqual(check([]), []);
    assert.deepEqual(check([grant()]), []);
    assert.deepEqual(check([grant({ expiration_date: '2026-01-01' })]), ['29881']);
    assert.deepEqual(check([grant({ privilege_status: 'Revoked' })]), ['29881']);
    assert.deepEqual(check([{ privilege_status: 'Active', procedure_group: 'Knee' }]), []);
  });

  test('duration uses completed cases of the exact procedure set', () => {
    const p = buildSurgeonPattern({ surgeon, surgeries: history, asOfDate: TODAY });
    assert.deepEqual(suggestDurationFromPattern(p, ['29881']), { minutes: 86, sampleSize: 24 });
    assert.equal(suggestDurationFromPattern(p, ['29881', '27447']), null);
    assert.equal(suggestDurationFromPattern(p, []), null);
  });

  test('OR time agent prefers surgeon history over the catalog time', async () => {
    const ctx = { surgeries: history, surgeons: [surgeon], cptCodes: [{ code: '29881', average_duration: 45 }] };
    const own = await executeORTimeTask({ surgeon: 7, cptCode: '29881' }, ctx);
    assert.equal(own.result.predictedDurationMinutes, 86);
    const none = await executeORTimeTask({ surgeon: 7, cptCode: '29881' }, { ...ctx, surgeries: [] });
    assert.equal(none.result.predictedDurationMinutes, 45);
    assert.equal(none.result.basis, 'CPT catalog average_duration');
  });
});

describe('surgeon schedule agent', () => {
  test('alert names the surgeon, never the patient', () => {
    const [alert] = scan(upcoming({ start_time: '14:00' }));
    assert.equal(alert.severity, 'warning');
    assert.match(alert.title, /Dr\. Ana Reyes, 2026-12-22/);
    assert.match(alert.message, /14:00.*usual morning hours/);
    assert.doesNotMatch(JSON.stringify(alert), /Secret|Patient/);
  });

  test('skips cancelled and past cases; a new problem gets a new id', () => {
    assert.deepEqual(scan(upcoming({ start_time: '14:00', status: 'Cancelled' })), []);
    assert.deepEqual(scan(upcoming({ start_time: '14:00', date: '2026-12-14' })), []);
    assert.notEqual(scan(upcoming({ start_time: '14:00' }))[0].id, scan(upcoming({ start_time: '16:00' }))[0].id);
  });

  const makeAgent = (options = {}) => {
    const emitted = [];
    const agent = createSurgeonScheduleAgent({
      onAlerts: (a) => emitted.push(a), getToday: () => TODAY, debounceMs: 100000, ...options
    });
    agent.setData({ surgeries: [...history, upcoming()], surgeons: [surgeon] });
    return { agent, emitted };
  };

  test('realtime move raises an alert and moving back clears it', () => {
    const { agent } = makeAgent();
    assert.deepEqual(agent.scan(), []);
    agent.handleEvent({ table: 'surgeries', eventType: 'UPDATE', new: { id: 900, start_time: '14:00:00' } });
    assert.match(agent.scan()[0].message, /Moved from 08:00/);
    agent.handleEvent({ table: 'surgeries', eventType: 'UPDATE', new: { id: 900, start_time: '08:00:00' } });
    assert.deepEqual(agent.scan(), []);
    agent.dispose();
  });

  test('timer refresh finds a change without realtime, and a failed read keeps alerts', async () => {
    let fail = false;
    const { agent, emitted } = makeAgent({
      fetchUpcoming: async () => {
        if (fail) throw new Error('offline');
        return [upcoming({ start_time: '14:00' })];
      },
      fetchPrivileges: async () => null
    });
    await agent.refresh();
    assert.equal(emitted.at(-1).length, 1);
    fail = true;
    await agent.refresh();
    assert.equal(agent.scan().length, 1);
    agent.dispose();
    assert.deepEqual(agent.scan(), []);
  });

  test('deleted case clears its alert', () => {
    const { agent } = makeAgent();
    agent.handleEvent({ table: 'surgeries', eventType: 'UPDATE', new: { id: 900, start_time: '14:00' } });
    assert.equal(agent.scan().length, 1);
    agent.handleEvent({ table: 'surgeries', eventType: 'DELETE', old: { id: 900 } });
    assert.deepEqual(agent.scan(), []);
    agent.dispose();
  });

  test('realtime controller no longer drops a reschedule as a duplicate', () => {
    const c = createRealtimeAgentController({ debounceMs: 100000 });
    const ev = (start_time) => ({ table: 'surgeries', eventType: 'UPDATE', new: { id: 1, status: 'Scheduled', start_time } });
    assert.equal(c.enqueueEvent(ev('08:00')), true);
    assert.equal(c.enqueueEvent(ev('08:00')), false);
    assert.equal(c.enqueueEvent(ev('14:00')), true);
    c.dispose();
  });
});
