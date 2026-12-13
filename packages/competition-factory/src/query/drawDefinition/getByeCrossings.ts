import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { positionTargets } from '@Query/matchUp/positionTargets';

// constants and types
import type { DrawDefinition, DrawLink, MatchUp, PositionAssignment } from '@Types/tournamentTypes';
import type { TargetIndex } from '@Query/matchUp/targetIndex';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

/**
 * A participant beside a BYE at the SOURCE round of a cross-structure WINNER link, who is not yet standing in the
 * link's target: a BYE advancement that has to cross the link.
 *
 * Within a structure a BYE advances its occupant structurally and `BYE_ADVANCEMENT_MISSING` asks whether it did.
 * Across a link nobody advanced them until `crossLinksThroughByes` (the settle at the end of a propagation) did, and
 * on `dev` before #5269 that settle ran only with the `doubleExitPropagateBye` policy off, so a DOUBLE_ELIMINATION
 * Backdraw champion beside a propagated BYE stood there while the Main final waited, and the census scored the
 * draw clean (w2 9100389). This is the one predicate behind both the settle and the
 * `BYE_ADVANCEMENT_MISSING_ACROSS_LINK` inconsistency, so the two cannot disagree about what must cross.
 *
 * The target is asked, not its structure: in a double elimination the Backdraw champion has played in Main before,
 * and re-enters the final on their own Main drawPosition. A decided target is left alone; the engine does not
 * reopen a result to seat a late arrival, and a check that said otherwise would flag every grand final played
 * before a late BYE appeared. A target whose links cannot be read is an error, never "nothing crosses".
 */
export function getByeCrossing({
  inContextDrawMatchUps,
  drawDefinition,
  assignmentsOf,
  targetIndex,
  matchUp,
  reads,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp: HydratedMatchUp;
  /** one sweep's reading of each structure's assignments (`sweepAssignments`) */
  assignmentsOf?: AssignmentsOf;
  /** an index of this array, for a caller that `reads` */
  targetIndex?: TargetIndex;
  /**
   * the caller only asks whether there is one, of a matchUp of this array: the target and link come back as they
   * stand in the array and the draw, not as copies, and are not to be changed
   */
  reads?: true;
}) {
  if (matchUp.collectionId || !matchUp.winnerMatchUpId) return undefined;
  const occupants = (matchUp.sides ?? []).filter((side) => side.participantId && !side.bye);
  if (occupants.length !== 1 || !matchUpHoldsBye({ drawDefinition, matchUp, assignmentsOf })) return undefined;

  const targetData = positionTargets({
    targetIndex: reads && targetIndex,
    inContextMatchUp: reads && matchUp,
    matchUpId: matchUp.matchUpId,
    asReferences: reads,
    inContextDrawMatchUps,
    drawDefinition,
  });
  // a crossing whose links cannot be read is refused, never read as "nothing crosses"
  if (targetData.error) return targetData;
  const { targetMatchUps, targetLinks } = targetData;
  const winnerMatchUp = targetMatchUps?.winnerMatchUp;
  const winnerTargetLink = targetLinks?.winnerTargetLink;
  if (!winnerMatchUp || !winnerTargetLink || winnerMatchUp.structureId === matchUp.structureId) return undefined;
  if (winnerMatchUp.winningSide) return undefined;

  const [{ participantId, drawPosition }] = occupants;
  // asked of the TARGET and not of its structure: in a double elimination they have played there before
  if (winnerMatchUp.sides?.some((side) => side.participantId === participantId)) return undefined;

  return {
    winnerMatchUpDrawPositionIndex: targetMatchUps.winnerMatchUpDrawPositionIndex,
    winnerTargetLink,
    winnerMatchUp,
    participantId,
    drawPosition,
    matchUp,
  };
}

export type ByeCrossing = {
  winnerMatchUpDrawPositionIndex: number | undefined;
  drawPosition: number | undefined;
  winnerMatchUp: HydratedMatchUp;
  winnerTargetLink: DrawLink;
  matchUp: HydratedMatchUp;
  participantId: string;
};

/** Every BYE crossing the draw owes, in matchUp order. A source whose links cannot be read is left out here. */
export function getByeCrossings({
  inContextDrawMatchUps,
  drawDefinition,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
}): ByeCrossing[] {
  return inContextDrawMatchUps
    .map((matchUp) => getByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }))
    .filter(
      (crossing): crossing is ByeCrossing & { participantId: string } =>
        !!crossing && !('error' in crossing) && !!crossing.participantId,
    );
}

