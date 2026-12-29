import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findBlockScheduleWarnings,
  isOpenTimeBlock,
  surgeonHasBlockOnDate,
  surgeonHoldsAnyBlock
} from '../src/utils/blockScheduleGuard.js';
import { buildLiveOrAndBlockUtilization } from '../src/services/liveCaseLogAnalyticsService.js';

const surgeon = { id: 7, name: 'Dr. Smith John', firstname: 'John', lastname: 'Smith' };
const blocks = [
  { date: '2026-12-15', room_name: 'OR 1', provider_name: 'Dr. Smith John', surgeon_id: 7, start_time: '07:00:00', end_time: '15:00:00' },
  { date: '2026-12-16', room_name: 'OR 2', provider_name: 'Dr. Lee Ann', surgeon_id: 9, start_time: '07:00:00', end_time: '12:00:00' }
];

describe('Block schedule guard', () => {
  it('no warning when surgeon books inside own block', () => {
    const w = findBlockScheduleWarnings({ blocks, date: '2026-12-15', startTime: '08:00', durationMinutes: 60, surgeon, roomLabel: 'OR 1' });
    assert.deepEqual(w, []);
  });

  it('warns OUT_OF_BLOCK when surgeon has no block that day', () => {
    const w = findBlockScheduleWarnings({ blocks, date: '2026-12-17', startTime: '08:00', surgeon, roomLabel: 'OR 3' });
    assert.deepEqual(w.map(x => x.type), ['OUT_OF_BLOCK']);
  });

  it('respects surgeonHasBlock from recurring templates', () => {
    const w = findBlockScheduleWarnings({ blocks, date: '2026-12-17', startTime: '08:00', surgeon, surgeonHasBlock: true, roomLabel: 'OR 3' });
    assert.deepEqual(w, []);
  });

  it('warns OTHER_SURGEON_BLOCK when room/time overlaps another surgeon block', () => {
    const w = findBlockScheduleWarnings({ blocks, date: '2026-12-16', startTime: '10:00', durationMinutes: 90, surgeon, roomLabel: 'OR 2' });
    assert.deepEqual(w.map(x => x.type).sort(), ['OTHER_SURGEON_BLOCK', 'OUT_OF_BLOCK']);
  });

  it('no room warning when outside the other block window or in a different room', () => {
    const after = findBlockScheduleWarnings({ blocks, date: '2026-12-16', startTime: '12:30', surgeon, surgeonHasBlock: true, roomLabel: 'OR 2' });
    const otherRoom = findBlockScheduleWarnings({ blocks, date: '2026-12-16', startTime: '10:00', surgeon, surgeonHasBlock: true, roomLabel: 'OR 4' });
    assert.deepEqual(after, []);
    assert.deepEqual(otherRoom, []);
  });

  it('skips OUT_OF_BLOCK warning for open-pool (non-block) surgeons but still warns on other surgeon block overlap', () => {
    const openPoolSurgeon = { id: 42, name: 'Dr. Rivera Elena', firstname: 'Elena', lastname: 'Rivera' };
    const freeRoom = findBlockScheduleWarnings({
      blocks,
      date: '2026-12-17',
      startTime: '08:00',
      durationMinutes: 60,
      surgeon: openPoolSurgeon,
      surgeonHasBlock: false,
      isBlockHolder: false,
      roomLabel: 'OR 3'
    });
    assert.deepEqual(freeRoom, []);

    const overlapping = findBlockScheduleWarnings({
      blocks,
      date: '2026-12-16',
      startTime: '09:00',
      durationMinutes: 60,
      surgeon: openPoolSurgeon,
      surgeonHasBlock: false,
      isBlockHolder: false,
      roomLabel: 'OR 2'
    });
    assert.deepEqual(overlapping.map(x => x.type), ['OTHER_SURGEON_BLOCK']);
  });

  it('never treats OPEN_TIME blocks as OTHER_SURGEON_BLOCK', () => {
    const openPoolSurgeon = { id: 42, name: 'Dr. Rivera Elena', firstname: 'Elena', lastname: 'Rivera' };
    const blocksWithOpen = [
      ...blocks,
      { date: '2026-12-18', room_name: 'OR 1', provider_name: 'Open Time', surgeon_id: null, start_time: '07:00:00', end_time: '15:00:00' },
      { date: '2026-12-18', room_name: 'OR 2', owner_type: 'OPEN_TIME', provider_name: 'Released Pool', start_time: '07:00:00', end_time: '15:00:00' }
    ];
    assert.equal(isOpenTimeBlock(blocksWithOpen[2]), true);
    assert.equal(isOpenTimeBlock(blocksWithOpen[3]), true);
    assert.equal(isOpenTimeBlock(blocksWithOpen[0]), false);

    const w = findBlockScheduleWarnings({
      blocks: blocksWithOpen,
      date: '2026-12-18',
      startTime: '08:00',
      surgeon: openPoolSurgeon,
      surgeonHasBlock: false,
      isBlockHolder: false,
      roomLabel: 'OR 1'
    });
    assert.deepEqual(w, []);
  });

  it('matches surgeon_id, case-insensitive names, and Every Week recurring templates', () => {
    const weeklySurgeon = {
      id: 11,
      name: 'Dr. Gomez Maria',
      firstname: 'Maria',
      lastname: 'Gomez',
      block_templates: [{ week: 'Every Week', day: 'Wednesday', room: 'OR 3', startTime: '07:00', endTime: '15:00' }]
    };
    const openPoolSurgeon = { id: 42, name: 'Dr. Rivera Elena', firstname: 'Elena', lastname: 'Rivera', block_templates: [] };
    const mixedCaseBlocks = [
      { date: '2026-12-15', room_name: 'OR 1', provider_name: 'john smith', surgeon_id: 7, start_time: '07:00:00', end_time: '15:00:00' },
      { date: '2026-12-18', room_name: 'OR 2', provider_name: 'Open Time', surgeon_id: null, start_time: '07:00:00', end_time: '15:00:00' }
    ];

    // 2026-12-16 is a Wednesday
    assert.equal(surgeonHasBlockOnDate(weeklySurgeon, '2026-12-16', mixedCaseBlocks), true);
    assert.equal(surgeonHasBlockOnDate(weeklySurgeon, '2026-12-17', mixedCaseBlocks), false);
    assert.equal(surgeonHasBlockOnDate(surgeon, '2026-12-15', mixedCaseBlocks), true);
    assert.equal(surgeonHoldsAnyBlock(weeklySurgeon, mixedCaseBlocks), true);
    assert.equal(surgeonHoldsAnyBlock(surgeon, mixedCaseBlocks), true);
    assert.equal(surgeonHoldsAnyBlock(openPoolSurgeon, mixedCaseBlocks), false);
  });
});

