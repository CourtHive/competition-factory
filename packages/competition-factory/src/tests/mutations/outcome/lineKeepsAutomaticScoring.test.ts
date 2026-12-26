import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DEAD_RUBBER, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'line-keeps-automatic-scoring';
const won = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const dual = () => defined((engine.allDrawMatchUps({ drawId }).matchUps ?? []).find((m) => m.tieMatchUps));
const lineAt = (index: number) => defined(dual().tieMatchUps)[index];

function enter(index: number, outcome: MatchUpOutcome, disableAutoCalc?: boolean) {
  const { matchUpId } = lineAt(index);
  const result = engine.setMatchUpStatus({ disableAutoCalc, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

afterEach(() => vi.restoreAllMocks());

describe.each([SINGLE_ELIMINATION, ROUND_ROBIN])('%s', (drawType) => {
  const generate = () => {
    const collectionDefinitions = [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        collectionName: 'Singles',
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpCount: 3,
        matchUpValue: 1,
      },
    ];
    const tieFormat = { winCriteria: { valueGoal: 2 }, collectionDefinitions };
    mocks.generateTournamentRecord({
      drawProfiles: [{ eventType: TEAM, drawSize: 4, tieFormat, drawType, drawId }],
      nonRandom: 5,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  };

  // the parameter turns off the scoring of the team match it is sent for, and a line is not one
  it('a line sent with disableAutoCalc leaves its team match counted by its lines', () => {
    generate();
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(0, won(1), true);
    enter(1, won(1), true);
    expect(dual()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(dual().disableAutoCalc).toBeUndefined();
    enter(1, won(2), true);
    expect(dual()).toMatchObject({ matchUpStatus: IN_PROGRESS });
    expect(dual().disableAutoCalc).toBeUndefined();
    enter(2, won(2));
    expect(dual()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(dual().score?.scoreStringSide1).toBe('1-2');
    expect(recorder).not.toHaveBeenCalled();
  });

  it('a line that is not needed counts for neither team', () => {
    generate();
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(0, { matchUpStatus: DEAD_RUBBER });
    expect(lineAt(0).matchUpStatus).toBe(DEAD_RUBBER);
    expect(dual().winningSide).toBeUndefined();
    enter(1, won(1));
    enter(2, won(1));
    expect(dual()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(dual().score?.scoreStringSide1).toBe('2-0');
    enter(0, { matchUpStatus: TO_BE_PLAYED });
    enter(0, { matchUpStatus: DEAD_RUBBER });
    expect(dual()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(recorder).not.toHaveBeenCalled();
  });
});
