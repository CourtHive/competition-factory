import { deleteMatchUpsNotice, modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { normalizeDrawPositions } from '@Mutate/matchUps/drawPositions/normalizeDrawPositions';
import { clearSideExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getDeclinedSeats } from '@Query/drawDefinition/positionActionRefusal';
import { isRoundWinnerLink } from '@Helpers/drawTopology/linkTraversal';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { removeExtension } from '@Mutate/extensions/removeExtension';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';

// constants and types
import { MAIN, QUALIFYING, ROUND_OUTCOME, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DISABLE_LINKS, DRAFT_STATE, POSITION_ACTIONS } from '@Constants/extensionConstants';
import { MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { clearResult } from '@Mutate/matchUps/score/clearResult';
import type { MatchUpsMap } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type {
  ContainerStructure,
  DrawDefinition,
  Entry,
  Event,
  Extension,
  ItemStructure,
  MatchUp,
  PositionAssignment,
  Structure,
  TimeItem,
  Tournament,
} from '@Types/tournamentTypes';
import {
  ASSIGN_COURT,
  ASSIGN_VENUE,
  ASSIGN_OFFICIAL,
  COURT_ANNOTATION,
  SCHEDULED_DATE,
  SCHEDULED_TIME,
  ALLOCATE_COURTS,
  COURT_ORDER,
} from '@Constants/timeItemConstants';

type ResetStructure = Structure & Pick<ItemStructure, 'positionAssignments'>;

type ResetDrawDefinitionArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  removeAssignments?: boolean;
  removeScheduling?: boolean;
  event?: Event;
};

export function resetDrawDefinition({
  tournamentRecord,
  removeScheduling,
  removeAssignments,
  drawDefinition,
  event,
}: ResetDrawDefinitionArgs) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const isLuckyDraw = isLuckyBasedDraw(drawDefinition.drawType);
  // a declined consolation lapses with its result: the reset clears every result, so each decline BYE goes, and its
  // seat is fed again when the result is replayed. Read before the results are cleared (a 7.x record's decline is
  // inferred from them). A BYE closed before play has no decline and stays, with its disabled links.
  lapseDeclines(drawDefinition, getDeclinedSeats(drawDefinition));
  // a BYE a result produced goes with its result; removed before the matchUps are read, so the positions it advanced
  // read as delivered by a played feeder and are removed with the other results
  removeProducedByes(drawDefinition);
  const matchUpsMap = getMatchUpsMap({ drawDefinition });

  const getRawMatchUp = (matchUpId: string) =>
    matchUpsMap?.drawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

  for (const structure of drawDefinition.structures ?? []) {
    const { stage } = structure;

    if (stage === VOLUNTARY_CONSOLATION) {
      const matchUpIds = resetVoluntaryConsolationStructure(structure);
      if (matchUpIds.length) {
        deleteMatchUpsNotice({
          tournamentId: tournamentRecord?.tournamentId,
          eventId: event?.eventId,
          action: 'resetDrawDefinition',
          drawDefinition,
          matchUpIds,
        });
      }
      continue;
    }

    resetStructureAssignments({ structure, isLuckyDraw, removeAssignments });

    resetStructureMatchUps({
      resetsLinkedArrivals: true,
      removeScheduling,
      tournamentRecord,
      drawDefinition,
      getRawMatchUp,
      isLuckyDraw,
      matchUpsMap,
      structure,
      removeAssignments,
      event,
    });
  }

  // Remove all VOLUNTARY_CONSOLATION entries, and announce the draw's entries when there were any
  if (drawDefinition.entries?.length) {
    const count = drawDefinition.entries.length;
    drawDefinition.entries = drawDefinition.entries.filter(
      (entry: Entry) => entry.entryStage !== VOLUNTARY_CONSOLATION,
    );
    if (drawDefinition.entries.length !== count) {
      const tournamentId = tournamentRecord?.tournamentId;
      modifyDrawEntriesNotice({ tournamentId, eventId: event?.eventId, drawDefinition });
    }
  }

  // `extensions` is optional: an imported record may omit it
  drawDefinition.extensions = (drawDefinition.extensions ?? []).filter(
    (extension: Extension) => extension.name !== POSITION_ACTIONS && extension.name !== DRAFT_STATE,
  );
  // CODES: also wipe the first-class draftState if present
  delete drawDefinition.draftState;

  // `disableLinks` marks a drawPosition whose assignment was cleared BY HAND, so link positioning
  // must not feed it again. A reset returns the draw to its pre-play state, which makes that marker
  // both meaningless and harmful on a seat it empties: `getTargetMatchUp` returns `disabledDrawPosition`
  // for such a position, so a stale flag silently blocks progression through it for the life of the draw.
  // A seat still holding a BYE placed by hand keeps its marker (`clearDisableLinks`).
  //
  // Cleared for EVERY structure, after the per-stage branches above, because those branches reach
  // assignments by different routes — the lucky-draw playoff path replaces the array wholesale, the
  // non-lucky path maps over it deleting only `participantId`, and VOLUNTARY_CONSOLATION has its own
  // reset. A single pass is easier to prove complete than three.
  for (const structure of drawDefinition.structures ?? []) clearDisableLinks(structure);

  const structureIds = (drawDefinition.structures ?? []).map(({ structureId }: Structure) => structureId);

  modifyDrawNotice({ drawDefinition, structureIds });

  return { ...SUCCESS };
}

