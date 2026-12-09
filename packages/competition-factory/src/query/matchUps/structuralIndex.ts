import { currentSideReceipts, projectExitReceiptSides } from '@Query/matchUps/exitReceiptSides';
import { createHydrationCache, getCachedParticipantLookup, HydrationCache } from './hydrationCache';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getWinnerLinkRoundNumbers } from '@Query/drawDefinition/linkGetter';
import { annotateScoreSets, buildMatchUpSides } from './addMatchUpContext';
import { unresolvedCollectionChoice } from '@Helpers/matchUpTypeOptions';
import { getCollectionAssignment } from './getCollectionAssignment';
import { definedAttributes } from '@Tools/definedAttributes';
import { deepCopyEnabled } from '@Global/state/globalState';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { getRoundMatchUps } from './getRoundMatchUps';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { BYE } from '@Constants/matchUpStatusConstants';
import type { RoundProfile } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import type {
  DrawDefinition,
  Event,
  MatchUp,
  Participant,
  PositionAssignment,
  Structure,
  TieFormat,
  Tournament,
} from '@Types/tournamentTypes';

/**
 * THE STRUCTURAL INDEX (v2 decides on stored data and a structural index, never on a
 * hydration).
 *
 * One entry per matchUp of the draw, in the hydrated shape, carrying only what the outcome logic reads: the stored
 * matchUp, the context a structure gives it (`structureId`, `containerStructureId`, the round profile's `feedRound` and
 * `hasFedDrawPosition`, the inherited `matchUpType` and `matchUpFormat`), and its sides from the drawPosition →
 * positionAssignments join. Measured on a probe of every read v2 makes (2026-10-24): no participant record, name,
 * schedule detail, round name or policy is read.
 *
 * NOT A SECOND DERIVATION. The sides are built by `buildMatchUpSides` and the round profile by `getRoundMatchUps`, the
 * functions hydration calls, so the two cannot drift; only the orchestration is the index's own. A side's `participant`
 * is read only as a presence test (`isActiveDownstream`), so a side carries the stub `{ participantId }` when hydration
 * would carry the participant: when the tournament holds it. A draw outcome recorded with no tournament (mocksEngine
 * completing a draw it is still generating) hydrates no participant at all, and the index answers the same. Of the
 * tournament, only its participants' ids are read.
 *
 * TEAM, on request (`team`, the outcome view): a dual is indexed as any matchUp, with its lines nested
 * (`tieMatchUps`) and listed beside it, each line as hydration builds it through its dual (`processTieMatchUps`): the
 * dual's drawPositions, round and finishing positions, the collection's matchUpType and format, a BYE where the dual
 * is one, and sides from the dual's line-ups (`getCollectionAssignment`). Without `team`, a draw holding a TEAM matchUp
 * answers `unsupported` and its caller hydrates as before.
 *
 * Read-only: an entry shares nested objects (`score`, `sideExitProvenance`) with the stored matchUp.
 */
export type StructuralIndex = {
  matchUps: HydratedMatchUp[];
  unsupported?: typeof TEAM;
};

type BuildStructuralIndexArgs = {
  /** the top-level structures to index, the rest left out: what a working view indexes again after a write (§ 3.2) */
  structureIds?: Set<string>;
  /**
   * the matchUps to emit, a dual's lines with it: every entry is built from its structure's whole round profile and
   * assignments as before, so an emitted entry is the one the full build makes; the rest are not built
   */
  matchUpIds?: Set<string>;
  /** index TEAM duals and their lines; without it a draw holding one answers `unsupported` */
  team?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event?: Event;
};

// the context first and the stored matchUp over it, empty values dropped, as hydration does (`addMatchUpContext`)
const onlyDefined = (obj: object) => definedAttributes(obj, undefined, true, true);

/** Resolve stored seats for a mutation that has only the raw matchUp, restricting the index to this receiver. */
export function receiptView(matchUp: MatchUp, structureId: string | undefined, drawDefinition?: DrawDefinition) {
  if (!drawDefinition || !Object.keys(matchUp.sideExitProvenance ?? {}).some((key) => key.startsWith('["')))
    return undefined;
  const top =
    structureId &&
    drawDefinition.structures?.find(
      (s) => s.structureId === structureId || structuresOf(s)?.some((item) => item.structureId === structureId),
    );
  if (structureId && !top) return undefined;
  return buildStructuralIndex({
    drawDefinition,
    structureIds: top ? new Set([top.structureId]) : undefined,
    matchUpIds: new Set([matchUp.matchUpId]),
    team: true,
  }).matchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
}

