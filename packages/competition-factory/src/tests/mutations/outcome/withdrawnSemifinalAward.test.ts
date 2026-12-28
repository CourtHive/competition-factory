import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';

import type { MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import {
  BYE,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'withdrawn-semifinal-award';
const record = () => Object.values(getTournamentRecords())[0] as Tournament;
const matches = () => matchUpsOf(record().events![0].drawDefinitions![0].structures![0])!;
const outcome = (matchUpId: string, matchUpStatus: MatchUpStatusUnion, winningSide?: number) => ({
  drawId,
  matchUpId,
  outcome: { matchUpStatus, winningSide },
});

function setup(scoredLine: boolean) {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize: 8,
        participantsCount: 6,
        eventType: 'TEAM',
        drawType: 'FIRST_MATCH_LOSER_CONSOLATION',
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
      },
    ],
    nonRandom: 326,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const [paired, source, opposite, , semi, other, final] = matches();
  const set = (...args: Parameters<typeof outcome>) =>
    expect(engine.setMatchUpStatus(outcome(...args)).success).toBe(true);
  // a line scored on the BYE dual, as a record stored before 8.0.0 holds it: the line is now refused there, and the
  // next write makes the dual the BYE again (`reconcileByeResults`)
  if (scoredLine) {
    expect(engine.setMatchUpStatus(outcome(paired.tieMatchUps![0].matchUpId, DEFAULTED, 1)).error).toBeDefined();
    Object.assign(paired.tieMatchUps![0], { matchUpStatus: DEFAULTED, winningSide: 1 });
    paired.matchUpStatus = IN_PROGRESS;
  }
  expect(paired.matchUpStatus).toBe(scoredLine ? IN_PROGRESS : BYE);
  set(opposite.matchUpId, WALKOVER, 1);
  set(other.matchUpId, WALKOVER, 1);
  set(source.matchUpId, DOUBLE_WALKOVER);
  expect(semi.winningSide).toBe(1);
  expect(final.drawPositions).toEqual([1, 5]);
  return { source, semi, other };
}

for (const shape of ['scored line', 'original BYE', 'persisted stale finalist', 'earned finalist'] as const) {
  it('withdraws the produced advancement with ' + shape, () => {
    const { source, semi, other } = setup(shape !== 'original BYE');
    let params = outcome(source.matchUpId, WALKOVER, 2);
    if (shape === 'persisted stale finalist' || shape === 'earned finalist') {
      expect(engine.setMatchUpStatus(params).success).toBe(true);
      if (shape === 'earned finalist')
        expect(engine.setMatchUpStatus(outcome(semi.matchUpId, WALKOVER, 1)).success).toBe(true);
      else matches()[6].drawPositions = [1, 5];
      params = outcome(semi.matchUpId, DOUBLE_WALKOVER);
    }
    const initial = structuredClone(record());
    const standing = structuredClone(other);
    for (const route of ['direct', 'queueOff', 'queueOn']) {
      engine.setState(structuredClone(initial));

      const result =
        route === 'direct'
          ? engine.setMatchUpStatus(params)
          : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queueOn');
      expect(result.success).toBe(true);
      const [, , , , updated, retained, final] = matches();
      expect(retained).toEqual(standing);
      expect(final.drawPositions).toEqual([5]);
      if (params.matchUpId === semi.matchUpId) {
        expect(updated.matchUpStatus).toBe(DOUBLE_WALKOVER);
        expect(final.matchUpStatus).toBe(WALKOVER);
        expect(final.winningSide).toBe(2);
      } else {
        expect(updated.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(updated.winningSide).toBeUndefined();
        expect(updated.sideExitProvenance).toBeUndefined();
        expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
      }
    }
  });
}

it('withdraws a finalist whose semifinal is open again, also when the stored award names a different feeder', () => {
  const { source, semi, other } = setup(false);
  const origins = semi.sideExitProvenance!;
  const feeder = matches()[0];
  expect(feeder.winnerMatchUpId).toBe(semi.matchUpId);
  const key = JSON.stringify([
    'winner',
    record().events![0].drawDefinitions![0].structures![0].structureId,
    feeder.matchUpId,
  ]);
  expect(engine.findMatchUp({ drawId, matchUpId: semi.matchUpId }).matchUp.sideExitProvenance[1]).toEqual(origins[key]);
  expect(origins[key].sourceMatchUpId).toBe(feeder.matchUpId);
  origins[key].sourceMatchUpId = other.matchUpId;
  // the feeder as a record stored before 8.0.0 holds it: a line scored on the BYE dual, the dual IN_PROGRESS
  Object.assign(feeder.tieMatchUps![0], { matchUpStatus: DEFAULTED, winningSide: 1 });
  feeder.matchUpStatus = IN_PROGRESS;

  const result = engine.setMatchUpStatus(outcome(source.matchUpId, WALKOVER, 2));
  expect(result.success).toBe(true);
  // the semifinal is to be played again, so its earlier winner is not in the final, whatever the receipt names
  expect([matches()[4].matchUpStatus, matches()[4].winningSide]).toEqual([TO_BE_PLAYED, undefined]);
  expect(matches()[4].drawPositions).toEqual([1, 4]);
  expect(matches()[6].drawPositions).toEqual([5]);
  expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
  // and the feeder is the BYE again, its line cleared
  expect(matches()[0].matchUpStatus).toBe(BYE);
  expect(matches()[0].tieMatchUps![0].winningSide).toBeUndefined();
});
