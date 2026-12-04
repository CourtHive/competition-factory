// Query
import { buildIndividualIdsMap, getSharedIndividualConflicts } from '@Query/participants/individualParticipantIds';
import { getCompetitionPolicy } from '@Query/drawDefinition/competition/getCompetitionPolicy';
import { getCompetitionState } from '@Query/drawDefinition/competition/getCompetitionState';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';

// Generators
import { getParticipantIds } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getParticipantIds';
import { generateAdHocMatchUps } from '@Generators/drawDefinitions/drawTypes/adHoc/generateAdHocMatchUps';
import { formRatingsPolicy } from '@Helpers/ratings/competition/formRatingsPolicy';
import { swissPolicyOf } from '@Query/drawDefinitions/swiss/swissPolicyOf';
import { getAdHocRatings } from '@Query/participants/getAdHocRatings';
import { generateSwissPairings } from './swissPairing';

// Acquire
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { findStructure } from '@Acquire/findStructure';

// constants
import { QUALIFYING, WINNER } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_DRAW_DEFINITION,
  SHARED_INDIVIDUAL_PARTICIPANT,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// types
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import type { SwissPolicy } from '@Types/swissTypes';
import { ResultType } from '@Types/factoryTypes';

type GenerateSwissRoundArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  swissPolicy?: SwissPolicy;
  participantIds?: string[];
  structureId?: string;
  matchUpIds?: string[];
  scaleName?: string;
  idPrefix?: string;
  isMock?: boolean;
  event: Event;
};

type GenerateSwissRoundResult = ResultType & {
  byeParticipantId?: string;
  roundNumber?: number;
  matchUps?: MatchUp[];
};

