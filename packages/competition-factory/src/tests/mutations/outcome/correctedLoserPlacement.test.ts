import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DRAW_POSITION_ASSIGNED, INVALID_MATCHUP } from '@Constants/errorConditionConstants';
import { COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const drawId = 'd';
const record = () => getTournamentRecord(engine.getTournamentId())!;

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function at(name: string, round: number, position: number) {
  const structure = record().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function win(matchUpId: string) {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
}

function prepare(drawType: string) {
  setClock('2026-10-25T00:00:00.000Z');
  // A single line decides the dual, so the correction takes just one call.
  const tieFormat = {
    collectionDefinitions: [
      {
        matchUpFormat: FORMAT_STANDARD,
        collectionName: 'Singles',
        matchUpType: SINGLES,
        matchUpCount: 1,
        matchUpValue: 1,
      },
    ],
    winCriteria: { valueGoal: 1 },
  };
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, participantsCount: 6, eventType: TEAM, tieFormat }],
    nonRandom: 400101,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  win(at('Main', 1, 2).matchUpId);
  win(at('Main', 1, 3).matchUpId);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: at('Main', 2, 1).matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      propagateExitStatus: true,
    }).success,
  ).toBe(true);
}

describe.each([
  { drawType: DOUBLE_ELIMINATION, name: 'Backdraw', fed: 1, award: 4, other: 3 },
  { drawType: FEED_IN_CHAMPIONSHIP, name: 'Consolation', fed: 2, award: 6, other: 2 },
])('$drawType', ({ drawType, name, fed, award, other }) => {
  const source = () => at('Main', 2, 1);
  const carried = () => at(name, 2, fed);
  const onward = () => at(name, 3, 1);
  const siblingLine = () => at(name, 2, 3 - fed).tieMatchUps![0].matchUpId;

  it('withdraws the dual’s walkover and its award when a line overturns the result', () => {
    prepare(drawType);
    expect(carried().matchUpStatus).toBe(WALKOVER);
    expect(onward().drawPositions).toEqual([award]);

    win(source().tieMatchUps![0].matchUpId);
    expect(source()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(carried().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(carried().winningSide).toBeUndefined();
    expect(Object.keys(carried().sideExitProvenance ?? {})).toEqual([]);
    expect(onward().drawPositions ?? []).toEqual([]);

    win(at('Main', 2, 2).matchUpId);
    win(siblingLine());
    expect(onward().drawPositions).toEqual([other]);
    // Placing the final's loser used to throw while indexing the damaged rounds.
    win(at('Main', 3, 1).matchUpId);
    expect(at('Main', 3, 1).winningSide).toBe(1);
  });

  it.each([false, true])('leaves a damaged saved draw untouched (third position present: %s)', (third) => {
    prepare(drawType);
    win(source().tieMatchUps![0].matchUpId);
    win(at('Main', 2, 2).matchUpId);
    if (third) win(siblingLine());
    // An older correction left both positions from one feeder in the next round.
    onward().drawPositions = [...carried().drawPositions!, ...(third ? [other] : [])].sort((a, b) => a - b);
    const prepared = structuredClone(record());
    const matchUpId = third ? at('Main', 3, 1).matchUpId : siblingLine();
    const { result, notices } = playCall({ prepared, params: { drawId, matchUpId, outcome: { winningSide: 1 } } });
    expect(result.error).toEqual(third ? INVALID_MATCHUP : DRAW_POSITION_ASSIGNED);
    expect(record()).toStrictEqual(prepared);
    expect(notices).toEqual([]);
  });
});