/** remove each declined seat's BYE, its decline and its disabled links: the seat is empty and fed again */
export function lapseDeclines(drawDefinition: DrawDefinition, seats: { structureId: string; drawPosition: number }[]) {
  for (const { structureId, drawPosition } of seats) {
    const structure = drawDefinition.structures?.find((candidate) => candidate.structureId === structureId);
    const assignment = positionAssignmentsOf(structure)?.find((candidate) => candidate.drawPosition === drawPosition);
    if (!assignment) continue;
    delete assignment.bye;
    delete assignment.byeFromPropagation;
    delete assignment.declinedParticipantId;
    delete assignment.declinedMatchUpId;
    delete assignment.disableLinks;
    if (Array.isArray(assignment.extensions)) removeExtension({ element: assignment, name: DISABLE_LINKS });
  }
}

type DrawSeat = { structureId: string; drawPosition: number };

/**
 * Remove every BYE a result produced, marked `byeFromPropagation`: a `FIRST_MATCHUP` reservation placed once both
 * first-round feeders of a matchUp were won, and a BYE an exit sent into the seat its loser feeds. Each is earned again
 * when its result is replayed. A BYE placed by hand or by the draw's own positioning carries no marker and stays.
 *
 * A BYE matchUp holding a removed BYE and no other BYE becomes TO_BE_PLAYED, so the reset treats it like any other
 * result: its status is overwritten and the position its BYE advanced is removed downstream.
 *
 * Given `seats`, only a produced BYE in one of them is removed; every other BYE counts as one that stays. Returns the
 * structures BYEs were removed from and the matchUps returned to be played.
 */
export function removeProducedByes(drawDefinition: DrawDefinition, seats?: DrawSeat[]) {
  const structureIds: string[] = [];
  const matchUpIds: string[] = [];
  for (const structure of drawDefinition.structures ?? []) {
    const positions = positionAssignmentsOf(structure) ?? [];
    const inScope = (drawPosition: number) =>
      !seats || seats.some((seat) => seat.structureId === structure.structureId && seat.drawPosition === drawPosition);
    const produced = new Set(
      positions.filter((a) => a.bye && a.byeFromPropagation && inScope(a.drawPosition)).map((a) => a.drawPosition),
    );
    if (!produced.size) continue;
    structureIds.push(structure.structureId);
    const kept = new Set(positions.filter((a) => a.bye && !produced.has(a.drawPosition)).map((a) => a.drawPosition));
    for (const matchUp of matchUpsOf(structure) ?? []) {
      const held = matchUp.drawPositions ?? [];
      if (matchUp.matchUpStatus === BYE && held.some((p) => produced.has(p)) && !held.some((p) => kept.has(p))) {
        matchUp.matchUpStatus = TO_BE_PLAYED;
        matchUpIds.push(matchUp.matchUpId);
      }
    }
    for (const assignment of positions) {
      if (!produced.has(assignment.drawPosition)) continue;
      delete assignment.bye;
      delete assignment.byeFromPropagation;
    }
  }
  return { structureIds, matchUpIds };
}

