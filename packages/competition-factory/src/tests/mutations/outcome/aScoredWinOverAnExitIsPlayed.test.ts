import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it, describe } from 'vitest';

// constants and types
import { COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'a-scored-win-over-an-exit';
const matchUps = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const first = () => defined(matchUps().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 1));
const standing = () =>
  matchUps().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.score?.scoreStringSide1,
    m.sides?.map((side) => [side.participantId, side.bye]),
    m.sideExitProvenance,
  ]);
const enter = (outcome: MatchUpOutcome, params = {}) =>
  expect(engine.setMatchUpStatus({ matchUpId: first().matchUpId, outcome, drawId, ...params }).success).toBe(true);
const { score } = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;

describe.each([SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP] as const)('%s', (drawType) => {
  const generate = () =>
    mocks.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawType, drawId }], nonRandom: 1, setState: true });

  it.each([WALKOVER, DEFAULTED, RETIRED] as const)('a score for the other side replaces a %s', (matchUpStatus) => {
    generate();
    enter({ winningSide: 2, score });
    const fresh = standing();
    generate();
    enter({ matchUpStatus, winningSide: 1 }, { propagateExitStatus: true });
    enter({ winningSide: 2, score }, { allowChangePropagation: true, propagateExitStatus: true });
    expect(first().matchUpStatus).toBe(COMPLETED);
    expect(standing()).toEqual(fresh);
  });

  it('the other winner alone keeps the walkover', () => {
    generate();
    enter({ matchUpStatus: WALKOVER, winningSide: 1 });
    enter({ winningSide: 2 }, { allowChangePropagation: true });
    expect([first().matchUpStatus, first().winningSide]).toEqual([WALKOVER, 2]);
  });
});
