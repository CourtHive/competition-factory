import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const DATE = '2026-03-02';

/**
 * A matchUp detail with no schedule, and no schedule for the batch, has nothing to write: its plan refuses it. Beside
 * another detail of the same draw, the played-order check read its missing schedule and threw instead.
 */
it('a matchUp detail without a schedule is refused, not thrown, beside another of its draw', () => {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], startDate: DATE, setState: true });
  const [first, second] = tournamentEngine.allTournamentMatchUps().matchUps;

  const result: any = tournamentEngine.bulkScheduleTournamentMatchUps({
    matchUpDetails: [
      { matchUpId: first.matchUpId },
      { matchUpId: second.matchUpId, schedule: { scheduledDate: DATE } },
    ],
  });
  expect(result.error).toEqual(INVALID_VALUES);

  // the same refusal a detail without a schedule meets on its own
  const alone: any = tournamentEngine.bulkScheduleTournamentMatchUps({
    matchUpDetails: [{ matchUpId: first.matchUpId }],
  });
  expect(alone.error).toEqual(INVALID_VALUES);
});