export function clearDisableLinks(structure: ResetStructure) {
  for (const assignment of structure.positionAssignments ?? []) {
    // A BYE placed by hand (a removal replaced with a BYE, a swap with a BYE) survives the reset, and its marker is
    // part of the same decision: without it the BYE would sit unmarked on a seat a link feeds, and the first loser sent
    // there would be refused (`ERR_OCCUPIED_DRAW_POSITION`). Only a seat the reset empties is fed again.
    if (assignment.bye && !assignment.byeFromPropagation) continue;
    // not gated on the schema write mode: the mode decides whether an attribute is WRITTEN, and
    // must never decide whether stale state is removed. Both representations go.
    delete assignment.disableLinks;
    if (Array.isArray(assignment.extensions)) removeExtension({ element: assignment, name: DISABLE_LINKS });
  }
}

/**
 * Return a voluntary consolation to the empty structure the draw was generated with. The reset removes every
 * VOLUNTARY_CONSOLATION entry, so nothing the consolation generated survives: its matchUps go, and a round robin
 * consolation's groups go with them, leaving a structure that can be generated again. Returns the removed matchUpIds.
 */
function resetVoluntaryConsolationStructure(structure: Structure): string[] {
  const removedMatchUpIds = getAllStructureMatchUps({ structure }).matchUps.map(({ matchUpId }) => matchUpId);

  if (structuresOf(structure)) {
    const emptied = structure as unknown as ItemStructure & Partial<Pick<ContainerStructure, 'structures'>>;
    delete emptied.structures;
    delete emptied.structureType;
    emptied.finishingPosition = ROUND_OUTCOME;
    emptied.positionAssignments = [];
  }

  const item = structure as ItemStructure;
  item.matchUps = [];
  if (item.positionAssignments) {
    item.positionAssignments = item.positionAssignments.map((a) => {
      delete a.participantId;
      return a;
    });
  }
  item.seedAssignments = [];

  return removedMatchUpIds;
}

function resetStructureAssignments({
  structure,
  isLuckyDraw,
  removeAssignments,
}: {
  structure: ResetStructure;
  isLuckyDraw: boolean;
  removeAssignments?: boolean;
}) {
  const { positionAssignments, stage, stageSequence } = structure;
  const isMainOrQualifyingFirst = stageSequence === 1 && ([QUALIFYING, MAIN] as Structure['stage'][]).includes(stage);

  if (isLuckyDraw && positionAssignments) {
    resetLuckyDrawAssignments({ structure, positionAssignments, isMainOrQualifyingFirst, removeAssignments });
  } else if (positionAssignments && (!isMainOrQualifyingFirst || removeAssignments)) {
    structure.positionAssignments = positionAssignments.map((assignment) => {
      delete assignment.participantId;
      return assignment;
    });
    structure.seedAssignments = [];
  }
}

function resetLuckyDrawAssignments({
  structure,
  positionAssignments,
  isMainOrQualifyingFirst,
  removeAssignments,
}: {
  structure: ResetStructure;
  positionAssignments: PositionAssignment[];
  isMainOrQualifyingFirst: boolean;
  removeAssignments?: boolean;
}) {
  const initialDrawPositions = new Set(
    (matchUpsOf(structure) ?? [])
      .filter((m) => m.roundNumber === 1)
      .flatMap((m) => m.drawPositions ?? [])
      .filter(Boolean),
  );

  if (isMainOrQualifyingFirst) {
    // Keep R1 position slots; clear participants/byes only if removeAssignments
    structure.positionAssignments = positionAssignments
      .filter((a) => initialDrawPositions.has(a.drawPosition))
      .map((a) => {
        if (removeAssignments) {
          delete a.bye;
          delete a.declinedParticipantId; // a decline goes with its BYE
          delete a.declinedMatchUpId;
          delete a.participantId;
        }
        return a;
      });
    if (removeAssignments) {
      structure.seedAssignments = [];
    }
  } else {
    // Playoff structures: clear all assignments
    structure.positionAssignments = [];
    structure.seedAssignments = [];
  }
}

