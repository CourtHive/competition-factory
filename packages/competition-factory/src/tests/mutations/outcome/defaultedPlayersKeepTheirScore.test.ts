import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
  DOUBLE_ELIMINATION,
  ROUND_ROBIN,
  LUCKY_DRAW,
} from '@Constants/drawDefinitionConstants';
import {
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  IN_PROGRESS,
  DEFAULTED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'defaulted-players-keep-their-score';
const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
const points = { sets, scoreStringSide1: '3-1', scoreStringSide2: '1-3' };

function generate(drawType: string, eventType: string) {
  const team = eventType === TEAM && { tieFormat: resolveTieFormat('DOMINANT_DUO'), eventType };
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, ...team }],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const first = () => defined((engine.allDrawMatchUps({ drawId }).matchUps ?? []).find((m) => m.roundNumber === 1));
  return () => (eventType === TEAM ? defined(first().tieMatchUps)[0] : first());
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

afterEach(() => vi.restoreAllMocks());

describe.each([SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, DOUBLE_ELIMINATION, ROUND_ROBIN, LUCKY_DRAW])(
  '%s',
  (drawType) => {
    describe.each([SINGLES, TEAM])('%s', (eventType) => {
      it.each([DOUBLE_DEFAULT, DEFAULTED, RETIRED] as const)(
        'a match at 3-1 keeps the points on a %s',
        (matchUpStatus) => {
          const winner = matchUpStatus === DOUBLE_DEFAULT ? {} : { winningSide: 1 };
          const outcome: MatchUpOutcome = { matchUpStatus, ...winner };
          for (const sent of [outcome, { ...outcome, score: points }]) {
            const match = generate(drawType, eventType);
            enter(match().matchUpId, { matchUpStatus: IN_PROGRESS, score: points });
            const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
            enter(match().matchUpId, sent);
            expect(match()).toMatchObject({ matchUpStatus, score: points });
            expect(recorder).not.toHaveBeenCalled();
          }
        },
      );

      it('a double default can bring its points, and an empty score removes them', () => {
        const match = generate(drawType, eventType);
        enter(match().matchUpId, { matchUpStatus: DOUBLE_DEFAULT, score: points });
        expect(match()).toMatchObject({ matchUpStatus: DOUBLE_DEFAULT, score: points });

        const other = generate(drawType, eventType);
        enter(other().matchUpId, { matchUpStatus: IN_PROGRESS, score: points });
        enter(other().matchUpId, { matchUpStatus: DOUBLE_DEFAULT, score: { sets: [] } });
        expect(other()).not.toHaveProperty('score');
      });

      it.each([DOUBLE_WALKOVER, WALKOVER] as const)('a %s says nothing was played', (matchUpStatus) => {
        const match = generate(drawType, eventType);
        enter(match().matchUpId, { matchUpStatus: IN_PROGRESS, score: points });
        enter(match().matchUpId, { matchUpStatus, ...(matchUpStatus === WALKOVER && { winningSide: 1 }) });
        expect(match().matchUpStatus).toBe(matchUpStatus);
        expect(match()).not.toHaveProperty('score');
      });
    });
  },
);
