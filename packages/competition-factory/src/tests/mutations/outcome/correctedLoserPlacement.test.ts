import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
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
import { COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  DRAW_POSITION_ASSIGNED,
  RESULTS_DOWNSTREAM,
  INVALID_MATCHUP_STATUS,
  INVALID_MATCHUP,
} from '@Constants/errorConditionConstants';
import {
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
} from '@Constants/topicConstants';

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
  expect(playFixtureResult({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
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

  it('withdraws the dual’s walkover and its award when clearing it reveals the opposite result', () => {
    prepare(drawType);
    expect(carried().matchUpStatus).toBe(WALKOVER);
    expect(onward().drawPositions).toEqual([award]);

    win(source().tieMatchUps![0].matchUpId);
    expect(source().matchUpStatus).toBe(WALKOVER);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: source().matchUpId, outcome: clear }).success).toBe(true);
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

  const final = () => at('Main', 3, 1);
  const clear = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined };
  const score = { winningSide: 1 };

  function damaged(third = true) {
    prepare(drawType);
    win(source().tieMatchUps![0].matchUpId);
    expect(source().matchUpStatus).toBe(WALKOVER);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: source().matchUpId, outcome: clear }).success).toBe(true);
    win(at('Main', 2, 2).matchUpId);
    if (third) win(siblingLine());
    // An older correction left both positions from one feeder in the next round.
    onward().drawPositions = [...carried().drawPositions!, ...(third ? [other] : [])].sort((a, b) => a - b);
    return structuredClone(record());
  }

  it.each([false, true])('keeps the refused semifinal separate from the saved record (force %s)', (force) => {
    const saved = damaged();
    expect(engine.setState(saved, false).success).toBe(true);
    const before = structuredClone(record());
    const semifinal = at('Main', 2, 2);
    const result = engine.setMatchUpStatus({
      matchUpId: semifinal.matchUpId,
      outcome: { winningSide: 2 },
      propagateExitStatus: false,
      allowChangePropagation: false,
      drawId,
      force,
    });
    expect(result.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    const returned = result.context?.matchUp as MatchUp;
    expect(returned).toStrictEqual(semifinal);
    returned.notes = 'changed by the caller';
    returned.tieMatchUps![0].notes = 'changed line';
    returned.drawPositions!.reverse();
    expect(record()).toStrictEqual(before);
    expect(saved).toStrictEqual(before);
  });

  it.each([
    { label: 'a third placement', id: siblingLine, outcome: score, error: DRAW_POSITION_ASSIGNED, third: false },
    {
      label: 'the main final',
      id: () => final().matchUpId,
      outcome: score,
      error: INVALID_MATCHUP,
      disableAutoCalc: true,
    },
    {
      label: 'a line of the main final',
      id: () => final().tieMatchUps![0].matchUpId,
      outcome: score,
      error: INVALID_MATCHUP,
    },
    {
      label: 'clearing the other semifinal',
      id: () => at('Main', 2, 2).matchUpId,
      outcome: clear,
      error: RESULTS_DOWNSTREAM,
    },
    { label: 'the overfull match itself', id: () => onward().matchUpId, outcome: score, error: INVALID_MATCHUP_STATUS },
  ])('refuses $label without writing to the damaged draw', ({ id, outcome, error, third, disableAutoCalc }) => {
    const prepared = damaged(third);
    const { result, notices } = playCall({ prepared, params: { drawId, matchUpId: id(), outcome, disableAutoCalc } });
    expect(result.error).toEqual(error);
    if (error === RESULTS_DOWNSTREAM) {
      expect(result.context).toStrictEqual({ blockingMatchUpId: at(name, 2, 3 - fed).matchUpId });
    }
    expect(record()).toStrictEqual(prepared);
    expect(notices).toEqual([]);
  });

  it.each([
    { label: 'the sibling line', id: siblingLine, sibling: true },
    { label: 'the line that reversed the dual', id: () => source().tieMatchUps![0].matchUpId, sibling: false },
  ])('repairs the saved draw by clearing $label', ({ id, sibling }) => {
    const prepared = damaged();
    // with both feeders decided or open, only the winner of a decided one belongs in the next round
    const positions = sibling ? [...carried().drawPositions!] : [other];
    const { result, notices } = playCall({ prepared, params: { drawId, matchUpId: id(), outcome: clear } });
    expect(result).toEqual({ success: true });
    expect(onward().drawPositions).toEqual(positions.sort((a, b) => a - b));
    expect(notices.map((notice) => notice.split(' ')[0])).toEqual([
      MODIFY_DRAW_DEFINITION,
      ...(sibling ? [] : [MODIFY_POSITION_ASSIGNMENTS]),
      ...Array(sibling ? 3 : 5).fill(MODIFY_MATCHUP),
      UPDATE_INCONTEXT_MATCHUP,
      UPDATE_INCONTEXT_MATCHUP,
    ]);
  });
});
