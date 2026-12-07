import { chunkArray, generateRange, overlap, randomPop, shuffleArray } from '@Tools/arrays';
import { getDrawPosition } from '@Functions/global/extractors';
import { ensureInt } from '@Tools/ensureInt';

// constants and types
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { PositionAssignment } from '@Types/tournamentTypes';

type DrawPreferenceArgs = {
  positionAssignments: PositionAssignment[];
  participantFactors: Record<string, { preferences: number[] }>;
  random?: () => number;
};
type PositionPreferenceResult = {
  drawPositionResolutions: Record<string, string>;
  report: { chunkResolution: Record<number, number>; randomAssignment?: number; unplacedParticipantIds?: string[] };
  error?: undefined;
};

/**
 *
 * Provides an algorithmic approach to assigning drawPositions based on participant nomination of an arbitrary number of preferred positions.
 *
 * Resolves drawPositions for each structure participant based on arrays of preferred drawPositions
 * Can be used iteratively by including different collections of participantIds in each invocation
 *
 * Simple use case would be to pre-position all seeded participants, then pass all remaining participants
 * with their preferences into `resolveDrawPositions`
 *
 * Variations could include grouping participants into quarters based on rankings/ratings
 * and resolving drawPositions for each group in a sequence which gives preference to higher ranked/rated participants
 *
 * @param {object} participantFactors - { [participantId]: { preferences: [1, 2, 3] }} - the length of the preference array is arbitrary
 * @param {object[]} positionAssignments - object from target structure containing any already assigned positions
 * @returns {object} drawPositionResolutions = { [drawPosition]: participantId }
 *
 * ACKNOWLEDGEMENT: Inspired by commentary from Shannon Wrege relating to the ITA Kickoff Weekend draft
 */

export function resolveDrawPositions(params: DrawPreferenceArgs): PositionPreferenceResult;
// eslint-disable-next-line no-redeclare -- overload implementation
export function resolveDrawPositions({ positionAssignments, participantFactors, random }: DrawPreferenceArgs) {
  if (!participantFactors || !positionAssignments) return { error: MISSING_VALUE };
  // create an array of all drawPositions in the target structure
  const drawPositions = positionAssignments.map(({ drawPosition }) => drawPosition);
  const unassignedDrawPositions = positionAssignments
    .filter((assignment) => !assignment.participantId && !assignment.bye && !assignment.qualifier)
    .map(getDrawPosition);

  // only unassigned positions can be awarded: a preference naming an occupied position, or one the structure does not
  // have, is dropped before any preference is resolved
  const available = new Set(unassignedDrawPositions);
  let participantPreferences: Record<string, { preferences: number[] }> = Object.fromEntries(
    Object.entries(participantFactors).map(([participantId, { preferences }]) => [
      participantId,
      { preferences: (preferences ?? []).filter((drawPosition) => available.has(drawPosition)) },
    ]),
  );

  let drawPositionResolutions: Record<string, string> | undefined;
  let remainingPreferences: boolean | undefined = true;
  // first attempt to resolve prioritized preferred drawPositions, e.g. first, second, third preference
  while (remainingPreferences) {
    ({ drawPositionResolutions, remainingPreferences, participantPreferences } = resolvePreferences({
      participantPreferences,
      drawPositionResolutions,
      random,
    }));
  }

  // The first pass always runs and returns its resolution map, even when no one has a preference.
  const resolvedDrawPositions = new Set(Object.keys(drawPositionResolutions!).map((dp) => ensureInt(dp)));
  let remainingDrawPositions = unassignedDrawPositions.filter(
    (drawPosition) => !resolvedDrawPositions.has(drawPosition),
  );
  let unresolvedParticipantIds = Object.keys(participantPreferences);

  // now see if any of the remaining drawPositions are paired with original preferences
  // then see if any of the remaining drawPositions are in groups of 4, 8, 16 & etc.
  // so that the original preferences influence placement as much as possible

  const getBaseLog = (x: number, y: number) => Math.log(y) / Math.log(x);
  const chunkSizes = generateRange(1, getBaseLog(2, drawPositions?.length || 0) + 1).map((i) => Math.pow(2, i));

  const chunkResolution: Record<number, number> = {};
  for (const chunkSize of chunkSizes) {
    const targetChunks = chunkArray(drawPositions, chunkSize).filter((chunk) => overlap(chunk, remainingDrawPositions));
    const chunkMap: Record<string, string[]> = {};
    unresolvedParticipantIds.forEach((participantId) => {
      targetChunks.forEach((chunk) => {
        const chunkSignature = chunk.join('|');
        const hasOverlap = overlap(chunk, participantFactors[participantId].preferences ?? []);
        if (hasOverlap) {
          if (!chunkMap[chunkSignature]) chunkMap[chunkSignature] = [];
          chunkMap[chunkSignature].push(participantId);
        }
      });
    });
    const chunkSignatures = shuffleArray(Object.keys(chunkMap), random);
    chunkSignatures.forEach((chunkSignature) => {
      const candidates = chunkMap[chunkSignature].filter((participantId) =>
        unresolvedParticipantIds.includes(participantId),
      );
      while (candidates.length) {
        const participantId = randomPop(candidates, random)!;
        const drawPositions = chunkSignature
          .split('|')
          .map((dp) => ensureInt(dp))
          .filter((drawPosition) => remainingDrawPositions.includes(ensureInt(drawPosition)));
        if (drawPositions.length) {
          const drawPosition = randomPop(drawPositions, random)!;
          remainingDrawPositions = remainingDrawPositions.filter((dp) => dp !== drawPosition);
          unresolvedParticipantIds = unresolvedParticipantIds.filter((id) => id !== participantId);
          drawPositionResolutions![drawPosition] = participantId;
          const chunkSize = chunkSignature.split('|').length;
          if (!chunkResolution[chunkSize]) chunkResolution[chunkSize] = 0;
          chunkResolution[chunkSize] += 1;
        }
      }
    });
    if (!remainingDrawPositions.length) break;
  }

  const report: PositionPreferenceResult['report'] = {
    chunkResolution,
  };

  // finally, if not all participantIds are resolved, assign at random
  if (unresolvedParticipantIds.length) {
    // more entrants than free positions leaves some unplaced: they are named, and only actual placements are counted
    const unplacedParticipantIds: string[] = [];
    let randomAssignment = 0;
    unresolvedParticipantIds.forEach((participantId) => {
      const drawPosition = randomPop(remainingDrawPositions, random);
      if (drawPosition) {
        drawPositionResolutions![drawPosition] = participantId;
        randomAssignment += 1;
      } else {
        unplacedParticipantIds.push(participantId);
      }
    });
    report.randomAssignment = randomAssignment;
    if (unplacedParticipantIds.length) report.unplacedParticipantIds = unplacedParticipantIds;
  }

  return { drawPositionResolutions, report } as PositionPreferenceResult;
}