/**
 * Which drawPositions in each downstream matchUp were delivered by a match that was PLAYED.
 *
 * A drawPosition reaches a round beyond the first in exactly three ways: it won a match, a BYE
 * advanced it, or a feed link reserved the slot for it. Only the first is a result, and reset undoes
 * results — so this returns the first kind alone, keyed by the matchUp it was delivered into, and
 * everything absent from it survives the reset untouched.
 *
 * **BYE-ness is read from `positionAssignment`, never from `matchUpStatus`.** The assignment is a
 * fact about the DRAW and is precisely what a reset keeps; the status is not, and a cascade may
 * already have overwritten it (*"in both cases the BYE remains a BYE"*). A feeder
 * holding a bye on either of its own positions therefore delivered an advancement nobody played for,
 * whatever its status now says — except a position a played match delivered into it, as a fed round's
 * BYE does when the structure's own winner arrives opposite it: that position is still the played
 * match's result and is collected on through the BYE.
 *
 * Fed slots need no special case and get none: a reserved position appears in no feeder's
 * `drawPositions`, so it is never collected here and is never removed. That is why this replaces the
 * `participantFed` test it grew out of rather than extending it — that test asked whether a side was
 * the reserved slot of a feed round, which is true of *one* side of *one* round and false of every
 * BYE advancement in every elimination draw, so it removed all of them. See
 * `src/tests/mutations/drawDefinitions/resetPreservesByeAdvancements.test.ts`.
 */
function getPlayedPositionsByTargetMatchUp(
  structure: ResetStructure,
  inContextMatchUps: MatchUp[],
): Map<string, Set<number>> {
  const playedPositions = new Map<string, Set<number>>();

  const byeDrawPositions = new Set(
    (structure.positionAssignments ?? []).filter(({ bye }) => bye).map(({ drawPosition }) => drawPosition),
  );

  // feeders first, so a BYE matchUp knows which of its positions a played match delivered
  const byRound = [...inContextMatchUps].sort((a: MatchUp, b: MatchUp) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0));
  for (const matchUp of byRound) {
    const targetMatchUpId = matchUp.winnerMatchUpId;
    if (!targetMatchUpId) continue;

    let drawPositions: number[] = (matchUp.drawPositions ?? []).filter(
      (drawPosition): drawPosition is number => typeof drawPosition === 'number',
    );
    // a feeder holding a bye advanced somebody without a match, so it delivered no result of its own. A position a
    // played match delivered into it, which a fed round's BYE then advanced, is still that match's result and goes on.
    if (drawPositions.some((drawPosition) => byeDrawPositions.has(drawPosition))) {
      const delivered = playedPositions.get(matchUp.matchUpId);
      drawPositions = drawPositions.filter((drawPosition) => delivered?.has(drawPosition));
      if (!drawPositions.length) continue;
    }

    const collected = playedPositions.get(targetMatchUpId) ?? new Set<number>();
    for (const drawPosition of drawPositions) collected.add(drawPosition);
    playedPositions.set(targetMatchUpId, collected);
  }

  return playedPositions;
}

/**
 * Add the drawPositions that reached a matchUp across a WINNER link from another structure.
 *
 * A structure that keeps its assignments through a reset receives a linked winner under the position
 * they already hold in it: DOUBLE_ELIMINATION's Backdraw winner re-enters the Main final as the Main
 * position they started from. That position was delivered by the source structure's results, and the
 * reset clears them, so it goes with them. The in-structure feeders cannot say so when the participant
 * left the structure before the round that feeds the linked one: their position is in no feeder there.
 *
 * So a position in a linked round is an arrival when it started in an earlier round of this structure
 * and no feeder of the matchUp holds it. A position that first appears in the linked round is a slot
 * the structure reserves for the link, and stays; its participant is the assignment's to keep or clear.
 */
