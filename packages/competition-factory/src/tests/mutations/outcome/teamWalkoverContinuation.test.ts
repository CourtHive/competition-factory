import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { getTournamentRecord } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const drawId = 'd';
const record = () => getTournamentRecord(engine.getTournamentId())!;

function at(name: string, round: number, position: number, saved = record()) {
  const structure = saved.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

afterEach(() => {
  vi.restoreAllMocks();
});

function prepare(drawType: string, team = true) {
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
    drawProfiles: [
      { drawId, drawType, drawSize: 8, participantsCount: 6, ...(team ? { eventType: TEAM, tieFormat } : {}) },
    ],
    nonRandom: 400101,
    setState: true,
  });
  expect(drawInvariants(record())).toEqual([]);
  if (team) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  expect(drawInvariants(record())).toEqual([]);

  // One result supplies the semifinalist, the other supplies the opponent across the loser link.
  for (const position of [2, 3]) {
    const matchUpId = at('Main', 1, position).matchUpId;
    expect(playFixtureResult({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
    expect(drawInvariants(record())).toEqual([]);
  }
  return structuredClone(record());
}

describe.each([
  { drawType: DOUBLE_ELIMINATION, name: 'Backdraw', fed: 1, award: 4 },
  { drawType: FEED_IN_CHAMPIONSHIP, name: 'Consolation', fed: 2, award: 6 },
])('$drawType carried walkover', ({ drawType, name, fed, award }) => {
  function play(saved: ReturnType<typeof record>, recorded = false) {
    expect(engine.setState(saved, false).success).toBe(true);
    expect(drawInvariants(record())).toEqual([]);
    expect(at(name, 3, 1).drawPositions).toEqual([]);
    const whole = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: at('Main', 2, 1).matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      propagateExitStatus: true,
    });
    expect(result.success).toBe(true);
    expect(whole).toHaveBeenCalledTimes(recorded ? 1 : 0);
    const receiver = at(name, 2, fed);
    // The recorded write follows the bracket and leaves the conflicting stored ID untouched.
    const issues = drawInvariants(record());
    if (recorded) {
      expect(issues).toMatchObject([{ rule: 'winner-seat', matchUpId: receiver.matchUpId }]);
      expect(at(name, 4, 1).drawPositions).not.toContain(award);
    } else {
      expect(issues).toEqual([]);
    }
    expect(receiver).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(receiver.drawPositions?.[1]).toBe(award);
    return at(name, 3, 1).drawPositions;
  }

  it.each([true, false])('advances the awarded side with or without the stored winner ID (TEAM %s)', (team) => {
    const saved = prepare(drawType, team);
    const receiver = at(name, 2, fed, saved);
    expect(receiver.winnerMatchUpId).toBe(at(name, 3, 1, saved).matchUpId);
    expect(play(structuredClone(saved))).toEqual([award]);
    delete receiver.winnerMatchUpId;
    expect(play(saved)).toEqual([award]);
  });

  it('records the call if the stored winner ID conflicts with the next round', () => {
    const saved = prepare(drawType);
    at(name, 2, fed, saved).winnerMatchUpId = at(name, 4, 1, saved).matchUpId;
    expect(play(saved, true)).toEqual([award]);
  });
});

it('awards a walkover in the last round natively without advancing it', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 8, participantsCount: 6 }],
    nonRandom: 400101,
    setState: true,
  });
  expect(drawInvariants(record())).toEqual([]);
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId: at('East', 1, 3).matchUpId, outcome: { winningSide: 2 } }).success,
  ).toBe(true);
  expect(drawInvariants(record())).toEqual([]);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: at('East', 1, 2).matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  });
  expect(result.success).toBe(true);
  expect(whole).not.toHaveBeenCalled();
  const final = at('West', 2, 1);
  expect(final.matchUpStatus).toBe(WALKOVER);
  expect(final.winningSide).toBe(2);
  expect(final.winnerMatchUpId).toBeUndefined();
  expect(drawInvariants(record())).toEqual([]);
});