export type AssignmentsOf = (structureId?: string) => PositionAssignment[] | undefined;

/**
 * Each structure's assignments, read once for a sweep that asks `matchUpHoldsBye` of every matchUp and writes nothing
 * while it does: a detector's. Not kept beyond the sweep.
 */
export function sweepAssignments(drawDefinition: DrawDefinition): AssignmentsOf {
  const read = new Map<string | undefined, PositionAssignment[] | undefined>();
  return (structureId) => {
    if (!read.has(structureId))
      read.set(structureId, getPositionAssignments({ structureId, drawDefinition }).positionAssignments);
    return read.get(structureId);
  };
}

/**
 * Does this matchUp hold a draw BYE on one of its positions?
 *
 * Read from the positionAssignment, never from `matchUpStatus` — the same rule
 * `conditionallyAdvanceDrawPosition` and `removeDoubleExit.targetDrawPositionIsBye` follow, because
 * by the time a cascade reaches here the status may already have been overwritten.
 */
export function matchUpHoldsBye({
  drawDefinition,
  assignmentsOf,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  matchUp: Pick<MatchUp, 'drawPositions'> & { structureId?: string };
  assignmentsOf?: AssignmentsOf;
}): boolean {
  const drawPositions = (matchUp?.drawPositions ?? []).filter(Boolean);
  if (!drawPositions.length) return false;
  const positionAssignments = assignmentsOf
    ? assignmentsOf(matchUp.structureId)
    : getPositionAssignments({ structureId: matchUp.structureId, drawDefinition }).positionAssignments;
  return !!positionAssignments?.some((assignment) => assignment.bye && drawPositions.includes(assignment.drawPosition));
}

/**
 * A STRUCTURE THAT SENDS NOBODY ACROSS ITS WINNER LINK SENDS A BYE, as a BYE beside a BYE sends a BYE on inside a
 * structure. DOUBLE_ELIMINATION's Backdraw can be emptied by BYEs alone (double exits whose losers it never receives,
 * and BYEs fed from the Main structure), so that its final is a BYE against a BYE; the Main final then waited for a
 * Backdraw champion who could never arrive, with nothing in the draw left to play (found by randomized testing:
 * `aBackdrawThatSendsNobodySendsABye`). Its Backdraw seat becomes a BYE, and the Main finalist goes on as champion.
 *
 * SETTLED is the whole test: a BYE against a BYE whose every feeder in its own structure is one too. A matchUp whose
 * other seat is still open advances its lone BYE position structurally, so a source can read BYE against BYE while
 * somebody can still arrive behind it; that is not a structure that sends nobody, and its target is left open.
 *
 * A drawPosition is a number in one structure, so the BYE crosses as one of the target structure's own BYE positions:
 * one that stands only in its first round, the lowest numbered. A target structure with none receives nothing.
 */
export function sendsNobody({
  inContextDrawMatchUps,
  drawDefinition,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp: HydratedMatchUp;
}): boolean {
  if (matchUp.collectionId || matchUp.matchUpStatus !== BYE) return false;
  if (matchUp.sides?.some((side) => side.participantId)) return false;
  const drawPositions = (matchUp.drawPositions ?? []).filter(Boolean);
  if (drawPositions.length !== 2) return false;
  const { positionAssignments } = getPositionAssignments({ structureId: matchUp.structureId, drawDefinition });
  const isBye = (drawPosition: number) =>
    !!positionAssignments?.some((assignment) => assignment.drawPosition === drawPosition && assignment.bye);
  if (!drawPositions.every(isBye)) return false;
  return inContextDrawMatchUps
    .filter(
      (feeder) =>
        feeder.winnerMatchUpId === matchUp.matchUpId &&
        feeder.structureId === matchUp.structureId &&
        !feeder.collectionId,
    )
    .every((feeder) => sendsNobody({ inContextDrawMatchUps, drawDefinition, matchUp: feeder }));
}