export function storedSideReceipts(matchUp: MatchUp, structureId: string | undefined, drawDefinition?: DrawDefinition) {
  return currentSideReceipts(matchUp, receiptView(matchUp, structureId, drawDefinition), drawDefinition);
}

export function buildStructuralIndex({
  tournamentRecord,
  drawDefinition,
  structureIds,
  matchUpIds,
  event,
  team,
}: BuildStructuralIndexArgs): StructuralIndex {
  const matchUps: HydratedMatchUp[] = [];
  const participants = tournamentRecord?.participants;
  const participantIds = new Set((participants ?? []).map(({ participantId }) => participantId));
  // this build's own: the lines' teams and pairs are found in one lookup over the participants, built when a line
  // first needs it and dropped with the build, so the next build (after a write) reads the list as it then is
  const hydrationCache = createHydrationCache();
  for (const structure of drawDefinition.structures ?? []) {
    if (structureIds && !structureIds.has(structure.structureId)) continue;
    const indexed = indexStructure({
      hydrationCache,
      drawDefinition,
      participantIds,
      participants,
      structure,
      matchUpIds,
      event,
      team,
    });
    if (indexed.unsupported) return { matchUps: [], unsupported: indexed.unsupported };
    matchUps.push(...indexed.matchUps);
  }
  return { matchUps };
}

// whether `annotateScoreSets` changes a score under this format: a tiebreak-only or timed set (its own early return)
const annotatingFormats = new Map<string, boolean>();
function annotates(matchUpFormat: string): boolean {
  if (!annotatingFormats.has(matchUpFormat)) {
    const { finalSetFormat, setFormat, numberedSetFormats } = parse(matchUpFormat) ?? {};
    annotatingFormats.set(
      matchUpFormat,
      !!(numberedSetFormats ?? finalSetFormat?.tiebreakSet ?? setFormat?.tiebreakSet ?? setFormat?.timed),
    );
  }
  return !!annotatingFormats.get(matchUpFormat);
}

type Member = { matchUp: MatchUp; structureId: string; containerStructureId?: string };

function indexStructure({
  hydrationCache,
  drawDefinition,
  participantIds,
  participants,
  matchUpIds,
  structure,
  event,
  team,
}: {
  hydrationCache: HydrationCache;
  drawDefinition: DrawDefinition;
  participantIds: Set<string>;
  participants?: Participant[];
  matchUpIds?: Set<string>;
  structure: Structure;
  event?: Event;
  team?: boolean;
}): StructuralIndex {
  const items = structuresOf(structure);
  const members: Member[] = items
    ? items.flatMap((item) =>
        (matchUpsOf(item) ?? []).map((matchUp) => ({
          containerStructureId: structure.structureId,
          structureId: item.structureId,
          matchUp,
        })),
      )
    : (matchUpsOf(structure) ?? []).map((matchUp) => ({ matchUp, structureId: structure.structureId }));
  const isTeam = ({ matchUp }: Member) => !!matchUp.tieMatchUps || isMatchUpEventType(TEAM)(matchUp.matchUpType);
  if (!team && members.some(isTeam)) return { matchUps: [], unsupported: TEAM };

  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  // the first assignment of each drawPosition, as `getSide`'s scan finds it
  const assignmentsByPosition = new Map<number, PositionAssignment>();
  for (const assignment of positionAssignments)
    if (assignment.drawPosition && !assignmentsByPosition.has(assignment.drawPosition))
      assignmentsByPosition.set(assignment.drawPosition, assignment);
  const winnerLinkRoundNumbers = getWinnerLinkRoundNumbers({ structureId: structure.structureId, drawDefinition });
  const { roundProfile } = getRoundMatchUps({
    matchUps: members.map(({ matchUp }) => matchUp) as HydratedMatchUp[],
    winnerLinkRoundNumbers,
  });

  const shared = {
    positionAssignments,
    assignmentsByPosition,
    participantIds,
    roundProfile,
    drawDefinition,
    structure,
  };
  return {
    matchUps: members.flatMap((member) => {
      if (matchUpIds && !matchUpIds.has(member.matchUp.matchUpId)) return [];
      const entry = indexMatchUp({ ...member, ...shared, event });
      // an empty `tieMatchUps` is no dual: hydration drops the empty array (`onlyDefined`), and the entry holds none
      if (!member.matchUp.tieMatchUps?.length) return [entry];
      const lines = indexLines({ dual: member, dualEntry: entry, hydrationCache, participants, shared, event });
      entry.tieMatchUps = lines;
      return [entry, ...lines];
    }),
  };
}

