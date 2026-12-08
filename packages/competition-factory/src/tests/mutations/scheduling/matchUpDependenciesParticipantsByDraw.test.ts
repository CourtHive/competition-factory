import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

type Dependencies = ReturnType<typeof getMatchUpDependencies>['matchUpDependencies'];

const participantIdsOf = (matchUpDependencies: Dependencies) =>
  Object.fromEntries(
    Object.entries(matchUpDependencies ?? {}).map(([matchUpId, { participantIds }]) => [
      matchUpId,
      [...participantIds].sort(),
    ]),
  );

/**
 * Participant dependencies are read from the participants hydration places on each matchUp. A draw read without
 * context has none, so naming the draw returned no participant dependencies while naming its id among `drawIds` did.
 */
describe('getMatchUpDependencies gives the same participant dependencies however the draw is named', () => {
  for (const eventType of [SINGLES, DOUBLES]) {
    it(eventType, () => {
      const {
        drawIds: [drawId],
        tournamentRecord,
      } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, eventType }], setState: true });
      const drawDefinition = tournamentRecord.events![0].drawDefinitions![0];
      const includeParticipantDependencies = true;

      const byDrawIds = tournamentEngine.getMatchUpDependencies({ includeParticipantDependencies, drawIds: [drawId] });
      const expected = participantIdsOf(byDrawIds.matchUpDependencies);
      const firstRound = Object.values(expected).filter((participantIds) => participantIds.length);
      expect(firstRound.length).toBeGreaterThan(0);

      const byDrawId = tournamentEngine.getMatchUpDependencies({ includeParticipantDependencies, drawId });
      expect(participantIdsOf(byDrawId.matchUpDependencies)).toEqual(expected);

      const withRecord = getMatchUpDependencies({ includeParticipantDependencies, drawDefinition, tournamentRecord });
      expect(participantIdsOf(withRecord.matchUpDependencies)).toEqual(expected);
    });
  }

  it('a draw given without its record still reads its singles participants', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const drawDefinition = tournamentRecord.events![0].drawDefinitions![0];
    const includeParticipantDependencies = true;

    const expected = participantIdsOf(
      tournamentEngine.getMatchUpDependencies({ includeParticipantDependencies, drawIds: [drawId] })
        .matchUpDependencies,
    );
    const drawAlone = getMatchUpDependencies({ includeParticipantDependencies, drawDefinition });
    expect(participantIdsOf(drawAlone.matchUpDependencies)).toEqual(expected);
  });
});
