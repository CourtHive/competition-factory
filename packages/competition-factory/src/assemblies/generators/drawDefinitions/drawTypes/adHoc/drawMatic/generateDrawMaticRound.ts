// Query
import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { getCompetitionPolicy } from '@Query/drawDefinition/competition/getCompetitionPolicy';
import { getCompetitionState } from '@Query/drawDefinition/competition/getCompetitionState';
import { buildIndividualIdsMap } from '@Query/participants/individualParticipantIds';

// Generators
import { generateAdHocMatchUps } from '@Generators/drawDefinitions/drawTypes/adHoc/generateAdHocMatchUps';
import { generateDynamicRatings } from '@Mutate/participants/scaleItems/generateDynamicRatings';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { formRatingsPolicy } from '@Helpers/ratings/competition/formRatingsPolicy';

// Acquire
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { findStructure } from '@Acquire/findStructure';

// Helpers
import { getPairingsData } from './getPairingsData';
import { getEncounters } from './getEncounters';
import { getPairings } from './getPairings';
import { isObject } from '@Tools/objects';
import { unique } from '@Tools/arrays';

// constants
import { TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { TEAM } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_PARTICIPANT_IDS,
  MISSING_STRUCTURE,
  NO_CANDIDATES,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// types
import type { DrawMaticCandidate } from './generateCandidate';
import { ResultType, ScaleItem } from '@Types/factoryTypes';
import type {
  DrawDefinition,
  MatchUp,
  Structure,
  EventTypeUnion,
  Event,
  Participant,
  Tournament,
} from '@Types/tournamentTypes';

// this should be in policyDefinitions
const ENCOUNTER_VALUE = 100;
const SAME_TEAM_VALUE = 100;

const MAX_ITERATIONS = 4000;

/**
 * The ratings a round pairs by, keyed by participantId: a number (an ad hoc or competition form rating), or the scale
 * item a dynamic rating run produced (`generateDynamicRatings`).
 */
export type DrawMaticRatings = Record<string, number | ScaleItem>;

type GenerateDrawMaticRoundArgs = {
  adHocRatings?: DrawMaticRatings;
  ignoreLastRoundNumber?: boolean;
  restrictEntryStatus?: boolean;
  iterationMatchUps?: MatchUp[];
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  generateMatchUps?: boolean;
  eventType?: EventTypeUnion;
  salted?: number | boolean;
  participantIds?: string[];
  dynamicRatings?: boolean;
  convertToELO?: boolean;
  refreshDynamic?: boolean;
  minimizeDelta?: boolean;
  encounterValue?: number;
  sameTeamValue?: number;
  maxIterations?: number;
  matchUpIds?: string[];
  structure?: Structure;
  random?: () => number;
  roundNumber?: number;
  structureId?: string;
  scaleName?: string;
  idPrefix?: string;
  isMock?: boolean;
  drawId?: string;
  event: Event;
};

export type DrawMaticRoundResult = {
  /** Persistable dynamic ratings for this round. Competition form values are only used for pairing. */
  ratingChanges?: Record<string, ScaleItem>;
  modifiedScaleValues?: DrawMaticRatings;
  participantIdPairings?: { participantIds: string[]; value: number }[];
  sourceRatingType?: string;
  candidatesCount?: number;
  outputScaleName?: string;
  /** the candidate with the smallest largest delta, which `minimizeDelta` pairs by */
  deltaCandidate?: DrawMaticCandidate;
  roundNumber?: number;
  matchUps?: MatchUp[];
  iterations?: number;
  success?: boolean;
  maxDelta?: number;
  maxDiff?: number;
};

export function generateDrawMaticRound(params: GenerateDrawMaticRoundArgs): ResultType & DrawMaticRoundResult {
  return drawMaticRound(params);
}

export function retiredRatingOption(params: object) {
  if (Object.hasOwn(params, 'updateParticipantRatings')) {
    return {
      error: INVALID_VALUES,
      info: 'updateParticipantRatings was retired. Store ratingChanges with addDynamicRatings',
    };
  }
  return undefined;
}

/** The multi-round generator carries its private calculation forward without writing the tournament. */
export function drawMaticRound(
  params: GenerateDrawMaticRoundArgs,
  priorRatings?: Readonly<Record<string, ScaleItem>>,
): ResultType & DrawMaticRoundResult {
  const refusal = retiredRatingOption(params);
  if (refusal) return refusal;
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return storedRefusal;
  const {
    encounterValue = ENCOUNTER_VALUE,
    sameTeamValue = SAME_TEAM_VALUE,
    maxIterations = MAX_ITERATIONS,
    generateMatchUps = true,
    ignoreLastRoundNumber,
    iterationMatchUps, // necessary when called iteratively and matchUps are not yet added to structure
    tournamentRecord,
    dynamicRatings,
    participantIds,
    drawDefinition,
    roundNumber,
    structureId,
    matchUpIds,
    eventType,
    scaleName,
    idPrefix,
    isMock,
    salted,
    event,
  } = params;

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!params.structure && !structureId) return { error: STRUCTURE_NOT_FOUND };
  const structure = params.structure ?? findStructure({ drawDefinition, structureId }).structure;
  if (!structure || !isObject(structure)) return { error: MISSING_STRUCTURE };

  if (!participantIds?.length) return { error: MISSING_PARTICIPANT_IDS };

  // create valueObject for each previous encounter within the structure
  const consideredMatchUps = [...(iterationMatchUps ?? []), ...(matchUpsOf(structure) ?? [])];
  const { encounters } = getEncounters({ matchUps: consideredMatchUps });

  const tournamentParticipants = tournamentRecord?.participants ?? [];
  let modifiedScaleValues: DrawMaticRatings = Object.create(null);
  let ratingChanges: Record<string, ScaleItem> | undefined;
  let sourceRatingType: string | undefined;

  // Competition policy overrides legacy dynamicRatings
  const { competitionPolicy } = getCompetitionPolicy({ tournamentRecord, drawDefinition, event });
  // a form rating that names a ratings policy the factory cannot rate by is refused before anything is generated
  const formCheck = formRatingsPolicy(competitionPolicy);
  if (formCheck.error) return { error: formCheck.error, info: formCheck.info };
  const { competitionState } = competitionPolicy
    ? getCompetitionState({ drawDefinition, competitionPolicy })
    : { competitionState: undefined };
  const useCompetitionRatings =
    competitionPolicy && competitionState && competitionPolicy.pairingPolicy.ratingSource === 'DYNAMIC_FORM';

  if (useCompetitionRatings) {
    // Use dynamic form ratings from competition state instead of legacy dynamic ratings
    for (const [pid, pState] of Object.entries(competitionState.participantStates)) {
      modifiedScaleValues[pid] = pState.dynamicFormRating;
    }
  } else if (dynamicRatings) {
    const result = priorRoundRatings(params, structure, priorRatings);
    if (result?.error) return result;
    sourceRatingType = result?.sourceRatingType;
    const ratings = result?.modifiedScaleValues;
    if (ratings && Object.keys(ratings).length) {
      ratingChanges = ratings;
      modifiedScaleValues = ratings;
    }
  }

  const { valueObjects } = getValueObjects({
    tournamentParticipants,
    encounterValue,
    sameTeamValue,
    encounters,
  });

  // deltaObjects contain the difference in ratings between two participants
  // {
  //  'P-I-0|P-I-1': 0,
  //  'P-I-0|P-I-2': 0,
  //  'P-I-0|P-I-3': 0
  // }
  // a PAIR/TEAM sharing an individual with another cannot meet it; excluded from the pool rather
  // than penalized, because generateCandidate minimizes and always emits its best candidate
  const individualIdsMap = buildIndividualIdsMap(tournamentParticipants);
  const { uniquePairings, possiblePairings, deltaObjects } = getPairingsData({
    individualIdsMap,
    participantIds,
  });

  // if { dynamicRatings } then modifiedScaleValues will be used to modify valueObjects
  const adHocRatings = Object.values(modifiedScaleValues).length ? modifiedScaleValues : params.adHocRatings;
  const paringParams = {
    minimizeDelta: params.minimizeDelta,
    tournamentParticipants,
    individualIdsMap,
    possiblePairings,
    participantIds,
    uniquePairings,
    drawDefinition,
    maxIterations,
    adHocRatings,
    deltaObjects,
    valueObjects,
    random: params.random,
    eventType,
    scaleName,
    structure,
    salted,
  };

  const { candidatesCount, participantIdPairings, deltaCandidate, iterations, candidate } = getPairings(paringParams);
  if (!candidatesCount) return { error: NO_CANDIDATES };

  let generatedRoundNumber;
  let matchUps;

  if (generateMatchUps) {
    const result = generateAdHocMatchUps({
      structureId: structure?.structureId,
      ignoreLastRoundNumber,
      participantIdPairings,
      newRound: true,
      drawDefinition,
      roundNumber,
      matchUpIds,
      idPrefix,
      isMock,
      event,
    });
    if (result.error) return result;
    generatedRoundNumber = result.roundNumber;
    matchUps = result.matchUps;
  }

  // the round reports the gaps of the candidate it was paired by
  const { maxDelta, maxDiff } = params.minimizeDelta ? deltaCandidate : candidate;

  return {
    roundNumber: generatedRoundNumber,
    participantIdPairings,
    ...(ratingChanges && { ratingChanges }),
    modifiedScaleValues,
    sourceRatingType,
    candidatesCount,
    deltaCandidate,
    ...SUCCESS,
    iterations,
    matchUps,
    maxDelta,
    maxDiff,
  };
}

