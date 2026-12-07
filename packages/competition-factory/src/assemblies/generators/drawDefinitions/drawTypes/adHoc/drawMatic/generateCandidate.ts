import { chunkArray, randomPop, shuffleArray } from '@Tools/arrays';
import { stringSort } from '@Functions/sorters/stringSort';
import { randomSource } from '@Tools/prng';

type ValuedPairing = { pairing: string; value: number };

type GenerateCandidateArgs = {
  // participantId -> individualParticipantIds; when absent each participant occupies only itself
  individualIdsMap?: Record<string, string[]>;
  valueSortedPairings: ValuedPairing[];
  deltaObjects: { [key: string]: number };
  valueObjects: { [key: string]: number };
  random?: () => number;
  maxIterations: number;
  pairingValues: { [key: string]: { opponent: string; value: number }[] };
};

export function generateCandidate({
  maxIterations = 4000, // cap the processing intensity of the candidate generator
  valueSortedPairings, // pairings sorted by value from low to high
  individualIdsMap,
  pairingValues,
  valueObjects,
  deltaObjects,
  random,
}: GenerateCandidateArgs) {
  const rng = random ?? randomSource();
  const pairingValueMap = Object.assign({}, ...valueSortedPairings.map((rm) => ({ [rm.pairing]: rm.value })));

  const actors = Object.keys(pairingValues);
  let proposedCandidates: ReturnType<typeof roundCandidate>[] = [];

  // generate an initial candidate value with no stipulated pairings
  const initialProposal = roundCandidate({
    actorsCount: actors.length,
    valueSortedPairings,
    individualIdsMap,
    pairingValueMap,
    deltaObjects,
    valueObjects,
    random,
  });

  const candidateHashes: string[] = [candidateHash(initialProposal)];
  proposedCandidates.push(initialProposal);
  let lowCandidateValue = initialProposal.value;
  let mostPairings = pairingsCount(initialProposal);
  let deltaCandidate = initialProposal;

  // iterations is the number of loops over valueSortedPairings
  let candidatesCount = 1; // initial proposal
  let iterations = 0;

  let opponentCount = actors.length;
  let calculatedIterations;

  // calculate the number of opponents to consider for each participantId
  do {
    opponentCount -= 1;
    calculatedIterations = actors.length * pairingValues[actors[0]].length;
  } while (calculatedIterations > maxIterations && opponentCount > 5);

  // keep track of proposed pairings
  const stipulatedPairs: string[] = [];

  // for each actor generate a roundCandidate using opponentCount of pairing values
  actors.forEach((actor) => {
    const participantIdPairings = pairingValues[actor];

    // opponentCount limits the number of opponents to consider
    participantIdPairings.slice(0, opponentCount).forEach((pairing) => {
      iterations += 1;
      const stipulatedPair = pairingHash(actor, pairing.opponent);

      if (!stipulatedPairs.includes(stipulatedPair)) {
        const proposed = roundCandidate({
          // each roundCandidate starts with stipulated pairings
          stipulated: [[actor, pairing.opponent]],
          actorsCount: actors.length,
          valueSortedPairings,
          individualIdsMap,
          pairingValueMap,
          deltaObjects,
          valueObjects,
          random,
        });

        // ensure no duplicate candidates are considered
        if (!candidateHashes.includes(candidateHash(proposed))) {
          candidateHashes.push(candidateHash(proposed));
          proposedCandidates.push(proposed);

          const { maxDelta, value } = proposed;
          const proposedPairings = pairingsCount(proposed);
          const deltaPairings = pairingsCount(deltaCandidate);

          if (
            proposedPairings > deltaPairings ||
            (proposedPairings === deltaPairings && maxDelta < deltaCandidate.maxDelta)
          )
            deltaCandidate = proposed;

          // A candidate that schedules more matchUps is better regardless of value. When entrants share
          // individuals, some pairings exclude others and candidates differ in size; a smaller candidate
          // sums fewer values and would otherwise always look cheapest. When every candidate is the same
          // size this reduces to the value comparison alone.
          if (proposedPairings > mostPairings) {
            mostPairings = proposedPairings;
            lowCandidateValue = value;
          } else if (
            proposedPairings === mostPairings &&
            (value < lowCandidateValue || (value === lowCandidateValue && Math.round(rng()))) // randomize if equivalent values
          ) {
            lowCandidateValue = value;
          }

          stipulatedPairs.push(stipulatedPair);
          candidatesCount += 1;
        }
      }
    });
    proposedCandidates = proposedCandidates.filter(
      (proposed) => pairingsCount(proposed) === mostPairings && Math.abs(proposed.value - lowCandidateValue) < 5,
    );
  });

  proposedCandidates.sort((a, b) => a.maxDiff - b.maxDiff);
  const candidate = randomPop(proposedCandidates, random)!;

  return {
    candidatesCount,
    deltaCandidate,
    maxIterations,
    iterations,
    candidate,
  };
}