type Shared = Omit<Parameters<typeof indexMatchUp>[0], keyof Member | 'event' | 'line'>;

/** a dual's lines, each built through its dual as hydration builds it (`processTieMatchUps`) */
function indexLines({
  hydrationCache,
  participants,
  dualEntry,
  shared,
  event,
  dual,
}: {
  hydrationCache: HydrationCache;
  participants?: Participant[];
  dualEntry: HydratedMatchUp;
  shared: Shared;
  event?: Event;
  dual: Member;
}): HydratedMatchUp[] {
  const { drawDefinition, structure, positionAssignments } = shared;
  const dualTieFormat = resolveTieFormat({ drawDefinition, structure, matchUp: dual.matchUp, event })?.tieFormat;
  const drawPositions = dual.matchUp.drawPositions ?? [];
  // the line-ups by side, as the dual's sides carry them; the team is found from the positions where none is given, or,
  // in a draw with no positions (an ad hoc league), from the side's team, as hydration hands it on (`processTieMatchUps`)
  const sideLineUps = dualEntry.sides?.map(({ drawPosition, sideNumber, lineUp, participantId }: any) => ({
    teamParticipant: sideTeam({ hydrationCache, participants, participantId }),
    drawPosition,
    sideNumber,
    lineUp,
  }));
  return (dual.matchUp.tieMatchUps ?? []).map((matchUp) => {
    // a line's own tieFormat, else its dual's (which already fell back to the structure, draw and event)
    const tieFormat: TieFormat | undefined =
      matchUp.tieFormat || matchUp.tieFormatId
        ? resolveTieFormat({ drawDefinition, structure, matchUp, event })?.tieFormat
        : dualTieFormat;
    const collection = tieFormat?.collectionDefinitions?.find(
      (definition) => definition.collectionId === matchUp.collectionId,
    );
    const unresolvedChoice = unresolvedCollectionChoice(collection);
    const matchUpType = unresolvedChoice
      ? undefined
      : matchUp.matchUpType ||
        collection?.matchUpType ||
        structure.matchUpType ||
        drawDefinition.matchUpType ||
        (!isMatchUpEventType(TEAM)(event?.eventType) && event?.eventType) ||
        undefined;
    const collectionAssignmentDetail = getCollectionAssignment({
      unresolvedChoice,
      collectionPosition: matchUp.collectionPosition,
      collectionId: matchUp.collectionId as string,
      tournamentParticipants: participants,
      positionAssignments,
      hydrationCache,
      drawDefinition,
      drawPositions,
      sideLineUps,
      matchUpType,
    });
    return indexMatchUp({
      ...shared,
      // a line is named as its dual: in a round robin, the group's structureId inside the container's
      containerStructureId: dual.containerStructureId,
      structureId: dual.structureId,
      matchUp,
      event,
      line: {
        unresolvedChoice,
        matchUpFormat:
          collection?.matchUpFormat ?? structure.matchUpFormat ?? drawDefinition.matchUpFormat ?? event?.matchUpFormat,
        finishingPositionRange: dualEntry.finishingPositionRange,
        collectionBye: dual.matchUp.matchUpStatus === BYE,
        roundNumber: dual.matchUp.roundNumber,
        matchUpTieId: dual.matchUp.matchUpId,
        collectionAssignmentDetail,
        drawPositions,
        matchUpType,
      },
    });
  });
}

/** a dual side's team participant, the values hydration hands its lines (`processTieMatchUps`) */
function sideTeam({
  hydrationCache,
  participants,
  participantId,
}: {
  hydrationCache: HydrationCache;
  participants?: Participant[];
  participantId?: string;
}) {
  if (!participantId) return undefined;

  // The first participant with this id is the team when it is a TEAM. When it is not (an id held twice, or by
  // another type), a TEAM further down the list may still hold it, and only the scan finds that one. Nobody
  // holding the id is nobody for the scan too.
  const participantLookup = getCachedParticipantLookup({ hydrationCache, tournamentParticipants: participants });
  const first = participantLookup?.firstById.get(participantId);
  const scanForTeam = () =>
    participantLookup && !first
      ? undefined
      : participants?.find(
          (participant) => participant.participantId === participantId && participant.participantType === TEAM,
        );
  const team = first?.participantType === TEAM ? first : scanForTeam();
  return (
    team &&
    definedAttributes({
      participantRoleResponsibilities: team.participantRoleResponsibilities,
      participantOtherName: team.participantOtherName,
      participantName: team.participantName,
      participantId: team.participantId,
      teamId: team.teamId,
    })
  );
}

