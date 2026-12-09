import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { ASCENDING, DESCENDING } from '@Constants/sortingConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { INDIVIDUAL, TEAM } from '@Constants/participantConstants';

// `sortOrder` used to be read as a boolean: any value, `ASCENDING` included, sorted highest first.
// The order now comes from the value, and a value that names neither order is refused before any write.

function setup() {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 4 }, setState: true });
  const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } });
  // scale values 1..4, deliberately supplied out of order
  const scaledParticipants = [3, 1, 4, 2].map((scaleValue, i) => ({
    participantId: participants[i].participantId,
    scaleValue,
  }));
  const idOf = (value: number) => scaledParticipants.find(({ scaleValue }) => scaleValue === value)?.participantId;
  return { scaledParticipants, idOf };
}

const firstTeamMembers = () =>
  tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } }).participants[0]
    ?.individualParticipantIds ?? [];

test.each([
  [undefined, 1],
  [ASCENDING, 1],
  [DESCENDING, 4],
])('sortOrder %s puts scale value %i on the first team', (sortOrder, expectedFirstValue) => {
  const { scaledParticipants, idOf } = setup();
  const result = tournamentEngine.scaledTeamAssignment({
    scaleAttributes: sortOrder ? { scaleName: 'X', scaleType: 'RATING', sortOrder } : undefined,
    scaledParticipants,
    teamsCount: 2,
  });
  expect(result.success).toBe(true);
  expect(firstTeamMembers()[0]).toEqual(idOf(expectedFirstValue));
});

test.each([[1], ['descending'], ['']])('sortOrder %j is refused and nothing is written', (sortOrder) => {
  const { scaledParticipants } = setup();
  const before = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } }).participants;

  const result: any = tournamentEngine.scaledTeamAssignment({
    scaleAttributes: { scaleName: 'X', scaleType: 'RATING', sortOrder } as any,
    scaledParticipants,
    teamsCount: 2,
  });
  expect(result.error).toEqual(INVALID_VALUES);
  expect(result.context).toEqual({ sortOrder });

  const after = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } }).participants;
  expect(after).toEqual(before);
});