export function generateSwissRound(params: GenerateSwissRoundArgs): GenerateSwissRoundResult {
  const { drawDefinition, tournamentRecord, event } = params;
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return storedRefusal as GenerateSwissRoundResult;

  const structure = params.structureId
    ? findStructure({ drawDefinition, structureId: params.structureId }).structure
    : // Prefer a MAIN stage ad-hoc structure (e.g. Swiss main) over any other (qualifying placeholder)
      (drawDefinition.structures?.find((s) => s.stage === 'MAIN' && isAdHoc({ structure: s })) ??
      drawDefinition.structures?.find((s) => isAdHoc({ structure: s })));

  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  const idsResult = getParticipantIds({ ...params, restrictEntryStatus: true, targetStage: structure.stage });
  if (idsResult.error) return idsResult;
  const entryParticipantIds = idsResult.participantIds ?? [];

  // Include qualifier winners from linked qualifying structures.
  // Collected from either the roster (a qualifier placed in a reserved seat, or a participant already playing here)
  // or by reading the final round of qualifying matchUps (for Swiss/ad-hoc main structures that
  // can't use the standard qualifierProgression flow which requires matchUps).
  // The roster lists every entrant (`isAdHocRoster`), so an entrant who is no longer selected is not paired by it.
  const playingIds = new Set(
    (matchUpsOf(structure) ?? []).flatMap((matchUp) => (matchUp.sides ?? []).map((side) => side.participantId)),
  );
  const positionParticipantIds =
    positionAssignmentsOf(structure)
      ?.filter((pa) => pa.qualifier || playingIds.has(pa.participantId))
      .map((pa) => pa.participantId)
      .filter((pid: string | undefined): pid is string => !!pid) ?? [];

  const qualifierWinnerIds = getQualifierWinners({ drawDefinition, targetStructureId: structure.structureId });

  const participantIds = Array.from(
    new Set([...entryParticipantIds, ...positionParticipantIds, ...qualifierWinnerIds]),
  );

  // Swiss pairs every entrant in every round (bar one bye) and ranks each by its own record. Entrants
  // sharing an individual can neither meet nor play in the same round, so that promise cannot be kept;
  // the round is refused rather than silently generated short, as the round robin shape does.
  const conflictingPairs = getSharedIndividualConflicts({
    individualIdsMap: buildIndividualIdsMap(tournamentRecord?.participants),
    participantIds,
  });
  if (conflictingPairs.length) {
    return {
      error: SHARED_INDIVIDUAL_PARTICIPANT,
      info: 'a swiss round requires entrants that do not share individuals',
      context: { conflictingPairs },
    };
  }

  // Competition policy: use dynamic form ratings when available
  const { competitionPolicy } = getCompetitionPolicy({ tournamentRecord, drawDefinition, event });
  // a form rating that names a ratings policy the factory cannot rate by is refused before anything is generated
  const formCheck = formRatingsPolicy(competitionPolicy);
  if (formCheck.error) return { error: formCheck.error, info: formCheck.info };
  const { competitionState } = competitionPolicy
    ? getCompetitionState({ drawDefinition, competitionPolicy })
    : { competitionState: undefined };

  let adHocRatings: Record<string, number>;
  if (competitionPolicy && competitionState && competitionPolicy.pairingPolicy.ratingSource === 'DYNAMIC_FORM') {
    adHocRatings = {};
    for (const [pid, pState] of Object.entries(competitionState.participantStates)) {
      adHocRatings[pid] = pState.dynamicFormRating;
    }
  } else {
    // get ratings for initial round seeding
    adHocRatings = getAdHocRatings({
      participantIds,
      tournamentRecord,
      scaleName: params.scaleName,
      event,
    });
  }

  // get swiss policy from extension or params
  const policyResult = swissPolicyOf({ drawDefinition, swissPolicy: params.swissPolicy });
  if (policyResult.error) return { error: policyResult.error, info: policyResult.info };
  const { swissPolicy } = policyResult;

  const existingMatchUps = matchUpsOf(structure) ?? [];

  const { participantIdPairings, byeParticipantId } = generateSwissPairings({
    allowDraws: swissPolicy?.allowDraws,
    byePoints: swissPolicy?.byePoints,
    matchUps: existingMatchUps,
    participantIds,
    adHocRatings,
  });

  const result = generateAdHocMatchUps({
    structureId: structure.structureId,
    participantIdPairings,
    matchUpIds: params.matchUpIds,
    idPrefix: params.idPrefix,
    isMock: params.isMock,
    drawDefinition,
    newRound: true,
    event,
  });

  if (result.error) return result;

  return {
    roundNumber: result.roundNumber,
    matchUps: result.matchUps,
    byeParticipantId,
    ...SUCCESS,
  };
}

/**
 * Collect participantIds of qualifying structure winners for a given target structure.
 * Finds all WINNER-type links targeting the structure whose source is a QUALIFYING structure,
 * then reads the winners of the qualifying matchUps at the source round.
 */
function getQualifierWinners({
  drawDefinition,
  targetStructureId,
}: {
  drawDefinition: DrawDefinition;
  targetStructureId: string;
}): string[] {
  const links = drawDefinition.links ?? [];
  const relevantLinks = links.filter(
    (link) => link.linkType === WINNER && link.target?.structureId === targetStructureId,
  );
  const winnerIds: string[] = [];
  for (const link of relevantLinks) {
    const sourceStructure = drawDefinition.structures?.find((s) => s.structureId === link.source?.structureId);
    if (sourceStructure?.stage !== QUALIFYING) continue;

    const sourceRound = link.source?.roundNumber;
    // roundNumber 0 is the placeholder link (no qualifying structure generated yet)
    if (!sourceRound) continue;

    const { matchUps } = getAllStructureMatchUps({
      matchUpFilters: { roundNumbers: [sourceRound], isCollectionMatchUp: false, hasWinningSide: true },
      afterRecoveryTimes: false,
      structure: sourceStructure,
      inContext: true,
    });
    for (const m of matchUps ?? []) {
      const winningSide = m.sides?.find((s) => s?.sideNumber === m.winningSide);
      if (winningSide?.participantId) winnerIds.push(winningSide.participantId);
    }
  }
  return winnerIds;
}