/** the target structure's BYE position a source that sends nobody places in its winner target (`sendsNobody`) */
function crossingByePosition({
  inContextDrawMatchUps,
  drawDefinition,
  target,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  target: HydratedMatchUp;
}): number | undefined {
  const { positionAssignments } = getPositionAssignments({ structureId: target.structureId, drawDefinition });
  const structureMatchUps = inContextDrawMatchUps.filter(
    (candidate) => candidate.structureId === target.structureId && !candidate.collectionId,
  );
  return (positionAssignments ?? [])
    .filter((assignment) => assignment.bye && !assignment.participantId)
    .map(({ drawPosition }) => drawPosition)
    .filter(
      (drawPosition) =>
        structureMatchUps.filter((candidate) => candidate.drawPositions?.includes(drawPosition)).length === 1,
    )
    .sort((a, b) => a - b)[0];
}

export type ByeOnlyCrossing = { matchUp: HydratedMatchUp; target: HydratedMatchUp; drawPosition: number };

/**
 * A source at a cross-structure WINNER link that sends nobody (`sendsNobody`), whose undecided target holds a lone
 * finalist and no BYE yet: the BYE crossing it owes. Asked only where somebody is waiting for the seat, so a draw whose
 * BYEs are placed by hand before play, with nobody yet in the target, is left as the links leave it.
 */
export function getByeOnlyCrossing({
  inContextDrawMatchUps,
  drawDefinition,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp: HydratedMatchUp;
}): ByeOnlyCrossing | undefined {
  if (!matchUp.winnerMatchUpId || matchUp.matchUpStatus !== BYE) return undefined;
  const target = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.winnerMatchUpId);
  if (!target || target.structureId === matchUp.structureId || target.winningSide) return undefined;
  if (checkScoreHasValue({ score: target.score }) || target.sides?.some((side) => side.bye)) return undefined;
  if ((target.drawPositions ?? []).filter(Boolean).length > 1) return undefined;
  if (target.sides?.filter((side) => side.participantId).length !== 1) return undefined;
  if (!sendsNobody({ inContextDrawMatchUps, drawDefinition, matchUp })) return undefined;
  const drawPosition = crossingByePosition({ inContextDrawMatchUps, drawDefinition, target });
  return drawPosition ? { matchUp, target, drawPosition } : undefined;
}

/**
 * A BYE a source placed across its WINNER link (`getByeOnlyCrossing`) that the source no longer sends: it sends
 * somebody again, or somebody can still arrive behind it, or the finalist it was placed beside has left. The BYE leaves the target and the seat opens again, with
 * whatever the BYE decided there (a double exit that emptied the Backdraw corrected or cleared).
 *
 * Read from the target: a BYE position standing there that is none of its own structure's feeders' and is not a seat
 * fed in at that round, while no cross-structure feeder of the target sends nobody or nobody stands beside it.
 */
export function getStaleByeCrossing({
  inContextDrawMatchUps,
  drawDefinition,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp: HydratedMatchUp;
}): ByeOnlyCrossing | undefined {
  if (matchUp.collectionId || !matchUp.sides?.some((side) => side.bye)) return undefined;
  const feeders = inContextDrawMatchUps.filter(
    (feeder) => feeder.winnerMatchUpId === matchUp.matchUpId && !feeder.collectionId,
  );
  const crossFeeders = feeders.filter((feeder) => feeder.structureId !== matchUp.structureId);
  if (!crossFeeders.length) return undefined;
  const ownFeederPositions = new Set(
    feeders
      .filter((feeder) => feeder.structureId === matchUp.structureId)
      .flatMap((feeder) => feeder.drawPositions ?? []),
  );
  const structureMatchUps = inContextDrawMatchUps.filter(
    (candidate) => candidate.structureId === matchUp.structureId && !candidate.collectionId,
  );
  const crossed = (matchUp.sides ?? [])
    .filter((side) => side.bye && side.drawPosition && !ownFeederPositions.has(side.drawPosition))
    .map(({ drawPosition }) => drawPosition as number)
    .find((drawPosition) =>
      structureMatchUps.some(
        (candidate) =>
          (candidate.roundNumber ?? 0) < (matchUp.roundNumber ?? 0) && candidate.drawPositions?.includes(drawPosition),
      ),
    );
  if (!crossed) return undefined;
  const finalist = matchUp.sides?.some((side) => side.participantId);
  const source = crossFeeders.find((feeder) => sendsNobody({ inContextDrawMatchUps, drawDefinition, matchUp: feeder }));
  return source && finalist ? undefined : { matchUp: crossFeeders[0], target: matchUp, drawPosition: crossed };
}