function pairingsCount(candidate: DrawMaticCandidate) {
  return candidate.participantIdPairings.length;
}

// a candidate's identity is its set of pairs; serialized as nested lists, so no entrant ID can blur two candidates.
// Each pair is sorted as a copy: hashing must not reorder the candidate's own pairings.
function candidateHash(candidate: DrawMaticCandidate) {
  return JSON.stringify(
    candidate.participantIdPairings.map(({ participantIds }) => JSON.stringify([...participantIds].sort())).sort(),
  );
}

type RoundCandiateArgs = {
  individualIdsMap?: Record<string, string[]>;
  pairingValueMap: { [key: string]: number };
  valueSortedPairings: ValuedPairing[];
  random?: () => number;
  actorsCount: number;
  stipulated?: string[][];
  deltaObjects: { [key: string]: number };
  valueObjects: { [key: string]: number };
};

/** one proposed round: its pairings by value, their total and the largest rating delta and value among them */
export type DrawMaticCandidate = {
  value: number;
  participantIdPairings: { participantIds: string[]; value: number }[];
  maxDelta: number;
  maxDiff: number;
};

function roundCandidate({
  valueSortedPairings,
  stipulated = [],
  individualIdsMap,
  pairingValueMap,
  deltaObjects,
  valueObjects,
  actorsCount,
  random,
}: RoundCandiateArgs) {
  const rng = random ?? randomSource();

  // A round occupies people, not entries. A PAIR or TEAM sharing an individual with an entrant already
  // in the round would put that person in two matchUps at once, so each participant occupies its
  // individuals; a participant with none resolved (e.g. no map supplied) occupies only itself.
  const occupants = (participantId: string) => {
    const individualIds = individualIdsMap?.[participantId];
    return individualIds?.length ? individualIds : [participantId];
  };
  const occupied = new Set<string>();
  const occupy = (participantIds: string[]) =>
    participantIds.forEach((id) => occupants(id).forEach((o) => occupied.add(o)));
  const isOccupied = (participantIds: string[]) =>
    participantIds.some((id) => occupants(id).some((o) => occupied.has(o)));

  // the round starts with the stipulated pairing
  stipulated.filter(Boolean).forEach(occupy);

  // aggregates the pairings generated for a roundCandidate
  const participantIdPairings: { participantIds: string[]; value: number }[] = [];

  // candidateValue is the sum of all participantIdPairings in a roundCandidate
  // the winning candidate has the LOWEST total value
  let candidateValue = 0;

  // candidateValue is initialized with any stipulated pairings
  stipulated.filter(Boolean).forEach((participantIds) => {
    const [p1, p2] = participantIds;
    const pairing = pairingHash(p1, p2);
    const value = pairingValueMap[pairing];
    participantIdPairings.push({ participantIds, value });
    candidateValue += pairingValueMap[pairing];
  });

  // valueSortedPairings is an array sorted from lowest value to highest value
  // introduce random shuffling of chunks of valueSortedPairings
  const consideredPairings = chunkArray(valueSortedPairings, actorsCount).flatMap((pairings) =>
    shuffleArray(pairings, random).map((pairing) => ({
      ...pairing,

      value: pairing.value + rng() * Math.round(rng()),
    })),
  );

  // go through the valueSortedPairings (of all possible unique pairings)
  consideredPairings.forEach((rankedPairing) => {
    const participantIds = pairingIds(rankedPairing.pairing);

    if (!isOccupied(participantIds)) {
      occupy(participantIds);
      const value = rankedPairing.value;
      candidateValue += value;
      participantIdPairings.push({ participantIds, value });
    }
  });

  // sort the candidate's proposed pairings by value
  participantIdPairings.sort((a, b) => a.value - b.value);

  // determine the greatest delta in the candidate's pairings
  const maxDelta = participantIdPairings.reduce((p, c) => {
    const [p1, p2] = c.participantIds;
    const hash = pairingHash(p1, p2);
    const delta = deltaObjects[hash];
    return Math.max(delta, p);
  }, 0);

  // determine the greatest diff in the candidate's pairings
  const maxDiff = participantIdPairings.reduce((p, c) => {
    const [p1, p2] = c.participantIds;
    const hash = pairingHash(p1, p2);
    const diff = valueObjects[hash];
    return Math.max(diff, p);
  }, 0);

  return { value: candidateValue, participantIdPairings, maxDelta, maxDiff };
}

/**
 * The key of an unordered pair of entrants: the sorted pair serialized as a two-element list. Any ID may contain any
 * character, so joining IDs with a delimiter could make two different pairs share a key or split one ID into two.
 */
export function pairingHash(id1: string, id2: string) {
  return JSON.stringify([id1, id2].sort(stringSort));
}

/** the two entrant IDs a `pairingHash` key was made from */
export function pairingIds(pairing: string): [string, string] {
  return JSON.parse(pairing);
}