function addLinkedArrivals({
  removablePositions,
  inContextMatchUps,
  drawDefinition,
  structure,
}: {
  removablePositions: Map<string, Set<number>>;
  inContextMatchUps: MatchUp[];
  drawDefinition: DrawDefinition;
  structure: Structure;
}) {
  const linkedRounds = new Set(
    (drawDefinition.links ?? [])
      .filter(
        (link) =>
          isRoundWinnerLink(link, drawDefinition) &&
          link.target.structureId === structure.structureId &&
          link.source.structureId !== structure.structureId,
      )
      .map((link) => link.target.roundNumber),
  );
  if (!linkedRounds.size) return;

  for (const matchUp of inContextMatchUps) {
    const { matchUpId, roundNumber } = matchUp;
    if (!roundNumber || roundNumber <= 1 || !linkedRounds.has(roundNumber)) continue;
    const held = (candidates: MatchUp[]) => new Set(candidates.flatMap((candidate) => candidate.drawPositions ?? []));
    const fedBy = held(inContextMatchUps.filter((candidate) => candidate.winnerMatchUpId === matchUpId));
    const startedEarlier = held(inContextMatchUps.filter((candidate) => (candidate.roundNumber ?? 0) < roundNumber));
    for (const drawPosition of matchUp.drawPositions ?? []) {
      if (typeof drawPosition !== 'number' || fedBy.has(drawPosition) || !startedEarlier.has(drawPosition)) continue;
      const arrivals = removablePositions.get(matchUpId) ?? new Set<number>();
      removablePositions.set(matchUpId, arrivals.add(drawPosition));
    }
  }
}

export function resetStructureMatchUps({
  resetsLinkedArrivals,
  removeScheduling,
  tournamentRecord,
  removeAssignments,
  drawDefinition,
  getRawMatchUp,
  isLuckyDraw,
  matchUpsMap,
  structure,
  event,
}: {
  getRawMatchUp: (matchUpId: string) => MatchUp | undefined;
  resetsLinkedArrivals?: boolean;
  removeAssignments?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  removeScheduling?: boolean;
  matchUpsMap: MatchUpsMap;
  isLuckyDraw: boolean;
  structure: Structure;
  event?: Event;
}) {
  const { matchUps: inContextMatchUps, isRoundRobin } = getAllStructureMatchUps({
    afterRecoveryTimes: false,
    inContext: true,
    matchUpsMap,
    structure,
  });

  const playedPositions = getPlayedPositionsByTargetMatchUp(structure, inContextMatchUps);
  // only when every structure is reset: a single structure's reset leaves the source structure's results standing
  if (resetsLinkedArrivals)
    addLinkedArrivals({ removablePositions: playedPositions, inContextMatchUps, drawDefinition, structure });

  for (const inContextMatchUp of inContextMatchUps) {
    const { matchUpId, roundNumber } = inContextMatchUp;
    const matchUp = getRawMatchUp(matchUpId);
    if (!matchUp) continue;

    delete matchUp.extensions;
    delete matchUp.notes;

    resetMatchUpScore({ matchUp, isLuckyDraw, removeAssignments, roundNumber, isRoundRobin, playedPositions });
    resetMatchUpScheduling({ matchUp, removeScheduling });

    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: 'resetDrawDefinition',
      drawDefinition,
      matchUp,
      event,
    });
  }
}

/**
 * Remove the record of an exit that a reset has just undone.
 *
 * `toBePlayed` clears `sideExitProvenance` on every matchUp it overwrites,
 * and a BYE matchUp is deliberately NOT overwritten — the BYE is POSITIONING, which reset keeps, and
 * the rule is that "the BYE remains a BYE". The skip took the clear with it: it was hit
 * on 2026-09-24 in a COMPASS 16 where a `DOUBLE_WALKOVER` at `East|1|2` left `West|1|1` reading
 * `matchUpStatus: BYE` beside a record of a WALKOVER that no longer existed, and `North|1|1` holding a `byeClaims` entry for the same vanished exit.
 *
 * So the two are separated. The status is decided by the branches below; the residue goes from every
 * matchUp regardless, because it describes a RESULT and reset undoes results.
 *
 * `clearSideExitProvenance`, not `clearResolvedSideExitProvenance`: the conditional variant returns
 * early on exactly the statuses at issue here (`isAnyExit`, and `BYE`), because it is written for
 * opportunistic callers that may be looking at a matchUp which is still the exit its provenance
 * describes. After a reset nothing is still that exit.
 *
 * Not gated on the schema write mode, and both representations go: the mode decides whether an
 * attribute is WRITTEN, never whether stale state is removed.
 */