function priorRoundRatings(
  params: GenerateDrawMaticRoundArgs,
  structure: Structure,
  priorRatings?: Readonly<Record<string, ScaleItem>>,
): ReturnType<typeof generateDynamicRatings> | undefined {
  const matchUps = matchUpsOf(structure) ?? [];
  const lastRoundNumber = Math.max(...(unique(matchUps.map(({ roundNumber }) => roundNumber)) as number[]), 0);
  if (!lastRoundNumber) return;
  // dynamic ratings are rated from the record's participants: asked for without a record, they are refused rather
  // than the round being paired unrated
  const tournamentRecord = params.tournamentRecord;
  if (!tournamentRecord) return checkRequiredParameters(params, [{ [TOURNAMENT_RECORD]: true }]);
  const matchUpIds = matchUps
    .filter(({ roundNumber }) => roundNumber === lastRoundNumber)
    .map(({ matchUpId }) => matchUpId);
  return generateDynamicRatings(
    {
      ratingType: params.scaleName ?? params.event?.category?.ratingType,
      tournamentRecord,
      drawDefinition: params.drawDefinition,
      convertToELO: params.convertToELO,
      refreshDynamic: params.refreshDynamic,
      asDynamic: true,
      matchUpIds,
    },
    priorRatings,
  );
}

