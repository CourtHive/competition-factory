import { updateAssignmentParticipantResults } from '@Mutate/drawDefinitions/matchUpGovernor/updateAssignmentParticipantResults';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { DUAL_TALLY_FORMAT } from '@Query/matchUps/roundRobinTally/dualTallyFormat';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { isAdHocRoster } from '@Query/drawDefinition/isAdHocRoster';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';

// constants and types
import type { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { QUALIFIER, STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import { MAIN, QUALIFYING, ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import { TALLY } from '@Constants/extensionConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * THE AD HOC ROSTER (`isAdHocRoster`). An AD_HOC structure's `positionAssignments` (SWISS and league draws among them,
 * and an ad hoc qualifying structure, whose entrants are its stage's) list its entrants: one entry per participant, without `drawPosition`, in the order they joined, each carrying its
 * participant's tally. A SWISS seat reserved for a qualifier is an entry `{ qualifier: true }` with no participant
 * until the qualifier is placed in it; the flag stays when it is.
 *
 * Only the roster writers here add or remove an entry: generation, the draw's entries, a qualifier's reservation or
 * placement, and a participant put on a matchUp side who is not yet listed. A score or a clear tallies the entries
 * there are (`updateTallyIfNeeded`) and never adds, removes or reorders one. A record stored before 8.0.0, whose list
 * a score rebuilt from its matchUps (or a SWISS list of `drawSize` numbered seats), is read as it is and brought into
 * this shape once, by its first score or clear (`rosterNeedsShaping`: the roster write runs before the tally, in the
 * same write) or by any other roster write.
 */

type RosterWriteArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structure: Structure;
  event?: Event;
  /** participants leaving the roster: their draw entries were removed */
  removeParticipantIds?: string[];
  /** qualifiers to place in the structure's reserved seats */
  qualifierParticipantIds?: string[];
  /** seats to reserve for qualifiers yet to be placed, beyond those the roster already reserves */
  reserveQualifiers?: number;
};

/**
 * Whether the roster writers keep this structure's list: an ad hoc structure that takes ad hoc matchUps (not a
 * `ROUND_OUTCOME` placeholder awaiting a generated qualifying structure), in an ad hoc draw or in a qualifying stage
 * (an ad hoc qualifying structure attached to any draw). The draw's entries for the structure's stage populate it.
 */
export function isRosterWritten({
  drawDefinition,
  structure,
}: {
  drawDefinition?: DrawDefinition;
  structure?: Structure;
}) {
  return (
    !!structure &&
    isAdHocRoster({ drawDefinition, structure }) &&
    structure.finishingPosition !== ROUND_OUTCOME &&
    (isAdHocType(drawDefinition?.drawType) || structure.stage === QUALIFYING)
  );
}

/**
 * Brings a roster into shape and applies a roster write: entries from before 8.0.0 lose the `drawPosition` a roster
 * does not hold and the empty numbered seats it does not have; leaving participants go (a placed qualifier's seat stays
 * reserved); qualifiers take the reserved seats; then every entrant of the structure's stage and every participant on
 * one of its matchUps' sides who is missing is appended, and the roster is tallied. Returns whether the list changed.
 */
export function writeAdHocRoster(params: RosterWriteArgs): { changed: boolean } {
  const { drawDefinition, structure } = params;
  if (!isRosterWritten({ drawDefinition, structure })) return { changed: false };

  const before = JSON.stringify(rosterShape(positionAssignmentsOf(structure)));
  const kept = shapedAdHocRoster(params);
  Object.assign(structure, { positionAssignments: kept });
  tallyAdHocRoster(params);

  return { changed: JSON.stringify(rosterShape(kept)) !== before };
}

/**
 * The list a roster write leaves, computed without writing it: the stored entries copied and brought into shape, with
 * the write's leaving participants, qualifiers and reserved seats applied (`writeAdHocRoster`)
 */
export function shapedAdHocRoster(params: RosterWriteArgs): PositionAssignment[] {
  const { drawDefinition, structure } = params;
  const roster = normalizedRoster(positionAssignmentsOf(structure) ?? []);

  const leaving = new Set(params.removeParticipantIds ?? []);
  const isLeaving = ({ participantId }: PositionAssignment) => !!participantId && leaving.has(participantId);
  const kept = roster.filter((assignment) => assignment.qualifier || !isLeaving(assignment));
  // a placed qualifier leaving gives back the seat reserved for one
  for (const assignment of kept) if (isLeaving(assignment)) delete assignment.participantId;

  const listed = new Set(kept.map(({ participantId }) => participantId).filter(Boolean));
  const sideIds = sideParticipantIds(structure);
  // a qualifier takes a reserved seat: one named by the write, a QUALIFIER entry of the stage, or a participant of the
  // qualifying stage put on a side (a SWISS round pairs the qualifying's winners)
  const qualifyingEntrantIds = new Set(
    (drawDefinition.entries ?? [])
      .filter(({ entryStage }) => entryStage === QUALIFYING)
      .map(({ participantId }) => participantId),
  );
  const qualifierIds = [
    ...(params.qualifierParticipantIds ?? []),
    ...stageEntries(drawDefinition, structure)
      .filter(({ entryStatus }) => entryStatus === QUALIFIER)
      .map(({ participantId }) => participantId),
    ...sideIds.filter((participantId) => participantId && qualifyingEntrantIds.has(participantId)),
  ];
  for (const participantId of qualifierIds) {
    if (!participantId || listed.has(participantId)) continue;
    const seat = kept.find((assignment) => assignment.qualifier && !assignment.participantId);
    if (!seat) continue;
    seat.participantId = participantId;
    listed.add(participantId);
  }

  const entrantIds = stageEntries(drawDefinition, structure).map(({ participantId }) => participantId);
  for (const participantId of [...entrantIds, ...(params.qualifierParticipantIds ?? []), ...sideIds]) {
    if (!participantId || listed.has(participantId)) continue;
    kept.push({ participantId } as PositionAssignment);
    listed.add(participantId);
  }

  for (let i = 0; i < (params.reserveQualifiers ?? 0); i++) kept.push({ qualifier: true } as PositionAssignment);
  return kept;
}

/**
 * Whether a roster is in the shape stored before 8.0.0, which its first score or clear brings into shape (a roster
 * write before the tally): a numbered seat or a `drawPosition`; a listed participant without a tally, which a score's
 * rebuild left on everyone not yet decided; or an empty list where the stage has entrants or the matchUps have sides.
 * A list a roster writer keeps holds none of these.
 */
export function rosterNeedsShaping({
  drawDefinition,
  structure,
}: {
  drawDefinition?: DrawDefinition;
  structure?: Structure;
}) {
  if (!drawDefinition || !structure || !isRosterWritten({ drawDefinition, structure })) return false;
  const roster = positionAssignmentsOf(structure) ?? [];
  const numbered = (assignment: PositionAssignment) =>
    (assignment as Partial<PositionAssignment>).drawPosition !== undefined ||
    (!assignment.participantId && !assignment.qualifier);
  const untallied = (assignment: PositionAssignment) =>
    !!assignment.participantId && !assignment.tally && !assignment.extensions?.some(({ name }) => name === TALLY);
  if (roster.some((assignment) => numbered(assignment) || untallied(assignment))) return true;
  return (
    !roster.length &&
    (stageEntries(drawDefinition, structure).length > 0 || sideParticipantIds(structure).some(Boolean))
  );
}

function sideParticipantIds(structure: Structure) {
  return (matchUpsOf(structure) ?? []).flatMap((matchUp) => (matchUp.sides ?? []).map((side) => side.participantId));
}

/** Applies a roster write to every roster structure of the draw: what the draw's entries changing does */
export function writeAdHocRosters(params: Omit<RosterWriteArgs, 'structure'>): { changed: boolean } {
  let changed = false;
  for (const structure of params.drawDefinition?.structures ?? []) {
    if (writeAdHocRoster({ ...params, structure }).changed) changed = true;
  }
  return { changed };
}

/** The roster's tally, as a score writes it: every entrant, 0–0 until they have a decided matchUp */
function tallyAdHocRoster({ tournamentRecord, drawDefinition, structure, event }: RosterWriteArgs) {
  const isDual = (matchUpsOf(structure) ?? []).some(({ matchUpType }) => matchUpType === TEAM);
  const { matchUps } = getAllStructureMatchUps({
    matchUpFilters: isDual ? { matchUpTypes: [TEAM] } : undefined,
    afterRecoveryTimes: false,
    tournamentRecord,
    inContext: true,
    drawDefinition,
    structure,
    event,
  });
  const matchUpFormat = isDual
    ? DUAL_TALLY_FORMAT
    : (structure.matchUpFormat ?? drawDefinition.matchUpFormat ?? event?.matchUpFormat);
  updateAssignmentParticipantResults({
    positionAssignments: positionAssignmentsOf(structure),
    tallyEveryEntrant: true,
    suppressNotice: true,
    tournamentRecord,
    drawDefinition,
    matchUpFormat,
    matchUps,
    event,
  });
}

/** The selected entries of the structure's stage (and of its stage sequence, where both name one): its entrants */
function stageEntries(drawDefinition: DrawDefinition, structure: Structure) {
  const stage = structure.stage ?? MAIN;
  const sequence = structure.stageSequence;
  return (drawDefinition.entries ?? []).filter(
    ({ entryStage, entryStageSequence, entryStatus }) =>
      (entryStage ?? MAIN) === stage &&
      (!sequence || !entryStageSequence || entryStageSequence === sequence) &&
      !!entryStatus &&
      STRUCTURE_SELECTED_STATUSES.includes(entryStatus),
  );
}

/**
 * A stored list in the roster's shape: a numbered seat holding nothing (a SWISS list of `drawSize` seats stored before
 * 8.0.0) is not an entry, and no entry holds a `drawPosition`
 */
function normalizedRoster(positionAssignments: PositionAssignment[]): PositionAssignment[] {
  return positionAssignments
    .filter((assignment) => assignment.participantId || assignment.qualifier)
    .map(({ drawPosition, ...assignment }) => ({ ...assignment }) as PositionAssignment);
}

/** the list as the roster writers compare it: who is listed where, and which seats are reserved */
function rosterShape(positionAssignments?: PositionAssignment[]) {
  return (positionAssignments ?? []).map(({ participantId, qualifier, drawPosition }) => [
    participantId,
    qualifier,
    drawPosition,
  ]);
}
