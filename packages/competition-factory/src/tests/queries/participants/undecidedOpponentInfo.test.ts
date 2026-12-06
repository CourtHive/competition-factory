import { participantHeadToHead } from '../../../analyze/report/headToHead';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// A participant whose next opponent is not yet decided has no opponent: `opponentParticipantInfo` is empty, never
// an entry with an undefined participantId.
it('reports no opponent for a matchUp whose opponent is undecided', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 4, outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }] },
    ],
    setState: true,
  });

  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const final = matchUps.find((matchUp) => matchUp.roundNumber === 2);
  const winnerId = final.sides.find((side) => side.participantId)?.participantId;
  expect(winnerId).toBeDefined();
  expect(final.drawId).toEqual(drawId);

  const { participants, mappedMatchUps } = tournamentEngine.getParticipants({
    withOpponents: true,
    withMatchUps: true,
  });
  const winner = participants.find((participant) => participant.participantId === winnerId);
  const finalEntry = winner.matchUps.find((matchUp) => matchUp.matchUpId === final.matchUpId);
  expect(finalEntry.opponentParticipantInfo).toEqual([]);

  const decided = winner.matchUps.find((matchUp) => matchUp.matchUpId !== final.matchUpId);
  expect(decided.opponentParticipantInfo.length).toEqual(1);
  expect(decided.opponentParticipantInfo[0].participantId).toBeDefined();

  // every reported opponent is a participant
  const reported = participants.flatMap((participant) =>
    participant.matchUps.flatMap((matchUp) => matchUp.opponentParticipantInfo),
  );
  expect(reported.every((info) => typeof info.participantId === 'string')).toEqual(true);

  // a head-to-head over a participant with an undecided matchUp compares only decided opponents
  const loser = participants.find((participant) =>
    participant.matchUps.some((matchUp) => matchUp.matchUpId === decided.matchUpId && !matchUp.participantWon),
  );
  const { h2h } = participantHeadToHead({ participants: [winner, loser], mappedMatchUps });
  expect(h2h[0].won.length).toEqual(1);
  expect(Object.keys(h2h[0].commonOpponents)).not.toContain('undefined');
});
