import { structuresOf, matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { stripDrawRebuildEvidence } from '../../../scripts/migrations/stripDrawRebuildEvidence.mjs';
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';
import { expect, it } from 'vitest';

it('masks provenance and writer clocks independently across nested structures, root matches and team lines', () => {
  const stamp = '2026-11-30T08:00:00Z';
  const match: MatchUp = {
    matchUpId: 'm',
    createdAt: stamp,
    updatedAt: stamp,
    sideExitProvenance: { 1: { sourceMatchUpId: 'source' } },
    schedule: { scoredTime: stamp, scheduledTime: '11:00', official: 'ref' },
    timeItems: [{ createdAt: stamp, itemDate: stamp, itemType: 'SCHEDULE.ASSIGNMENT.OFFICIAL', itemValue: 'ref' }],
    // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
    matchUpStatusCodes: [{ sideNumber: 1, previousMatchUpStatus: 'WALKOVER', code: 'illness' }, 'reason'],
    extensions: [{ name: 'vendor', createdAt: stamp, value: { updatedAt: 'provider metadata' } }],
  };
  const position = {
    drawPosition: 1,
    bye: true,
    byeFromPropagation: true,
    declinedMatchUpId: 's',
    declinedParticipantId: 'p',
  };
  const source: DrawDefinition = {
    drawId: 'd',
    matchUps: [match],
    structures: [
      {
        structureId: 'outer',
        structureType: 'CONTAINER',
        structures: [
          {
            structureId: 'inner',
            positionAssignments: [position],
            matchUps: [{ matchUpId: 'dual', tieMatchUps: [structuredClone(match)] }],
          },
        ],
      },
    ],
  };
  const before = structuredClone(source);
  const masked = stripDrawRebuildEvidence(source);
  const inner = structuresOf(masked.structures![0])![0];
  const line = matchUpsOf(inner)![0].tieMatchUps![0];
  expect(line).toEqual(masked.matchUps![0]);
  expect(line).toEqual({
    matchUpId: 'm',
    schedule: { scheduledTime: '11:00', official: 'ref' },
    timeItems: [{ itemType: 'SCHEDULE.ASSIGNMENT.OFFICIAL', itemValue: 'ref' }],
    extensions: [{ name: 'vendor', value: { updatedAt: 'provider metadata' } }],
    // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
    matchUpStatusCodes: [{ sideNumber: 1, code: 'illness' }, 'reason'],
  });
  expect(positionAssignmentsOf(inner)).toEqual([{ drawPosition: 1, bye: true }]);
  expect(stripDrawRebuildEvidence(source, { provenance: false }).matchUps![0].sideExitProvenance).toEqual(
    match.sideExitProvenance,
  );
  expect(stripDrawRebuildEvidence(source, { timestamps: false }).matchUps![0].schedule?.scoredTime).toBe(stamp);
  expect(stripDrawRebuildEvidence(masked)).toEqual(masked);
  expect(source).toEqual(before);
});