function resolvePreferences({
  participantPreferences,
  drawPositionResolutions = {},
  random,
}: {
  participantPreferences: Record<string, { preferences: number[] }>;
  drawPositionResolutions?: Record<string, string>;
  random?: () => number;
}) {
  // for all participantPreferences create a map of drawPositions to arrays of participantIds which have the drawPosition as first preference
  const drawPositionsMap = Object.keys(participantPreferences).reduce<Record<string, string[]>>(
    (dpm, participantId) => {
      const pp = participantPreferences[participantId];
      const firstPreference = pp.preferences[0];
      // there may be no preferences left!
      if (firstPreference) {
        if (!dpm[firstPreference]) dpm[firstPreference] = [];
        dpm[firstPreference].push(participantId);
      }
      return dpm;
    },
    {},
  );

  // select the drawPositions for which there is the least overlap in preferences
  // e.g. in the first pass expect there to be drawPositions for which there is no contention
  const minimumContentionCount = Math.min(
    ...Object.values(drawPositionsMap)
      .filter((f) => f.length)
      .map((v) => v.length),
  );
  const minimumContentionPositions = Object.keys(drawPositionsMap).filter(
    (drawPosition) =>
      drawPositionsMap[drawPosition].length &&
      minimumContentionCount &&
      drawPositionsMap[drawPosition].length === minimumContentionCount,
  );

  // award selected drawPositions to one of the contenders at random
  minimumContentionPositions.forEach((position) => {
    const candidates = drawPositionsMap[position];
    const selectedParticipantId = randomPop(candidates, random)!;
    // preferences were filtered to unassigned positions on entry, so the awarded position is free and in the draw
    drawPositionResolutions[position] = selectedParticipantId;
    // remove resolved participantIds from preferences
    delete participantPreferences[selectedParticipantId];
  });

  // now filter resolved positions from every participant's preferences
  // this has the effect of promoting preferences if first preferences are no longer available
  let remainingPreferences: true | undefined;
  Object.values(participantPreferences).forEach((pd) => {
    pd.preferences = pd.preferences.filter((dp) => {
      const notResolved = !minimumContentionPositions.includes(dp.toString());
      if (notResolved) remainingPreferences = true;
      return notResolved;
    });
  });

  return {
    drawPositionResolutions,
    remainingPreferences,
    participantPreferences,
  };
}
