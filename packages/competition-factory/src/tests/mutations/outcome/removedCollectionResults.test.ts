import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION, COMPASS } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'removed-collection-results';
const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
const tieFormat = {
  collectionDefinitions: [
    { ...singles, collectionId: 'kept' },
    { ...singles, collectionId: 'extra', collectionName: 'Extra', matchUpCount: 2 },
  ],
  winCriteria: { valueGoal: 3 },
};

const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const first = () => defined(duals().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 1));
const line = (collectionId: string) => defined(first().tieMatchUps?.find((tie) => tie.collectionId === collectionId));
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId }).success).toBe(true);
const others = () =>
  duals()
    .filter((m) => m.matchUpId !== first().matchUpId)
    .map(({ matchUpStatus, winningSide, drawPositions }) => ({ matchUpStatus, winningSide, drawPositions }));
const remove = () => {
  const matchUpId = first().matchUpId;
  const result = engine.removeCollectionDefinition({
    tieFormatName: 'Fewer lines',
    collectionId: 'extra',
    matchUpId,
    drawId,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
};

afterEach(() => vi.restoreAllMocks());

describe.each([SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, COMPASS])('%s', (drawType) => {
  function generate() {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    enter(line('kept').matchUpId, { winningSide: 1 });
    enter(line('extra').matchUpId, { winningSide: 2 });
  }

  it('a removed line takes its point, planned without the older writer', () => {
    generate();
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    remove();
    expect(first()).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-0' } });
    expect(first().tieMatchUps).toHaveLength(3);
    expect(recorder).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  });

  it.each([
    [DOUBLE_DEFAULT, '1-0'],
    [DOUBLE_WALKOVER, undefined],
  ] as const)('a %s stays, with everything it sent on', (matchUpStatus, points) => {
    generate();
    enter(first().matchUpId, { matchUpStatus });
    const before = others();
    remove();
    expect(first().matchUpStatus).toBe(matchUpStatus);
    expect(first().score?.scoreStringSide1).toBe(points);
    expect(others()).toEqual(before);
  });
});