function clearExitResidue(matchUp: MatchUp) {
  clearSideExitProvenance(matchUp);
}

function resetMatchUpScore({
  matchUp,
  isLuckyDraw,
  removeAssignments,
  roundNumber,
  isRoundRobin,
  playedPositions,
}: {
  matchUp: MatchUp;
  isLuckyDraw: boolean;
  removeAssignments?: boolean;
  roundNumber?: number;
  isRoundRobin?: boolean;
  playedPositions: Map<string, Set<number>>;
}) {
  clearExitResidue(matchUp);

  if (isLuckyDraw) {
    if (!removeAssignments && matchUp.matchUpStatus === BYE) {
      // BYE matchUp stays as-is when preserving assignments
    } else {
      clearResult(matchUp);
    }
    // A lucky draw does NOT keep its downstream positions, and the difference from the elimination
    // branch below is the whole point rather than an oversight. There is no structural slot here for
    // a BYE to advance into: a lucky draw's later-round pairings are DRAWN, by an explicit
    // `luckyDrawAdvancement` action. They are therefore an action to undo, not a consequence of the
    // positioning reset keeps, and clearing them is what returns the draw to its pre-advancement
    // state. Pinned by `resetDrawDefinition.test.ts` § "removes virtual positions".
    if (roundNumber && roundNumber > 1) matchUp.drawPositions = [];
    return;
  }

  if (matchUp.matchUpStatus !== BYE) clearResult(matchUp);

  if (!roundNumber || roundNumber <= 1 || isRoundRobin || !matchUp.drawPositions?.length) return;

  // Remove ONLY the positions a played feeder delivered, here or across a WINNER link from another
  // structure (`addLinkedArrivals`). Anything else in this matchUp got here without a match being
  // played — a BYE advancement, or a slot reserved by a feed link — and reset undoes RESULTS, so it
  // must survive. See `getPlayedPositionsByTargetMatchUp` for how the two are
  // told apart, and why this is not the `participantFed` test it replaces.
  //
  // Removal, not substitution: preserves ascending order. See `getOrderedDrawPositions`. Settled
  // through `normalizeDrawPositions` for the same reason as the other removal writers: where every
  // position in the matchUp is removed there is no survivor for a hole to hold a side open beside.
  const removable = playedPositions?.get(matchUp.matchUpId);
  matchUp.drawPositions = normalizeDrawPositions(
    matchUp.drawPositions.map((drawPosition) => (removable?.has(drawPosition) ? undefined : drawPosition)),
  );
}

// first-class schedule attributes (NATIVE / BRIDGE) matching the schedule timeItem types below —
// no timeItem mirror, so resetting the draw must clear these directly or the placement persists.
const SCHEDULE_FIRST_CLASS_ATTRS = [
  'allocatedCourts',
  'courtId',
  'venueId',
  'official',
  'courtAnnotation',
  'scheduledDate',
  'scheduledTime',
  'courtOrder',
  'calledAt',
  'timeOrder',
] as const;

function resetMatchUpScheduling({ matchUp, removeScheduling }: { matchUp: MatchUp; removeScheduling?: boolean }) {
  if (removeScheduling) {
    delete matchUp.timeItems;
  } else if (matchUp.timeItems?.length) {
    matchUp.timeItems = matchUp.timeItems.filter(
      (timeItem: TimeItem) =>
        timeItem.itemType &&
        ![
          ALLOCATE_COURTS,
          ASSIGN_COURT,
          ASSIGN_VENUE,
          ASSIGN_OFFICIAL,
          COURT_ANNOTATION,
          SCHEDULED_DATE,
          SCHEDULED_TIME,
          COURT_ORDER,
        ].includes(timeItem.itemType),
    );
  }

  if (matchUp.schedule && typeof matchUp.schedule === 'object') {
    for (const attribute of SCHEDULE_FIRST_CLASS_ATTRS) delete matchUp.schedule[attribute];
  }
}
