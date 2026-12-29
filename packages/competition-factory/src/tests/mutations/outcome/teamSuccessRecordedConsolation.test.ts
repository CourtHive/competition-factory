import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { DEFAULTED, RETIRED, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecords } from '@Global/state/globalState';

import { resolveTieFormat } from '@courthive/competition-catalogue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Tournament } from '@Types/tournamentTypes';
import { createSeededRandom } from '@Tools/prng';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

const drawId = 'recorded-consolation';
const originalRandom = Math.random;
afterEach(() => {
  vi.restoreAllMocks();
  Math.random = originalRandom;
});

const record = () => Object.values(getTournamentRecords())[0] as Tournament;
const retired = (winningSide: number) => ({
  ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide }).outcome,
  matchUpStatus: RETIRED,
});
function draw() {
  const [main, consolation] = record().events![0].drawDefinitions![0].structures!;
  const at = (structure: typeof main, round: number, position: number) =>
    matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  return {
    source: at(main, 1, 4),
    adjacent: at(main, 1, 3),
    semifinal: at(main, 2, 2),
    consolation: at(consolation, 1, 2),
    onward: at(consolation, 2, 2),
  };
}

function fixture(status: typeof WALKOVER | typeof RETIRED | typeof DEFAULTED, winningSide: number) {
  Math.random = createSeededRandom(158);

  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawType: 'FEED_IN_CHAMPIONSHIP',
        drawSize: 8,
        eventType: 'TEAM',
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
      },
    ],
    nonRandom: 158,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const { source, adjacent, consolation } = draw();
  const apply = (
    matchUpId: string,
    outcome: { winningSide?: number; matchUpStatus?: string },
    propagateExitStatus = false,
  ) => {
    expect(playFixtureResult({ drawId, matchUpId, outcome, propagateExitStatus }).success).toBe(true);
  };
  apply(source.matchUpId, retired(2));
  apply(source.tieMatchUps![2].matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
  if (status === RETIRED) apply(adjacent.matchUpId, { winningSide: 1 });
  const whole = vi.spyOn(recording, 'recordWholeCall');
  apply(consolation.matchUpId, status === RETIRED ? retired(winningSide) : { matchUpStatus: status, winningSide });
  if (status !== RETIRED) {
    // The second feeder delivered this team. The first has yet to play.
    expect(whole).not.toHaveBeenCalled();
    const main = record().events![0].drawDefinitions![0].structures![0];
    const key = feederReceiptKey('loser', main.structureId, source.matchUpId);
    const pending = draw().consolation;
    expect(pending.winningSide).toBeUndefined();
    expect(pending.sideExitProvenance).toStrictEqual({
      [key]: { matchUpStatus: status, previousMatchUpStatus: status, sourceMatchUpId: pending.matchUpId },
    });
    expect(pending.sides?.[1].lineUp?.length).toBeGreaterThan(0);
    expect(pending.sides?.[0].lineUp).toBeUndefined();
    const receipt = structuredClone(pending.sideExitProvenance);
    const lines = structuredClone(pending.tieMatchUps);
    const waiting = structuredClone(pending.sides?.[1]);
    apply(adjacent.matchUpId, { winningSide: 1 });
    expect(whole).not.toHaveBeenCalled();
    const awarded = draw();
    expect(awarded.consolation.matchUpStatus).toBe(status);
    expect(awarded.consolation.winningSide).toBe(1);
    expect(awarded.consolation.sideExitProvenance).toStrictEqual(receipt);
    expect(awarded.consolation.sides?.[1]).toStrictEqual(waiting);
    expect(awarded.consolation.sides?.[0].lineUp?.length).toBeGreaterThan(0);
    expect(awarded.consolation.tieMatchUps).toStrictEqual(lines);
    expect(awarded.onward.drawPositions).toContain(awarded.consolation.drawPositions![0]);
  }
  return { drawId, matchUpId: source.tieMatchUps![1].matchUpId, outcome: retired(1), propagateExitStatus: true };
}

describe('respects an independently recorded consolation result', () => {
  it.each([WALKOVER, DEFAULTED] as const)('keeps the teams of a %s entered before the opponent came', (status) => {
    const params = fixture(status, 1);
    const { consolation } = draw();
    expect(engine.setMatchUpStatus(params).success).toBe(true);
    expect(draw().source).toMatchObject({ matchUpStatus: RETIRED, winningSide: 2 });
    const release = { drawId, matchUpId: draw().source.matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } };
    const before = structuredClone(record());
    const result = engine.setMatchUpStatus(release);
    expect(result.error).toBeDefined();
    expect(record()).toEqual(before);

    // once it is cleared the other team takes its place there
    const cleared = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };
    expect(engine.setMatchUpStatus({ drawId, matchUpId: consolation.matchUpId, outcome: cleared }).success).toBe(true);
    expect(engine.setMatchUpStatus(release).success).toBe(true);
    expect(draw().source.winningSide).toBe(1);
    expect(draw().consolation.winningSide).toBeUndefined();
  });
  it.each([1, 2])('keeps the teams of a consolation match that was played (won by side %s)', (winningSide) => {
    const params = fixture(RETIRED, winningSide);
    const { consolation } = draw();
    expect(engine.setMatchUpStatus(params).success).toBe(true);
    expect(draw().source).toMatchObject({ matchUpStatus: RETIRED, winningSide: 2 });
    const release = { drawId, matchUpId: draw().source.matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } };
    const before = structuredClone(record());
    const result = engine.setMatchUpStatus(release);
    expect(result.error).toEqual(RESULTS_DOWNSTREAM);
    expect(result.context?.blockingMatchUpId).toBe(consolation.matchUpId);
    expect(record()).toEqual(before);

    // once that result is cleared the other team takes its place there
    const cleared = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };
    expect(engine.setMatchUpStatus({ drawId, matchUpId: consolation.matchUpId, outcome: cleared }).success).toBe(true);
    expect(engine.setMatchUpStatus(release).success).toBe(true);
    expect(draw().source.winningSide).toBe(1);
  });
});