describe('Recurring (weekday) block utilization', () => {
  it('counts cases on a non-block weekday as out-of-block minutes', () => {
    const r = buildLiveOrAndBlockUtilization({
      surgeries: [
        { id: 1, date: '2026-12-15', start_time: '08:00', duration_minutes: 120, status: 'Completed', surgeon_id: 7, doctor_name: 'Dr. Smith John', or_room: 'OR 1' },
        { id: 2, date: '2026-12-17', start_time: '08:00', duration_minutes: 90, status: 'Completed', surgeon_id: 7, doctor_name: 'Dr. Smith John', or_room: 'OR 1' }
      ],
      orBlockSchedule: [{ surgeon_id: 7, provider_name: 'Dr. Smith John', day_of_week: 2, room_name: 'OR 1', start_time: '07:00:00', end_time: '15:00:00' }],
      surgeonsList: [{ id: 7, name: 'Dr. Smith John' }]
    });
    const ledger = r.surgeonLedgers.find(l => l.surgeon_name === 'Dr. Smith John');
    assert.equal(ledger.out_of_block_minutes, 90);
  });
});

import { buildBlockVsOpenPoolSummary, blockVsOpenPoolSummaryToCsv } from '../src/utils/blockVsOpenPoolSummary.js';

describe('Block vs Open-Pool summary', () => {
  it('splits hours and cases per surgeon and totals the facility', () => {
    const r = buildLiveOrAndBlockUtilization({
      surgeries: [
        { id: 1, date: '2026-12-15', start_time: '08:00', duration_minutes: 120, status: 'Completed', surgeon_id: 7, doctor_name: 'Dr. Smith John', or_room: 'OR 1' },
        { id: 2, date: '2026-12-15', start_time: '10:30', duration_minutes: 60, status: 'Completed', surgeon_id: 7, doctor_name: 'Dr. Smith John', or_room: 'OR 1' },
        { id: 3, date: '2026-12-17', start_time: '08:00', duration_minutes: 90, status: 'Completed', surgeon_id: 7, doctor_name: 'Dr. Smith John', or_room: 'OR 1' },
        { id: 4, date: '2026-12-17', start_time: '08:00', duration_minutes: 60, status: 'Completed', surgeon_id: 9, doctor_name: 'Dr. Lee Ann', or_room: 'OR 2' }
      ],
      orBlockSchedule: [{ surgeon_id: 7, provider_name: 'Dr. Smith John', day_of_week: 2, room_name: 'OR 1', start_time: '07:00:00', end_time: '15:00:00' }],
      surgeonsList: [{ id: 7, name: 'Dr. Smith John' }, { id: 9, name: 'Dr. Lee Ann' }]
    });
    const { rows, totals } = buildBlockVsOpenPoolSummary(r.surgeonLedgers);
    const smith = rows.find(x => x.surgeon_name === 'Dr. Smith John');
    const lee = rows.find(x => x.surgeon_name === 'Dr. Lee Ann');
    assert.equal(smith.cases_in_block, 2);
    assert.equal(smith.cases_out_of_block, 1);
    assert.equal(smith.block_hours_used, 3);
    assert.equal(smith.non_block_hours_used, 1.5);
    assert.equal(lee.allocation_mode, 'OPEN_POOL');
    assert.equal(lee.cases_out_of_block, 1);
    assert.equal(lee.block_hours_allocated, 0);
    assert.equal(totals.total_cases, 4);
    assert.equal(totals.cases_in_block, 2);
    assert.equal(totals.non_block_hours_used, 2.5);
    const csv = blockVsOpenPoolSummaryToCsv({ rows, totals });
    assert.match(csv.split('\n')[0], /^Surgeon,Mode,Block Hrs Allocated/);
    assert.match(csv, /FACILITY TOTAL/);
  });
});
