import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';

// constants and types
import type { GroupState, MatchUpState, OutcomeSnapshot, SeatState } from './outcomeAccountTypes';
import type { DrawDefinition, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/participantConstants';
import { TALLY } from '@Constants/extensionConstants';

type SnapshotArgs = { tournamentRecord?: Tournament; drawDefinition: DrawDefinition; event?: Event };
type StoredAssignment = { collectionId?: string; collectionPosition?: number };
type StoredLineUp = { participantId?: string; collectionAssignments?: StoredAssignment[] }[];
type StoredSide = { sideNumber?: number; lineUp?: StoredLineUp };
type Tally = { groupOrder?: number; provisionalOrder?: number };

/**
 * Read what an account compares: every matchUp's place, result and seats, each seat's stored line-up, and every round
 * robin group's standing. The seats are the engine's own reading in context; the line-ups are the stored sides', which
 * is where a line-up can stand apart from the team seated beside it.
 */
export function outcomeSnapshot({ tournamentRecord, drawDefinition, event }: SnapshotArgs): OutcomeSnapshot {
  const { matchUps: inContext = [], matchUpsMap } = allDrawMatchUps({
    inContext: true,
    tournamentRecord,
    drawDefinition,
    event,
  });
  const stored = new Map((matchUpsMap?.drawMatchUps ?? []).map((matchUp) => [matchUp.matchUpId, matchUp]));

  const byId = new Map((inContext as HydratedMatchUp[]).map((matchUp) => [matchUp.matchUpId, matchUp]));
  const matchUps: Record<string, MatchUpState> = {};
  for (const matchUp of byId.values()) {
    const dual = matchUp.matchUpTieId ? byId.get(matchUp.matchUpTieId) : undefined;
    matchUps[matchUp.matchUpId] = matchUpState(matchUp, stored.get(matchUp.matchUpId)?.sides ?? [], dual);
  }

  const groups: Record<string, GroupState> = {};
  const visit = (structure: Structure, inGroupContainer: boolean) => {
    const members = structuresOf(structure);
    if (members) return members.forEach((member) => visit(member, structure.structureType === CONTAINER));
    if (inGroupContainer) {
      const group = groupState(structure);
      if (group) groups[structure.structureId] = group;
    }
  };
  for (const structure of drawDefinition.structures ?? []) visit(structure, false);

  return { matchUps, groups, teamOf: teamMembership(tournamentRecord) };
}

/** a side as the engine reads it in context, with the line-up its stored side holds */
function seatsOf(matchUp: HydratedMatchUp, storedSides: StoredSide[]): SeatState[] {
  return [1, 2].map((sideNumber) => {
    const side = matchUp.sides?.find((candidate) => candidate.sideNumber === sideNumber);
    const storedLineUp = storedSides.find((candidate) => candidate.sideNumber === sideNumber)?.lineUp;
    const lineUp = storedLineUp
      ?.map(({ participantId }) => participantId)
      .filter((participantId): participantId is string => !!participantId);
    return {
      sideNumber,
      ...(side?.participantId ? { participantId: side.participantId } : {}),
      ...(side?.drawPosition ? { drawPosition: side.drawPosition } : {}),
      ...(side?.bye ? { bye: true } : {}),
      ...(side?.qualifier ? { qualifier: true } : {}),
      ...(lineUp?.length ? { lineUp, lineUpAssignments: assignmentsOf(storedLineUp ?? []) } : {}),
    };
  });
}

/** every player's lines in one string, whatever order the record stores them in */
function assignmentsOf(lineUp: StoredLineUp): string {
  return lineUp
    .flatMap(({ participantId, collectionAssignments }) =>
      (collectionAssignments ?? []).map(
        ({ collectionId, collectionPosition }) => `${participantId}:${collectionId}:${collectionPosition}`,
      ),
    )
    .sort((a, b) => a.localeCompare(b))
    .join('|');
}

/** only what is present is kept, so two readings of the same record are equal key for key */
const present = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value)) as Partial<T>;

function matchUpState(matchUp: HydratedMatchUp, storedSides: StoredSide[], dual?: HydratedMatchUp): MatchUpState {
  const collectionName = dual?.tieFormat?.collectionDefinitions?.find(
    ({ collectionId }) => collectionId === matchUp.collectionId,
  )?.collectionName;
  return {
    matchUpId: matchUp.matchUpId,
    structureId: matchUp.structureId as string,
    ...present({
      structureName: matchUp.structureName,
      stage: matchUp.stage,
      roundNumber: matchUp.roundNumber,
      // a line is found by its dual's place in the round
      roundPosition: matchUp.roundPosition ?? dual?.roundPosition,
      roundName: matchUp.roundName,
      dualMatchUpId: matchUp.matchUpTieId,
      collectionId: matchUp.collectionId,
      collectionName,
      collectionPosition: matchUp.collectionPosition,
      matchUpType: matchUp.matchUpType,
      matchUpStatus: matchUp.matchUpStatus,
      winningSide: matchUp.winningSide,
      winnerMatchUpId: matchUp.winnerMatchUpId,
      loserMatchUpId: matchUp.loserMatchUpId,
      score: matchUp.score?.scoreStringSide1,
      scoreSide2: matchUp.score?.scoreStringSide2,
    }),
    sides: seatsOf(matchUp, storedSides),
  };
}

function groupState(structure: Structure): GroupState | undefined {
  const tallies = (positionAssignmentsOf(structure) ?? [])
    .filter(({ participantId }) => participantId)
    .map((assignment) => ({
      tally: firstClassOrExtension({ element: assignment, attribute: 'tally', name: TALLY }) as Tally | undefined,
      participantId: assignment.participantId as string,
    }));
  if (!tallies.some(({ tally }) => tally)) return undefined;
  const complete = tallies.every(({ tally }) => tally?.groupOrder);
  const standing = tallies
    .map(({ participantId, tally }) => ({ participantId, order: tally?.groupOrder ?? tally?.provisionalOrder ?? 0 }))
    .filter(({ order }) => order)
    .sort((a, b) => a.order - b.order || a.participantId.localeCompare(b.participantId));
  return {
    structureId: structure.structureId,
    ...(structure.structureName ? { structureName: structure.structureName } : {}),
    complete,
    standing,
  };
}

/** an individual on exactly one team is that team's: one on two teams is left out, so no line-up is credited by guess */
function teamMembership(tournamentRecord?: Tournament): Record<string, string> {
  const teamOf: Record<string, string> = {};
  const shared = new Set<string>();
  for (const participant of tournamentRecord?.participants ?? []) {
    if (participant.participantType !== TEAM) continue;
    for (const individualId of participant.individualParticipantIds ?? []) {
      if (teamOf[individualId] && teamOf[individualId] !== participant.participantId) shared.add(individualId);
      teamOf[individualId] = participant.participantId;
    }
  }
  for (const individualId of shared) delete teamOf[individualId];
  return teamOf;
}