/** what a line takes from its dual and its collection, over its own stored values where hydration puts it so */
type LineContext = {
  unresolvedChoice?: boolean;
  collectionAssignmentDetail: ReturnType<typeof getCollectionAssignment>;
  finishingPositionRange?: HydratedMatchUp['finishingPositionRange'];
  matchUpType?: string;
  matchUpFormat?: string;
  collectionBye: boolean;
  drawPositions: number[];
  matchUpTieId: string;
  roundNumber?: number;
};

function indexMatchUp({
  containerStructureId,
  positionAssignments,
  assignmentsByPosition,
  participantIds,
  drawDefinition,
  roundProfile,
  structureId,
  structure,
  matchUp,
  event,
  line,
}: Member & {
  line?: LineContext;
  assignmentsByPosition: Map<number, PositionAssignment>;
  positionAssignments: PositionAssignment[];
  participantIds: Set<string>;
  drawDefinition: DrawDefinition;
  roundProfile?: RoundProfile;
  structure: Structure;
  event?: Event;
}): HydratedMatchUp {
  const roundNumber = (matchUp.roundNumber ?? line?.roundNumber) as number;
  const round = roundNumber ? roundProfile?.[roundNumber] : undefined;
  const drawPositions = line?.drawPositions ?? matchUp.drawPositions ?? [];
  const matchUpType = line
    ? line.matchUpType
    : matchUp.matchUpType ||
      structure.matchUpType ||
      drawDefinition.matchUpType ||
      (!isMatchUpEventType(TEAM)(event?.eventType) && event?.eventType) ||
      undefined;
  // a line's format comes from its collection; a dual has none, its tieFormat standing in its place
  const matchUpFormat = line
    ? line.matchUpFormat
    : (matchUp.matchUpFormat ?? structure.matchUpFormat ?? drawDefinition.matchUpFormat ?? event?.matchUpFormat);

  const sides = buildMatchUpSides({
    unresolvedChoice: line?.unresolvedChoice,
    sourceDrawPositionRoundRanges: undefined,
    collectionAssignmentDetail: line?.collectionAssignmentDetail,
    seedAssignments: undefined,
    assignmentsByPosition,
    roundPosition: matchUp.roundPosition,
    positionAssignments,
    drawPositions,
    onlyDefined,
    roundProfile,
    roundNumber,
    matchUp,
  }).map((side) =>
    side.participantId !== undefined && participantIds.has(side.participantId)
      ? { ...side, participant: { participantId: side.participantId } }
      : side,
  );

  const entry = {
    ...onlyDefined({
      finishingPositionRange: matchUp.finishingPositionRange ?? line?.finishingPositionRange,
      matchUpFormat: matchUpType === TEAM ? undefined : matchUpFormat,
      hasFedDrawPosition: round?.hasFedDrawPosition,
      matchUpTieId: line?.matchUpTieId,
      feedRound: round?.feedRound,
      drawId: drawDefinition.drawId,
      containerStructureId,
      drawPositions,
      matchUpType,
      structureId,
      roundNumber,
    }),
    ...onlyDefined(matchUp),
    // a line of a BYE dual is a BYE, over the TO_BE_PLAYED it is stored as
    ...(line?.collectionBye ? { matchUpStatus: BYE } : {}),
    // Hydration filters nested score fields only in deep-copy mode; borrowed records retain empty score strings.
    ...(matchUp.score
      ? {
          score: deepCopyEnabled().enabled
            ? definedAttributes(matchUp.score, undefined, undefined, true)
            : makeDeepCopy(matchUp.score, true, true),
        }
      : {}),
    sides,
  } as HydratedMatchUp;
  if (entry.sideExitProvenance) projectExitReceiptSides(entry, structure, drawDefinition);
  // a tiebreak-only or timed set reads as hydration presents it (`annotateScoreSets`), on the entry's own copy
  if (matchUpFormat && entry.score?.scoreStringSide1 && annotates(matchUpFormat)) {
    entry.score = makeDeepCopy(entry.score, false, true);
    annotateScoreSets(entry, matchUpFormat);
  }
  return entry;
}
