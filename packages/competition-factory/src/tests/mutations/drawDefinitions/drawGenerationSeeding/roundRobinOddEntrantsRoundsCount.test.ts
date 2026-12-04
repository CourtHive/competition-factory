import { generateRoundRobinPairings } from '@Generators/drawDefinitions/drawTypes/adHoc/roundRobinPairing/generateRoundRobinPairings';
import { getParticipantIds } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getParticipantIds';
import { expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const ids = (count: number) => Array.from({ length: count }, (_, i) => `P-${i + 1}`);

// an odd count of entrants needs n rounds for everyone to meet everyone once, one entrant sitting out each round
it('accepts every round an odd-entrant round robin generates', () => {
  const full: any = generateRoundRobinPairings({ participantIds: ids(5) });
  expect(full.rounds.length).toEqual(5);

  const five: any = generateRoundRobinPairings({ participantIds: ids(5), roundsCount: 5 });
  expect(five.error).toBeUndefined();
  expect(five.rounds).toEqual(full.rounds);

  const double: any = generateRoundRobinPairings({ participantIds: ids(5), encounters: 2, roundsCount: 10 });
  expect(double.error).toBeUndefined();
  expect(double.rounds.length).toEqual(10);

  const tooMany: any = generateRoundRobinPairings({ participantIds: ids(5), roundsCount: 6 });
  expect(tooMany.error).toEqual(INVALID_VALUES);
  expect(tooMany.context.availableRounds).toEqual(5);

  // an even count is unchanged: n - 1 rounds per encounter
  expect(generateRoundRobinPairings({ participantIds: ids(4), roundsCount: 4 }).error).toEqual(INVALID_VALUES);
});

it('allows an ad hoc roundsCount up to the rounds a full round robin of the entrants takes', () => {
  const drawDefinition = {
    entries: ids(5).map((participantId) => ({ participantId, entryStatus: 'DIRECT_ACCEPTANCE' })),
  };
  expect(getParticipantIds({ drawDefinition, roundsCount: 5 }).error).toBeUndefined();
  expect(getParticipantIds({ drawDefinition, roundsCount: 6 }).error).toEqual(INVALID_VALUES);
  expect(getParticipantIds({ drawDefinition, roundsCount: 10, enableDoubleRobin: true }).error).toBeUndefined();
  expect(getParticipantIds({ drawDefinition, roundsCount: 11, enableDoubleRobin: true }).error).toEqual(INVALID_VALUES);

  const evenDrawDefinition = {
    entries: ids(4).map((participantId) => ({ participantId, entryStatus: 'DIRECT_ACCEPTANCE' })),
  };
  expect(getParticipantIds({ drawDefinition: evenDrawDefinition, roundsCount: 3 }).error).toBeUndefined();
  expect(getParticipantIds({ drawDefinition: evenDrawDefinition, roundsCount: 4 }).error).toEqual(INVALID_VALUES);
});
