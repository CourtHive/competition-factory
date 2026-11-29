import { rebuildDrawDefinition } from '../../forge/rebuildDrawDefinition';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

import { ASSIGN_OFFICIAL } from '@Constants/timeItemConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';

function snapshot(drawSize: number, seed: number, drawType = 'SINGLE_ELIMINATION'): DrawDefinition {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize }],
    nonRandom: seed,
    completeAllMatchUps: true,
  });
  return tournamentRecord.events![0].drawDefinitions![0];
}

it.each(['SINGLE_ELIMINATION', 'FIRST_ROUND_LOSER_CONSOLATION', 'COMPASS', 'ROUND_ROBIN'])(
  'replays completed %s snapshots',
  (drawType) => {
    const draw = snapshot(8, 10, drawType);
    const result = rebuildDrawDefinition(draw);
    expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
    if (result.status === 'candidate') {
      expect(result.directives.length).toBeGreaterThan(0);
      expect(result.drawDefinition).toEqual(draw);
    }
  },
);

it('preserves annotations and live scores with reversed, tied and missing timestamps, without changing the live engine', () => {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], nonRandom: 14 });
  tournamentEngine.setState(tournamentRecord);
  const firstRound = tournamentEngine.allDrawMatchUps({ drawId }).matchUps.filter((m) => m.roundNumber === 1);
  for (const m of firstRound.slice(0, 2)) {
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: m.matchUpId,
        outcome: { matchUpStatus: 'COMPLETED', winningSide: 1 },
      }).success,
    ).toBe(true);
  }
  const semi = tournamentEngine
    .allDrawMatchUps({ drawId })
    .matchUps.find((m) => m.roundNumber === 2 && m.drawPositions.filter(Boolean).length === 2);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: semi.matchUpId,
      outcome: { matchUpStatus: 'IN_PROGRESS', score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] } },
    }).success,
  ).toBe(true);
  const before = tournamentEngine.getTournament().tournamentRecord;
  const draw = structuredClone(before.events[0].drawDefinitions[0]);
  for (const m of draw.structures[0].matchUps) {
    m.notes = 'original note ' + m.matchUpId;
    m.schedule = { ...m.schedule, official: 'official-id', scheduledTime: '14:15' };
    m.extensions = [{ name: 'vendor', value: { reviewers: ['one'] } }];
    m.timeItems = [{ itemType: ASSIGN_OFFICIAL, itemValue: 'official-id' }];
    if (m.roundNumber === 1) m.schedule.scoredTime = '2026-01-02T10:00:00Z';
    else delete m.schedule.scoredTime;
    if (m.matchUpId === semi.matchUpId) m.schedule.scoredTime = '2026-01-01T10:00:00Z';
  }
  draw.notes = 'TD notes';
  draw.structures[0].notes = 'Structure notes';
  draw.structures[0].positionAssignments[0].notes = 'Desk check-in';
  draw.structures[0].matchUps[0].unknownProviderAttribute = { officials: [{ role: 'Chair', providerId: 'c1' }] };
  const input = structuredClone(draw);
  const result = rebuildDrawDefinition(draw);
  expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
  if (result.status === 'candidate') {
    expect(result.drawDefinition).toEqual(input);
    expect(result.directives.at(-1)?.params.matchUpId).toBe(semi.matchUpId);
    expect(result.drawDefinition.structures?.[0].matchUps?.[0].extensions).not.toBe(
      draw.structures[0].matchUps[0].extensions,
    );
  }
  expect(draw).toEqual(input);
  expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
});

it('reports duplicate identities and impossible feeder positions without returning a partial draw', () => {
  const draw = snapshot(4, 33);
  const ms = draw.structures![0].matchUps!;
  const final = ms.find((m) => m.roundNumber === 2)!;
  final.drawPositions = [99, 100];
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved' });
  ms[0].matchUpId = ms[1].matchUpId;
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'invalid-match-ids' });
});

it('reconstructs a masked consolation walkover and unwinds it on correction', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'FEED_IN_CHAMPIONSHIP', drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
  const source = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 3);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 },
    }).success,
  ).toBe(true);
  const { tournamentRecord } = tournamentEngine.getTournament();
  const known = tournamentRecord.events[0].drawDefinitions[0];
  const stored = structuredClone(known);
  const masked = stored.structures.flatMap((s) => s.matchUps).filter((m) => m.sideExitProvenance);
  expect(masked.length).toBeGreaterThan(0);
  for (const m of masked) delete m.sideExitProvenance;
  const result = rebuildDrawDefinition(stored);
  expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
  if (result.status !== 'candidate') return;
  expect(result.drawDefinition).toEqual(known);
  expect(rebuildDrawDefinition(result.drawDefinition)).toEqual(result);
  const contradictory = structuredClone(known);
  const tagged = contradictory.structures.flatMap((s) => s.matchUps).find((m) => m.sideExitProvenance);
  Object.values(tagged.sideExitProvenance as Record<string, { sourceMatchUpId: string }>)[0].sourceMatchUpId =
    'other-match';
  expect(rebuildDrawDefinition(contradictory)).toMatchObject({ status: 'unresolved' });
  expect(result.directives.map((d) => d.params.matchUpId)).toEqual([source.matchUpId]);

  tournamentEngine.setState(structuredClone(tournamentRecord));
  expect(tournamentEngine.resetDrawDefinition({ drawId }).success).toBe(true);
  expect(tournamentEngine.executionQueue(result.directives, true).success).toBe(true);
  const replayed = tournamentEngine.getTournament().tournamentRecord.events[0].drawDefinitions[0];
  const receipts = (draw: DrawDefinition) =>
    draw.structures!.flatMap((s) => (s.matchUps ?? []).map((m) => [m.matchUpId, m.sideExitProvenance]));
  expect(receipts(replayed)).toEqual(receipts(known));

  const afterCorrection = (draw: DrawDefinition) => {
    const record = structuredClone(tournamentRecord);
    record.events[0].drawDefinitions[0] = draw;
    tournamentEngine.setState(record);
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: source.matchUpId,
        outcome: { matchUpStatus: 'TO_BE_PLAYED' },
      }).success,
    ).toBe(true);
    return tournamentEngine
      .allDrawMatchUps({ drawId })
      .matchUps.map((m) => [m.matchUpId, m.drawPositions, m.matchUpStatus, m.winningSide, m.sideExitProvenance]);
  };
  expect(afterCorrection(result.drawDefinition)).toEqual(afterCorrection(known));
});

it('re-earns the three propagated compass BYEs by replaying a single double walkover', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'COMPASS', drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
  const source = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 1);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
    }).success,
  ).toBe(true);
  const draw = tournamentEngine.getTournament().tournamentRecord.events[0].drawDefinitions[0];
  const stored: DrawDefinition = structuredClone(draw);
  expect(
    stored.structures!.flatMap((s) => s.positionAssignments ?? []).filter((a) => a.byeFromPropagation),
  ).toHaveLength(3);
  for (const s of stored.structures!) for (const m of s.matchUps ?? []) delete m.sideExitProvenance;
  const result = rebuildDrawDefinition(stored);
  expect(result.status).toBe('candidate');
  if (result.status === 'candidate') {
    expect(result.directives.map((d) => d.params.matchUpId)).toEqual([source.matchUpId]);
    expect(result.drawDefinition).toEqual(draw);
  }
});
