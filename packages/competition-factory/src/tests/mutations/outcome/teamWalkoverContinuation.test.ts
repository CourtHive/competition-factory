import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecord } from '@Global/state/globalState';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { beforeAll, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const drawId = 'd';
const record = () => getTournamentRecord(engine.getTournamentId())!;

function at(name: string, round: number, position: number, saved = record()) {
  const structure = saved.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function prepare(drawType: string) {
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
  expect(drawInvariants(record())).toEqual([]);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  expect(drawInvariants(record())).toEqual([]);

  // One result supplies the semifinalist, the other supplies the opponent across the loser link.
  for (const position of [2, 3]) {
    const matchUpId = at('Main', 1, position).matchUpId;
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
    expect(drawInvariants(record())).toEqual([]);
  }
  return structuredClone(record());
}

describe.each([
  { drawType: DOUBLE_ELIMINATION, name: 'Backdraw', fed: 1, award: 4 },
  { drawType: FEED_IN_CHAMPIONSHIP, name: 'Consolation', fed: 2, award: 6 },
])('$drawType TEAM walkover', ({ drawType, name, fed, award }) => {
  function play(saved: ReturnType<typeof record>) {
    expect(engine.setState(saved, false).success).toBe(true);
    expect(drawInvariants(record())).toEqual([]);
    expect(at(name, 3, 1).drawPositions).toEqual([]);
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: at('Main', 2, 1).matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      propagateExitStatus: true,
    });
    expect(result.success).toBe(true);
    expect(drawInvariants(record())).toEqual([]);
    const receiver = at(name, 2, fed);
    expect(receiver).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(receiver.drawPositions?.[1]).toBe(award);
    return at(name, 3, 1).drawPositions;
  }

  // Keep all setup and the intact control outside the expected failure. Only the advance is missing.
  let advanced: ReturnType<typeof play>;
  beforeAll(() => {
    const saved = prepare(drawType);
    const receiver = at(name, 2, fed, saved);
    expect(receiver.winnerMatchUpId).toBe(at(name, 3, 1, saved).matchUpId);
    expect(play(structuredClone(saved))).toEqual([award]);
    delete receiver.winnerMatchUpId;
    advanced = play(saved);
  });

  it.fails('advances the awarded team when the saved draw omits just the receiver’s winner ID', () => {
    expect(advanced).toEqual([award]);
  });
});
