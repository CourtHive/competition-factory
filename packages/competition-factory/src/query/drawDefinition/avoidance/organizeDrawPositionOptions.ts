import { analyzeEliminationDrawPositions, analyzeRoundRobinDrawPositions } from './analyzeDrawPositions';

import type { PositionAssignment } from '@Types/tournamentTypes';

type AnalyzedChunk = ReturnType<typeof analyzeEliminationDrawPositions>;

/**
 *
 * @param {string[]} allGroups - group names derived from participant attributes which match policyAttributes
 * @param {number[]} unfilledPositions - drawPositions which have not been assigned a participantid
 * @param {object[]} drawPositionChunks - ranges of drawPositions grouped by levels of separation
 * @param {object[]} positionAssignments - array of assignment objects
 * @param {boolean} isRoundRobin - use round robin draw position analysis
 * @param {string[]} selectedParticipantGroups - names of groups which contain the participantId currently being placed
 *
 * Returns different types of placement options.
 * Similar to analyzeDraawPositions, but aggregates options.
 * Options are arranged from largest to smallest chunk sizes.
 * To achieve maximum separation start with largest chunk sizes.
 *
 * 1. positions which are unassigned
 * 2. unassigned positions which are not paired with any other participantId
 * 3. unassigned positions which are paired and which have no conflicting groupings (groupings to avoid)
 *
 */
export function organizeDrawPositionOptions({
  selectedParticipantGroups,
  participantIdGroups,
  positionAssignments,
  drawPositionChunks,
  unfilledPositions,
  isRoundRobin,
}: {
  participantIdGroups?: Record<string, string[]>;
  positionAssignments: PositionAssignment[];
  selectedParticipantGroups: string[];
  drawPositionChunks: number[][][];
  unfilledPositions: number[];
  isRoundRobin?: boolean;
}) {
  const vettedChunks = drawPositionChunks.map((chunkedDrawPositions: number[][]) => {
    if (isRoundRobin) {
      return analyzeRoundRobinDrawPositions({
        groupsToAvoid: selectedParticipantGroups,
        chunkedDrawPositions,
        participantIdGroups,
        positionAssignments,
        unfilledPositions,
      });
    } else {
      return analyzeEliminationDrawPositions({
        groupsToAvoid: selectedParticipantGroups,
        chunkedDrawPositions,
        participantIdGroups,
        positionAssignments,
        unfilledPositions,
      });
    }
  });

  // each type of vettedChunk is first extracted and filtered...
  // ...then combined with others of the same type and filtered
  if (isRoundRobin) {
    const unassigned = vettedChunks
      .map((chunk: AnalyzedChunk) =>
        chunk.map((grouping) => grouping.unassigned).filter((unassigned) => unassigned?.length),
      )
      .filter((f: number[][]) => f?.length)
      .sort((a: number[][], b: number[][]) => (b.length || 0) - (a.length || 0));
    const unpaired = vettedChunks
      .map((chunk: AnalyzedChunk) => chunk.map((grouping) => grouping.unpaired).filter((unpaired) => unpaired?.length))
      .filter((f: number[][]) => f?.length);
    const pairedNoConflict = vettedChunks
      .map((chunk: AnalyzedChunk) =>
        chunk.map((grouping) => grouping.pairedNoConflict).filter((pairedNoConflict) => pairedNoConflict?.length),
      )
      .filter((f: number[][]) => f?.length)
      .sort((a: number[][], b: number[][]) => (b.length || 0) - (a.length || 0));
    return { unassigned, unpaired, pairedNoConflict };
  } else {
    const unassigned = vettedChunks
      .map((chunk: AnalyzedChunk) =>
        chunk.map((grouping) => grouping.unassigned).filter((unassigned) => unassigned?.length),
      )
      .filter((f: number[][]) => f?.length);
    const unpaired = vettedChunks
      .map((chunk: AnalyzedChunk) => chunk.map((grouping) => grouping.unpaired).filter((unpaired) => unpaired?.length))
      .filter((f: number[][]) => f?.length);
    const pairedNoConflict = vettedChunks
      .map((chunk: AnalyzedChunk) =>
        chunk.map((grouping) => grouping.pairedNoConflict).filter((pairedNoConflict) => pairedNoConflict?.length),
      )
      .filter((f: number[][]) => f?.length);

    return { unassigned, unpaired, pairedNoConflict };
  }
}
