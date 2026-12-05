/**
 * CODES Phase 5 — tournamentRecord.scheduling group leaf.
 *
 * Three previously-separate tournament-level extensions collapse onto a
 * single first-class object:
 *
 *   - `SCHEDULING_PROFILE`  → tournamentRecord.scheduling.profile
 *   - `SCHEDULE_LIMITS`     → tournamentRecord.scheduling.dailyLimits
 *   - `SCHEDULE_TIMING`     → tournamentRecord.scheduling.timing
 *
 * `SCHEDULE_TIMING` is also used at the event level (per-event matchUpFormat
 * timing) — that promotion is NOT in Phase 5 scope and remains an extension
 * on the Event entity.
 */
import { describe, expect, it } from 'vitest';

import { firstClassGroupLeafOrExtension } from '@Helpers/extensions/firstClassGroupLeafOrExtension';
import { setGroupLeafOrExtension } from '@Mutate/extensions/setGroupLeafOrExtension';
import { findExtension } from '@Helpers/extensions/findExtension';

// constants
import { SCHEDULE_LIMITS, SCHEDULE_TIMING, SCHEDULING_PROFILE } from '@Constants/extensionConstants';

type Promotion = { name: string; leaf: string; value: any };

const promotions: Promotion[] = [
  { name: SCHEDULING_PROFILE, leaf: 'profile', value: [{ scheduleDate: '2026-01-05', venues: [] }] },
  { name: SCHEDULE_LIMITS, leaf: 'dailyLimits', value: { dailyLimits: { default: 3 } } },
  {
    name: SCHEDULE_TIMING,
    leaf: 'timing',
    value: { matchUpAverageTimes: [{ matchUpFormat: 'SET3-S:6/TB7', minutes: 60 }] },
  },
];

describe('tournament scheduling storage', () => {
  it.each(promotions)('reads and replaces a stored $leaf extension', ({ name, leaf, value }) => {
    const tournamentRecord: any = { tournamentId: 't1', extensions: [{ name, value }] };
    const params = { element: tournamentRecord, groupAttribute: 'scheduling', leafAttribute: leaf, name };

    expect(firstClassGroupLeafOrExtension(params)).toEqual(value);
    setGroupLeafOrExtension({ ...params, value });
    expect(tournamentRecord.scheduling[leaf]).toEqual(value);
    expect(findExtension({ element: tournamentRecord, name }).extension).toBeUndefined();
  });

  it.each(promotions)('prefers the stored $leaf attribute to a stale extension', ({ name, leaf, value }) => {
    const element = { scheduling: { [leaf]: value }, extensions: [{ name, value: 'stale' }] };
    expect(
      firstClassGroupLeafOrExtension({ element, groupAttribute: 'scheduling', leafAttribute: leaf, name }),
    ).toEqual(value);
  });
});

describe('Group bookkeeping', () => {
  it('removes the group when the last leaf is cleared (NATIVE)', () => {
    const tournamentRecord: any = { tournamentId: 't1' };
    setGroupLeafOrExtension({
      element: tournamentRecord,
      groupAttribute: 'scheduling',
      leafAttribute: 'profile',
      name: SCHEDULING_PROFILE,
      value: [{ scheduleDate: '2026-01-05', venues: [] }],
    });
    expect(tournamentRecord.scheduling?.profile).toBeDefined();

    setGroupLeafOrExtension({
      element: tournamentRecord,
      groupAttribute: 'scheduling',
      leafAttribute: 'profile',
      name: SCHEDULING_PROFILE,
      value: undefined,
    });
    expect(tournamentRecord.scheduling).toBeUndefined();
  });

  it('keeps the group when other leaves are still present (NATIVE)', () => {
    const tournamentRecord: any = { tournamentId: 't1' };
    setGroupLeafOrExtension({
      element: tournamentRecord,
      groupAttribute: 'scheduling',
      leafAttribute: 'profile',
      name: SCHEDULING_PROFILE,
      value: [{ scheduleDate: '2026-01-05', venues: [] }],
    });
    setGroupLeafOrExtension({
      element: tournamentRecord,
      groupAttribute: 'scheduling',
      leafAttribute: 'dailyLimits',
      name: SCHEDULE_LIMITS,
      value: { dailyLimits: { default: 3 } },
    });

    // Clear profile
    setGroupLeafOrExtension({
      element: tournamentRecord,
      groupAttribute: 'scheduling',
      leafAttribute: 'profile',
      name: SCHEDULING_PROFILE,
      value: undefined,
    });
    expect(tournamentRecord.scheduling?.dailyLimits).toEqual({ dailyLimits: { default: 3 } });
    expect(tournamentRecord.scheduling?.profile).toBeUndefined();
  });
});
