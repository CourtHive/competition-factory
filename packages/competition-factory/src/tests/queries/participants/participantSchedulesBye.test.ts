import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { BYE } from '@Constants/matchUpStatusConstants';

it('lists a matchUp reached through a BYE once, among the matchUps the participant is in', () => {
  const startDate = '2026-03-01';
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    tournamentAttributes: { startDate, endDate: '2026-03-08' },
    drawProfiles: [{ drawSize: 8, participantsCount: 7 }],
    setState: true,
  });

  const matchUps = tournamentEngine.allTournamentMatchUps().matchUps ?? [];
  const byeMatchUp = matchUps.find((matchUp) => matchUp.roundNumber === 1 && matchUp.matchUpStatus === BYE);
  const advancedParticipantId = byeMatchUp?.sides?.find((side) => side.participantId)?.participantId;
  expect(advancedParticipantId).toBeDefined();

  // the second round is scheduled while its first-round sources, other than the BYE, are still to be played
  const secondRound = matchUps.filter((matchUp) => matchUp.roundNumber === 2);
  for (const { matchUpId } of secondRound) {
    const result = tournamentEngine.addMatchUpScheduledDate({ scheduledDate: startDate, matchUpId, drawId });
    expect(result.success).toEqual(true);
  }

  const { participantSchedules } = tournamentEngine.getParticipantSchedules();
  const advanced = participantSchedules?.find(({ participant }) => participant.participantId === advancedParticipantId);
  const reached = secondRound.find((matchUp) => matchUp.sides?.some((s) => s.participantId === advancedParticipantId));

  // the participant is in the matchUp the BYE led to: it is not one they may yet reach
  expect(advanced?.matchUps.map(({ matchUpId }) => matchUpId)).toEqual([reached?.matchUpId]);
  expect(advanced?.potentialMatchUps).toEqual([]);

  // every other participant has a first-round matchUp to play, and may yet reach one scheduled second-round matchUp
  const others = participantSchedules?.filter(({ participant }) => participant.participantId !== advancedParticipantId);
  expect(others?.length).toEqual(6);
  others?.forEach((schedule) => {
    expect(schedule.matchUps).toEqual([]);
    expect(schedule.potentialMatchUps.length).toEqual(1);
  });
});