function getValueObjects({
  encounters,
  tournamentParticipants,
  encounterValue,
  sameTeamValue,
}: {
  encounters: string[];
  tournamentParticipants: Participant[];
  encounterValue: number;
  sameTeamValue: number;
}) {
  // valueObjects provide "weighting" to each possible pairing of participants
  // {
  //  'P-I-0|P-I-1': 1,
  //  'P-I-0|P-I-2': 1,
  //  'P-I-0|P-I-3': 1
  // }

  const valueObjects: { [key: string]: number } = {};
  for (const pairing of encounters) {
    if (!valueObjects[pairing]) valueObjects[pairing] = 0;
    valueObjects[pairing] += encounterValue;
  }

  const teamParticipants = tournamentParticipants?.filter(({ participantType }) => participantType === TEAM);
  if (teamParticipants) {
    // add SAME_TEAM_VALUE for participants who appear on the same team
    for (const teamParticipant of teamParticipants) {
      const participantIds = teamParticipant.individualParticipantIds ?? [];
      const { uniquePairings } = getPairingsData({ participantIds });
      for (const pairing of uniquePairings) {
        if (!valueObjects[pairing]) valueObjects[pairing] = 0;
        valueObjects[pairing] += sameTeamValue;
      }
    }
  }

  return { valueObjects };
}
