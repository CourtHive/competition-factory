import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'line-under-a-waiting-exit';
const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const result = engine.setMatchUpStatus({ propagateExitStatus, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

afterEach(() => vi.restoreAllMocks());

describe.each([WALKOVER, DEFAULTED] as const)('a team arrives in the consolation with a %s', (matchUpStatus) => {
  let sources: string[], consolation: string, lines: string[];
  const dual = () => defined(duals().find(({ matchUpId }) => matchUpId === consolation));

  beforeEach(() => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          tieFormat: {
            winCriteria: { valueGoal: 2 },
            collectionDefinitions: [
              {
                matchUpFormat: 'SET3-S:6/TB7',
                collectionName: 'Singles',
                collectionId: 'singles',
                matchUpType: SINGLES,
                matchUpCount: 3,
                matchUpValue: 1,
              },
            ],
          },
          drawType: FIRST_ROUND_LOSER_CONSOLATION,
          eventType: TEAM,
          drawSize: 8,
          drawId,
        },
      ],
      nonRandom: 9,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    const [first, second] = duals();
    sources = [first.matchUpId, second.matchUpId];
    consolation = defined(first.loserMatchUpId);
    enter(first.matchUpId, { matchUpStatus, winningSide: 1 }, true);
    expect(dual()).toMatchObject({ matchUpStatus });
    lines = defined(dual().tieMatchUps).map(({ matchUpId }) => matchUpId);
  });

  it.each<[string, MatchUpOutcome]>([
    ['walked over', { matchUpStatus: WALKOVER, winningSide: 2 }],
    ['called off for both', { matchUpStatus: DOUBLE_WALKOVER }],
  ])('a line %s and cleared again leaves the exit waiting for the opponent', (_name, outcome) => {
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED };
    for (const entered of [outcome, cleared]) {
      enter(lines[0], entered);
      const { winningSide, matchUpStatus: lineStatus } = defined(dual().tieMatchUps)[0];
      expect([winningSide, lineStatus]).toEqual([entered.winningSide, entered.matchUpStatus ?? COMPLETED]);
      expect(dual()).toMatchObject({ matchUpStatus });
      expect(dual().winningSide).toBeUndefined();
    }
    expect(recorder).not.toHaveBeenCalled();

    enter(sources[1], { winningSide: 1 });
    expect(dual()).toMatchObject({ matchUpStatus, winningSide: 2 });
  });

  it('a line is not played before the opponent is there', () => {
    const before = canonicalJson(getTournamentRecords());
    for (const winningSide of [1, 2]) {
      const result = engine.setMatchUpStatus({ outcome: { winningSide }, matchUpId: lines[0], drawId });
      expect(result.error).toEqual(MISSING_ASSIGNMENTS);
    }
    expect(canonicalJson(getTournamentRecords())).toEqual(before);
  });
});
