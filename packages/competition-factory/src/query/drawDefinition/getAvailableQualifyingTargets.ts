import { getStructureRoundProfile } from '@Query/structure/getStructureRoundProfile';
import { positionedParticipantIds } from '@Helpers/entries/qualifyingSiblings';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getLinkQualifiersCount } from './getQualifiersCount';
import { isValidForQualifying } from './isValidForQualifying';
import { getPositionAssignments } from './positionsGetter';
import { findStructure } from '@Acquire/findStructure';
import { getStructureLinks } from './linkGetter';

// constants and types
import { MISSING_DRAW_DEFINITION, MISSING_STRUCTURE_ID } from '@Constants/errorConditionConstants';
import { DrawDefinition, DrawLink, Structure } from '@Types/tournamentTypes';
import { DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { LOSER, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { ResultType } from '@Types/factoryTypes';

export type QualifyingTarget = {
  roundNumber: number;
  drawPositionsCount: number; // positions that ENTER the structure in this round
  unfilledPositionsCount: number; // of those, positions with neither participant nor bye
  qualifierPositionsCount: number; // of those, positions marked `qualifier` (reserved for qualifiers, link or no link)
  unplacedDirectEntriesCount: number; // round 1 only: direct entries in the draw not yet positioned
  placedQualifiersCount: number; // of those, positions already holding a participant who entered through qualifying
  owedQualifiers: number; // the larger of promised and reserved, less those placed: each still needs an open position
  feedingStructures: { structureId: string; structureName?: string; qualifiersCount: number; placeholder: boolean }[];
  promisedQualifiers: number; // sent into this round by real qualifying structures
  reservedQualifiers: number; // reserved by placeholder links (source round 0); a real structure consumes them
  structuralCapacity: number; // drawPositionsCount - promisedQualifiers: the rule attachQualifyingStructure enforces
  remainingCapacity: number; // unfilled - owed - unplaced direct entries: the positions a new qualifier could take today
  // the most qualifiers a new qualifying structure may send into this round: what attachQualifyingStructure accepts.
  // structuralCapacity, except in a round already fed by a qualifying structure whose structure has participants
  // placed: there, the round's open positions (qualifier positions not yet filled and positions since vacated, neither
  // participant nor bye) less the qualifiers its feeding structures have yet to send
  availableQualifiersCount: number;
};

type GetAvailableQualifyingTargetsArgs = {
  drawDefinition: DrawDefinition;
  structureId: string;
};

/**
 * The rounds of a structure that qualifying structures may feed, with the room each one has.
 *
 * Several qualifying structures may feed the same round as long as the qualifiers they produce, in
 * aggregate, do not exceed the drawPositions that round has. Round 1 is always a
 * candidate; a feed round is a candidate unless a LOSER link already fills it.
 *
 * `availableQualifiersCount` is the rule `attachQualifyingStructure` enforces. `remainingCapacity` is the room a
 * new qualifying structure actually has today: a position holding a participant or a bye is not room
 * (a main whose positions are all filled has no space for qualifiers), and a qualifier
 * already placed is counted once, against the promise it fulfils, not again as an occupied position.
 */
export function getAvailableQualifyingTargets({
  drawDefinition,
  structureId,
}: GetAvailableQualifyingTargetsArgs): ResultType & { valid?: boolean; targets?: QualifyingTarget[] } {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!structureId) return { error: MISSING_STRUCTURE_ID };

  const structureResult = findStructure({ drawDefinition, structureId });
  if (structureResult.error) return structureResult;
  const structure = structureResult.structure as Structure;

  const { valid } = isValidForQualifying({ drawDefinition, structureId });
  const inbound: DrawLink[] = getStructureLinks({ drawDefinition, structureId }).links?.target ?? [];
  const loserFedRounds = new Set(
    inbound.filter((link) => link.linkType === LOSER).map((link) => link.target.roundNumber),
  );

  const positionAssignments = getPositionAssignments({ structure }).positionAssignments ?? [];
  const assignedParticipantIds = new Set(positionAssignments.map((pa) => pa.participantId).filter(Boolean));
  const unfilled = (drawPositions: number[]) =>
    positionAssignments.filter((pa) => drawPositions.includes(pa.drawPosition) && !pa.participantId && !pa.bye).length;
  const qualifierMarked = (drawPositions: number[]) =>
    positionAssignments.filter((pa) => drawPositions.includes(pa.drawPosition) && pa.qualifier).length;

  // a placed qualifier keeps the QUALIFYING entry it qualified through; no MAIN entry is added for it
  const qualifyingEntrantIds = new Set(
    (drawDefinition.entries ?? [])
      .filter((entry) => entry.entryStage === QUALIFYING)
      .map((entry) => entry.participantId),
  );
  const placedQualifiers = (drawPositions: number[]) =>
    positionAssignments.filter(
      (pa) => drawPositions.includes(pa.drawPosition) && pa.participantId && qualifyingEntrantIds.has(pa.participantId),
    ).length;

  const stage = structure.stage;
  const unplacedDirectEntriesCount = (drawDefinition.entries ?? []).filter(
    (entry) =>
      (entry.entryStage ?? 'MAIN') === stage &&
      entry.entryStatus &&
      DIRECT_ENTRY_STATUSES.includes(entry.entryStatus) &&
      !assignedParticipantIds.has(entry.participantId),
  ).length;

  // drawPositions by the round in which they ENTER the structure
  const entryPositionsByRound: { [roundNumber: number]: number[] } = {};
  if (structuresOf(structure)) {
    entryPositionsByRound[1] = positionAssignments.map((pa) => pa.drawPosition);
  } else {
    const { roundProfile } = getStructureRoundProfile({ drawDefinition, structureId });
    const seen = new Set<number>();
    for (const roundNumber of Object.keys(roundProfile ?? {})
      .map(Number)
      .sort((a, b) => a - b)) {
      const drawPositions: number[] = (roundProfile?.[roundNumber]?.drawPositions ?? []).filter(
        (drawPosition) => drawPosition && !seen.has(drawPosition),
      );
      drawPositions.forEach((drawPosition) => seen.add(drawPosition));
      if (roundNumber === 1 || drawPositions.length) entryPositionsByRound[roundNumber] = drawPositions;
    }
    entryPositionsByRound[1] ??= [];
  }

  const targets: QualifyingTarget[] = Object.entries(entryPositionsByRound)
    .map(([round, drawPositions]) => ({ roundNumber: Number(round), drawPositions }))
    .filter(({ roundNumber }) => !loserFedRounds.has(roundNumber))
    .map(({ roundNumber, drawPositions }) => {
      const feedingLinks = inbound.filter(
        (link) =>
          link.linkType !== LOSER &&
          (link.target.roundNumber ?? 1) === roundNumber &&
          findStructure({ drawDefinition, structureId: link.source.structureId }).structure?.stage === QUALIFYING,
      );
      const feedingStructures = feedingLinks.map((link) => {
        const source = findStructure({ drawDefinition, structureId: link.source.structureId }).structure;
        return {
          qualifiersCount: getLinkQualifiersCount({ drawDefinition, link }),
          structureName: source?.structureName,
          structureId: link.source.structureId,
          placeholder: link.source.roundNumber === 0,
        };
      });
      const promisedQualifiers = feedingStructures
        .filter((f) => !f.placeholder)
        .reduce((sum, f) => sum + f.qualifiersCount, 0);
      const reservedQualifiers = feedingStructures
        .filter((f) => f.placeholder)
        .reduce((sum, f) => sum + f.qualifiersCount, 0);
      const unfilledPositionsCount = unfilled(drawPositions);
      const placedQualifiersCount = placedQualifiers(drawPositions);
      // a real structure consumes a placeholder's reservation, so the two never add
      const owedQualifiers = Math.max(0, Math.max(promisedQualifiers, reservedQualifiers) - placedQualifiersCount);
      const unplaced = roundNumber === 1 ? unplacedDirectEntriesCount : 0;
      const structuralCapacity = Math.max(0, drawPositions.length - promisedQualifiers);
      const qualifierPositionsCount = qualifierMarked(drawPositions);
      // a round already fed, in a structure with participants placed, has only its open positions left to share: the
      // qualifier positions not yet filled and the positions vacated since (a withdrawal leaves neither participant
      // nor bye), less the qualifiers its feeding structures have yet to send. A qualifier position holding a
      // qualifier of a structure since removed is taken, and is not one the remaining structures' qualifiers fill.
      const closedToStructure = promisedQualifiers > 0 && assignedParticipantIds.size > 0;
      const feederParticipantIds = new Set(
        feedingLinks
          .filter((link) => link.source.roundNumber !== 0)
          .flatMap((link) => {
            const source = findStructure({ drawDefinition, structureId: link.source.structureId }).structure;
            return source ? positionedParticipantIds(source) : [];
          }),
      );
      const placedFromFeedersCount = positionAssignments.filter(
        (pa) =>
          drawPositions.includes(pa.drawPosition) && pa.participantId && feederParticipantIds.has(pa.participantId),
      ).length;
      return {
        availableQualifiersCount: closedToStructure
          ? Math.max(0, unfilledPositionsCount - Math.max(0, promisedQualifiers - placedFromFeedersCount))
          : structuralCapacity,
        remainingCapacity: Math.max(0, unfilledPositionsCount - owedQualifiers - unplaced),
        qualifierPositionsCount,
        structuralCapacity,
        unplacedDirectEntriesCount: unplaced,
        placedQualifiersCount,
        owedQualifiers,
        drawPositionsCount: drawPositions.length,
        unfilledPositionsCount,
        promisedQualifiers,
        reservedQualifiers,
        feedingStructures,
        roundNumber,
      };
    });

  return { valid, targets };
}
