import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_ACTION } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

const START_DATE = '2026-06-01';

/** A first-round matchUp with one player checked in and nothing else recorded. */
function checkedIn() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], startDate: START_DATE });
  tournamentEngine.setState(tournamentRecord);

  const matchUp = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps[0];
  const { matchUpId } = matchUp;
  const participantId = matchUp.sides[0].participantId;

  const result = tournamentEngine.checkInParticipant({ drawId, matchUpId, participantId });
  expect(result.success).toEqual(true);

  const checkOutAllowed = () => tournamentEngine.getMatchUpCheckInState({ drawId, matchUpId }).checkOutAllowed;
  const checkedInIds = () =>
    tournamentEngine.getCheckedInParticipantIds({
      matchUp: tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: true }).matchUp,
    }).checkedInParticipantIds;

  return { drawId, matchUpId, participantId, checkOutAllowed, checkedInIds };
}

const signals: [string, (ids: { drawId: string; matchUpId: string }) => any][] = [
  [
    'a call to court',
    (ids) => tournamentEngine.setMatchUpCalledAt({ ...ids, calledAt: `${START_DATE}T14:00:00.000Z` }),
  ],
  ['a recorded start', (ids) => tournamentEngine.addMatchUpStartTime({ ...ids, startTime: `${START_DATE}T14:05:00Z` })],
  ['a recorded end', (ids) => tournamentEngine.addMatchUpEndTime({ ...ids, endTime: `${START_DATE}T15:05:00Z` })],
];

describe('a check-out is refused once the match has begun', () => {
  it.each(signals)('%s refuses it, on every path, and writes nothing', (_, record) => {
    const { drawId, matchUpId, participantId, checkOutAllowed, checkedInIds } = checkedIn();
    expect(checkOutAllowed()).toEqual(true);

    expect(record({ drawId, matchUpId }).success).toEqual(true);
    expect(checkOutAllowed()).toEqual(false);

    let result: any = tournamentEngine.checkOutParticipant({ drawId, matchUpId, participantId });
    expect(result.error).toEqual(INVALID_ACTION);
    result = tournamentEngine.setParticipantCheckInState({ drawId, matchUpId, participantId, checkedIn: false });
    expect(result.error).toEqual(INVALID_ACTION);
    result = tournamentEngine.toggleParticipantCheckInState({ drawId, matchUpId, participantId });
    expect(result.error).toEqual(INVALID_ACTION);

    expect(checkedInIds()).toEqual([participantId]);
  });

  it('a planned time is not a signal: the check-out goes through', () => {
    const { drawId, matchUpId, participantId, checkOutAllowed, checkedInIds } = checkedIn();

    let result: any = tournamentEngine.addMatchUpScheduledDate({ drawId, matchUpId, scheduledDate: START_DATE });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addMatchUpScheduledTime({ drawId, matchUpId, scheduledTime: '14:00' });
    expect(result.success).toEqual(true);
    expect(checkOutAllowed()).toEqual(true);

    result = tournamentEngine.checkOutParticipant({ drawId, matchUpId, participantId });
    expect(result).toMatchObject({ ...SUCCESS, checkedOut: true });
    expect(checkedInIds()).toEqual([]);
  });

  it('withdrawing the call allows it again', () => {
    const { drawId, matchUpId, participantId, checkOutAllowed } = checkedIn();

    let result: any = tournamentEngine.setMatchUpCalledAt({
      drawId,
      matchUpId,
      calledAt: `${START_DATE}T14:00:00.000Z`,
    });
    expect(result.success).toEqual(true);
    expect(checkOutAllowed()).toEqual(false);

    result = tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId, calledAt: null });
    expect(result.success).toEqual(true);
    expect(checkOutAllowed()).toEqual(true);

    result = tournamentEngine.checkOutParticipant({ drawId, matchUpId, participantId });
    expect(result).toMatchObject({ ...SUCCESS, checkedOut: true });
  });
});
