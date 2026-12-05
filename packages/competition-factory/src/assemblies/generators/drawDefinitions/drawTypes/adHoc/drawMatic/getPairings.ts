import { getParticipantPairingValues } from './getParticipantPairingValues';
import { generateCandidate } from './generateCandidate';
import { getSideRatings } from './getSideRatings';
import { randomSource } from '@Tools/prng';

import type { Participant, EventTypeUnion } from '@Types/tournamentTypes';
import type { DrawMaticRatings } from './generateDrawMaticRound';
import type { getPairingsData } from './getPairingsData';

type PairingsArgs = ReturnType<typeof getPairingsData> & {
  tournamentParticipants: Participant[];
  individualIdsMap?: Record<string, string[]>;
  valueObjects: Record<string, number>;
  adHocRatings?: DrawMaticRatings;
  maxIterations: number;
  minimizeDelta?: boolean;
  eventType?: EventTypeUnion;
  scaleName?: string;
  salted?: number | boolean;
  random?: () => number;
};

export function getPairings(params: PairingsArgs) {
  const {
    tournamentParticipants,
    adHocRatings = {},
    possiblePairings, // participant keyed; provides array of possible opponents
    individualIdsMap, // participantId -> individualParticipantIds; one person cannot play twice in a round
    uniquePairings, // hashes of all possible participantId pairings
    maxIterations,
    minimizeDelta, // useful for the first round
    deltaObjects, // difference in rating between paired participants
    valueObjects, // calculated value of a pairing of participants, used for sorting pairings
    eventType,
    scaleName,
    salted,
  } = params;

  // modify valueObjects by ratings ratingsDifference squared
  // update deltaObjects to reflect the current difference between participant's ratings
  uniquePairings.forEach((pairing) => {
    const ratings = getSideRatings({
      tournamentParticipants,
      adHocRatings,
      scaleName,
      eventType,
      pairing,
    });

    const salting = (typeof salted === 'number' && salted) || 0.5;

    const rng = params.random ?? randomSource();
    const salt = (salted && (Math.round(rng()) ? salting : salting * -1)) || 0;
    const ratingsDifference = Math.abs(ratings[0] - ratings[1]) + salt;
    const pairingDelta = Math.abs(ratings[0] - ratings[1]);
    deltaObjects[pairing] = pairingDelta;

    if (!valueObjects[pairing]) valueObjects[pairing] = 0;
    valueObjects[pairing] += ratingsDifference ? Math.pow(ratingsDifference, 2) : 0;
  });

  /**
   * valueSortedPairings are uniquePairings sorted by the ratings difference of the pairings, lowest to highest
   */
  const valueSortedPairings = uniquePairings
    .map((pairing) => ({ pairing, value: valueObjects[pairing] }))
    .sort((a, b) => a.value - b.value);

  /**
   * pairingValues is keyed by participantId and provides a value-sorted array of pairings for each participantId
   * 'actorId': [
        { opponent: 'potentialId1', value: 1 },
        { opponent: 'potentialId2', value: 1 },
   */
  const { pairingValues } = getParticipantPairingValues({
    possiblePairings,
    valueObjects,
  });

  const { candidate, candidatesCount, deltaCandidate, iterations } = generateCandidate({
    random: params.random,
    valueSortedPairings,
    individualIdsMap,
    maxIterations,
    pairingValues,
    deltaObjects,
    valueObjects,
  });

  const { participantIdPairings } = minimizeDelta ? deltaCandidate : candidate;

  return {
    participantIdPairings,
    candidatesCount,
    deltaCandidate,
    iterations,
    candidate,
  };
}
