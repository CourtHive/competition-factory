import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const schedule = { scheduledDate: '2026-12-26', scheduledTime: '09:30' };
const drawId = 'line-schedule';

const dual = () =>
  defined((engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find((matchUp) => matchUp.tieMatchUps));
const line = (index: number) => defined(dual().tieMatchUps)[index];

function enter(index: number, outcome?: MatchUpOutcome, scheduled?: typeof schedule) {
  const result = engine.setMatchUpStatus({ matchUpId: line(index).matchUpId, schedule: scheduled, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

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
        drawType: SINGLE_ELIMINATION,
        eventType: TEAM,
        drawSize: 4,
        drawId,
      },
    ],
    startDate: '2026-12-25',
    endDate: '2026-12-31',
    nonRandom: 9,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
});
afterEach(() => vi.restoreAllMocks());

// The number of lines already won decides what the call does to the dual around it.
it.each<[string, number, number, MatchUpOutcome | undefined, string]>([
  ['on its own', 0, 0, undefined, TO_BE_PLAYED],
  ['with a first result', 0, 0, { winningSide: 1 }, IN_PROGRESS],
  ['with the result that decides the dual', 1, 1, { winningSide: 1 }, COMPLETED],
  ['with the clear that reopens the dual', 2, 1, { matchUpStatus: TO_BE_PLAYED }, IN_PROGRESS],
])('a line takes its schedule %s', (_name, won, index, outcome, status) => {
  for (let i = 0; i < won; i++) enter(i, { winningSide: 1 });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(index, outcome, schedule);
  expect(recorder).not.toHaveBeenCalled();
  expect(line(index).schedule).toMatchObject(schedule);
  expect(line(index).winningSide).toBe(outcome?.winningSide);
  expect(line(2).schedule?.scheduledTime).toBeUndefined();
  expect(dual().schedule?.scheduledTime).toBeUndefined();
  expect(dual().matchUpStatus).toBe(status);
});
