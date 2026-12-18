import { generateDrawDefinition } from '@Generators/drawDefinitions/generateDrawDefinition/generateDrawDefinition';
import { drawMatic } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/drawMatic';
import { addDynamicRatings } from '@Mutate/participants/scaleItems/addDynamicRatings';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { completeDrawMatchUps } from '@Generators/simulation/completeDrawMatchUps';
import { getQualifyingEntryPlan } from '@Helpers/entries/getQualifyingEntryPlan';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { resolveCompletionOptions } from './resolveCompletionOptions';
import { addEventTimeItem } from '@Mutate/timeItems/addTimeItem';
import { applyOutcomes } from '@Mutate/simulation/applyOutcomes';
import { getParticipantId } from '@Functions/global/extractors';
import { isValidExtension } from '@Validators/isValidExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { generatePooledParticipants } from './generateParticipants';
import { countedGenders } from './generatePersons';
import { definedAttributes } from '@Tools/definedAttributes';
import { rebuildPairsAsMixed } from './rebuildPairsAsMixed';
import { withMockCollectionIds } from './mockCollectionIds';
import { participantIdPrefix } from './participantIdPrefix';
import { coercedGender } from '@Helpers/coercedGender';
import { processTieFormat } from './processTieFormat';
import { drawProfileArgs } from './drawProfileArgs';
import { isGendered } from '@Validators/isGendered';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isFemale } from '@Validators/isFemale';
import { findEvent } from '@Acquire/findEvent';
import { generateRange } from '@Tools/arrays';
import { isObject } from '@Tools/objects';
import { UUID } from '@Tools/UUID';
import {
  addAdHocMatchUpsRecorded,
  addDrawDefinitionRecorded,
  addEventEntriesRecorded,
  addEventRecorded,
  addFlightRecorded,
  addParticipantsRecorded,
  storedParticipants,
  automatedPlayoffPositioningRecorded,
  publishEventRecorded,
  setParticipantScaleItemRecorded,
} from './recordedWrites';

// constants and types
import { MAIN, QUALIFYING, ROUND_ROBIN_WITH_PLAYOFF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import {
  DRAW_DEFINITION_NOT_FOUND,
  ErrorType,
  EVENT_NOT_FOUND,
  INVALID_VALUES,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type { GenerateDrawDefinitionArgs, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { ApplyOutcomesArgs, DrawOutcome } from '@Mutate/simulation/applyOutcomes';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { ANY, FEMALE, MALE, MIXED } from '@Constants/genderConstants';
import { SINGLES, DOUBLES, HYBRID } from '@Constants/eventConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { OBJECT } from '@Constants/attributeConstants';
import { SEEDING } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { profileEventValues, profileTieFormat, type EventValues } from './profileEventValues';
import { nameMocks } from './nameMocks';
import type {
  DrawDefinition,
  Event,
  EventTypeUnion,
  Extension,
  Participant,
  StageTypeUnion,
  TieFormat,
  Tournament,
} from '@Types/tournamentTypes';
import type {
  MockCompletionOptions,
  MockDrawProfile,
  MockOutcome,
  MockParticipantsProfile,
  MockQualifyingProfile,
} from '@Types/mocksTypes';

type CompletionContext = MockCompletionOptions & {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  completionGoal?: number;
  matchUpFormat?: string;
  random?: () => number;
  event?: Event;
};
type CompleteOptions = Pick<CompletionContext, 'completionGoal' | 'completeAllMatchUps'>;
type GoComplete = (p: CompleteOptions) => ResultType | undefined;

/** A TEAM draw's team size, and the individuals it needs, by gender (written into `gendersCount`). */
function teamParticipantsShape({
  qualifyingParticipantsCount,
  drawProfileCopy,
  gendersCount,
  drawSize,
  random,
}: {
  drawProfileCopy: {
    teamGenders?: Record<string, number>;
    alternatesCount?: number;
    tieFormat?: unknown;
  };
  gendersCount: Record<string, number>;
  qualifyingParticipantsCount: number;
  random?: () => number;
  drawSize?: number;
}) {
  let {
    teamSize,
    genders,
  }: { teamSize: number; genders: ReturnType<typeof processTieFormat>['genders'] & Partial<Record<string, number>> } =
    processTieFormat({
      tieFormat: drawProfileCopy.tieFormat,
      alternatesCount: drawProfileCopy.alternatesCount || 0,
      // the draw sizes it also returns are not read here
      drawSize: drawSize ?? 0,
      random,
    });

  // Apply teamGenders override from drawProfile (floor, not ceiling)
  const teamGenders = drawProfileCopy.teamGenders;
  if (teamGenders) {
    for (const key of Object.keys(teamGenders)) {
      if (genders[key] !== undefined && teamGenders[key] > genders[key]) {
        genders[key] = teamGenders[key];
      }
    }
    // Ensure teamSize accommodates the overridden gender counts
    const genderTotal = (genders[MALE] || 0) + (genders[FEMALE] || 0);
    if (genderTotal > teamSize) teamSize = genderTotal;
  }

  Object.keys(genders).forEach((key) => {
    const coerced = coercedGender(key);
    if (coerced && isGendered(key) && genders[coerced]) {
      gendersCount[coerced] = (drawSize || 0) * genders[coerced];
    }
  });
  return {
    individualParticipantCount: teamSize * ((drawSize || 0) + qualifyingParticipantsCount),
    teamSize,
    genders,
  };
}

type DrawProfileValues = Pick<MockDrawProfile, 'category' | 'gender'>;

type EventParticipantsArgs = Pick<
  GenerateEventWithDrawArgs,
  'ratingsParameters' | 'tournamentRecord' | 'drawProfile' | 'drawIndex' | 'random' | 'uuids'
> &
  DrawProfileValues & {
    participantsProfile: MockParticipantsProfile;
    qualifyingParticipantsCount: number;
    drawParticipantsCount: number;
    drawProfileCopy: MockDrawProfile;
    participantType: string;
    categoryName?: string;
    buildTeams?: boolean;
    eventType: string;
    drawSize?: number;
    isHybrid: boolean;
  };

function generateEventParticipants({
  qualifyingParticipantsCount,
  participantsProfile,
  drawParticipantsCount,
  ratingsParameters,
  tournamentRecord,
  drawProfileCopy,
  participantType,
  categoryName,
  drawProfile,
  buildTeams,
  eventType,
  drawSize,
  isHybrid,
  drawIndex,
  category,
  gender,
  random,
  uuids,
}: EventParticipantsArgs): ResultType & { uniqueParticipantIds?: string[]; targetParticipants?: Participant[] } {
  let individualParticipantCount = drawParticipantsCount;
  const gendersCount = { [MALE]: 0, [FEMALE]: 0 };
  // a TEAM draw's shape; nothing else has one
  let teamShape: ReturnType<typeof teamParticipantsShape> | undefined;

  // MIXED DOUBLES: every PAIR must contain one MALE and one FEMALE member.
  // Without this, generatePersons hands generatePooledParticipants a random mix
  // and the sequential pair-builder produces same-sex pairs that then fail
  // checkValidEntries → ERR_INVALID_ENTRIES. Request balanced counts here
  // and re-pair the generated individuals at the bottom of this function.
  const isMixedDoubles = eventType === DOUBLES && coercedGender(gender) === MIXED;
  if (isMixedDoubles) {
    gendersCount[MALE] = drawParticipantsCount;
    gendersCount[FEMALE] = drawParticipantsCount;
  }

  if (isHybrid) {
    // HYBRID: half entries are INDIVIDUAL, half are PAIR
    // Need extra individuals to form the pairs
    const pairCount = Math.floor(drawParticipantsCount / 2);
    individualParticipantCount = drawParticipantsCount - pairCount + pairCount * 2;
  }

  if (eventType === TEAM) {
    teamShape = teamParticipantsShape({
      qualifyingParticipantsCount,
      drawProfileCopy,
      gendersCount,
      drawSize,
      random,
    });
    individualParticipantCount = teamShape.individualParticipantCount;
  }

  const idPrefix = participantIdPrefix({
    idPrefix: participantsProfile?.idPrefix,
    index: drawIndex,
    tournamentRecord,
    kind: 'D',
  });

  const result = generatePooledParticipants({
    ...participantsProfile,
    // the draw's own count wins, zero included
    scaledParticipantsCount: drawProfile.scaledParticipantsCount ?? participantsProfile.scaledParticipantsCount,
    participantsCount: individualParticipantCount,
    consideredDate: tournamentRecord?.startDate,
    consideredEndDate: tournamentRecord?.endDate,
    // An event gender is a person sex only when it is MALE or FEMALE. MIXED and ANY passed through
    // here gave every generated person sex MIXED or ANY, which `addParticipants` refuses.
    sex: isGendered(gender) ? gender : participantsProfile?.sex,
    // the most specific setting wins: the drawProfile's, then its participantsProfile's, then the call's
    rankingRange: drawProfile.rankingRange ?? participantsProfile?.rankingRange,
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    uuids: drawProfile.uuids || participantsProfile?.uuids || uuids,
    ratingsParameters,
    participantType,
    // a gender tallied at 0 was not requested; an explicit 0 would ask for none of it
    gendersCount: countedGenders(gendersCount),
    idPrefix,
    category,
    random,
  });
  if (result.error) return result;
  let unique = result.participants as Participant[];

  // update categoryName **after** generating participants: on the profile's category, which later generation
  // reads. The event has its own copy, named when it was built, since it is on the record by now
  if (category) category.categoryName = categoryName;

  if (isMixedDoubles) {
    rebuildPairsAsMixed(unique);
  }

  if (tournamentRecord) {
    const result = addParticipantsRecorded({
      participants: unique,
      tournamentRecord,
    });
    if (result.error) return result;
    // addParticipants stores normalized copies: what follows (team dealing by sex, jersey details) reads and writes
    // the participants as stored
    unique = storedParticipants(tournamentRecord, unique);
  }

  const uniqueParticipantIds: string[] = [];
  unique.forEach(({ participantId }) => uniqueParticipantIds.push(participantId));
  let targetParticipants: Participant[] = unique;

  if (teamShape) {
    const teamResult = buildTeamParticipants({
      genders: teamShape.genders,
      teamSize: teamShape.teamSize,
      drawParticipantsCount,
      tournamentRecord,
      drawProfileCopy,
      buildTeams,
      unique,
      random,
    });
    if (teamResult.error) return teamResult;
    targetParticipants = teamResult.teamParticipants!;
  }

  if (isHybrid) {
    const hybridResult = buildHybridParticipants({
      drawParticipantsCount,
      tournamentRecord,
      unique,
      random,
    });
    if (hybridResult.error) return hybridResult;
    targetParticipants = hybridResult.targetParticipants!;
  }

  return { uniqueParticipantIds, targetParticipants };
}

function buildTeamParticipants({
  drawParticipantsCount,
  tournamentRecord,
  drawProfileCopy,
  buildTeams,
  genders,
  teamSize,
  unique,
  random,
}: Pick<
  EventParticipantsArgs,
  'drawParticipantsCount' | 'tournamentRecord' | 'drawProfileCopy' | 'buildTeams' | 'random'
> &
  Pick<ReturnType<typeof teamParticipantsShape>, 'genders' | 'teamSize'> & {
    unique: Participant[];
  }): ResultType & { teamParticipants?: Participant[] } {
  const maleIndividualParticipantIds = genders[MALE]
    ? unique
        .filter(({ participantType: pt, person }: Participant) => pt === INDIVIDUAL && person?.sex === MALE)
        .map(getParticipantId)
    : [];
  const femaleIndividualParticipantIds = genders[FEMALE]
    ? unique
        .filter(({ participantType: pt, person }: Participant) => pt === INDIVIDUAL && isFemale(person?.sex))
        .map(getParticipantId)
    : [];
  const maleSet = new Set(maleIndividualParticipantIds);
  const femaleSet = new Set(femaleIndividualParticipantIds);
  const remainingParticipantIds = unique
    .filter(({ participantType: pt }: Participant) => pt === INDIVIDUAL)
    .map(getParticipantId)
    .filter((pid: string) => !maleSet.has(pid) && !femaleSet.has(pid));

  const teamNames = [
    ...(drawProfileCopy.teamNames ?? []),
    ...nameMocks({ count: drawParticipantsCount, random }).names,
  ];
  const mixedCount = teamSize - (genders[MALE] + genders[FEMALE]);
  let fIndex = 0,
    mIndex = 0,
    rIndex = 0;
  const teamParticipants: Participant[] = generateRange(0, drawParticipantsCount).map((teamIndex) => {
    const fPIDs = femaleIndividualParticipantIds.slice(fIndex, fIndex + genders[FEMALE]);
    const mPIDs = maleIndividualParticipantIds.slice(mIndex, mIndex + genders[MALE]);
    const rIDs = remainingParticipantIds.slice(rIndex, rIndex + mixedCount);
    fIndex += genders[FEMALE];
    mIndex += genders[MALE];
    rIndex += mixedCount;

    const individualParticipantIds = buildTeams !== false ? [...fPIDs, ...mPIDs, ...rIDs] : []; // NOSONAR
    const teamName = teamNames[teamIndex] || `Team ${teamIndex + 1}`;
    const teamId = UUID(undefined, random);

    // Add jersey details to individual members' biographicalInformation
    if (buildTeams !== false) {
      let jerseyNumber = 1;
      for (const pid of individualParticipantIds) {
        const member = unique.find((p: Participant) => p.participantId === pid);
        if (member?.person) {
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value is replaced, as before
          if (!member.person.biographicalInformation) member.person.biographicalInformation = {};
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value is replaced, as before
          if (!member.person.biographicalInformation.teamAttributes) {
            member.person.biographicalInformation.teamAttributes = [];
          }
          member.person.biographicalInformation.teamAttributes.push({
            jerseyName: member.person.standardFamilyName?.toUpperCase(),
            jerseyNumber: String(jerseyNumber),
            teamName,
            teamId,
          });
          jerseyNumber += 1;
        }
      }
    }

    return {
      participantOtherName: `TM${teamIndex + 1}`,
      participantName: teamName,
      participantId: teamId,
      participantRole: COMPETITOR,
      individualParticipantIds,
      participantType: TEAM,
      useOtherName: false,
    };
  });
  // a standalone call (no tournamentRecord) returns its teams without writing them, as a hybrid draw's pairs are
  if (tournamentRecord) {
    const result = addParticipantsRecorded({
      participants: teamParticipants as Participant[],
      tournamentRecord,
    });
    if (!result.success) return result;
  }
  return { teamParticipants };
}

type HybridResult = ResultType & { targetParticipants?: Participant[] };

function buildHybridParticipants({
  drawParticipantsCount,
  tournamentRecord,
  unique,
  random,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'random'> & {
  drawParticipantsCount: number;
  unique: Participant[];
}): HybridResult {
  const individuals = unique.filter(({ participantType: pt }) => pt === INDIVIDUAL);
  const soloCount = drawParticipantsCount - Math.floor(drawParticipantsCount / 2);
  const pairMemberIndividuals = individuals.slice(soloCount);
  const pairParticipants: Participant[] = [];

  for (let i = 0; i + 1 < pairMemberIndividuals.length; i += 2) {
    const m1 = pairMemberIndividuals[i];
    const m2 = pairMemberIndividuals[i + 1];
    pairParticipants.push({
      participantName: `${m1.person?.standardGivenName ?? 'A'} / ${m2.person?.standardGivenName ?? 'B'}`,
      individualParticipantIds: [m1.participantId, m2.participantId],
      participantRole: COMPETITOR,
      participantType: PAIR,
      participantId: UUID(undefined, random),
    });
  }

  if (pairParticipants.length && tournamentRecord) {
    const result = addParticipantsRecorded({
      participants: pairParticipants as Participant[],
      tournamentRecord,
    });
    if (!result.success) return result;
  }

  return { targetParticipants: [...individuals.slice(0, soloCount), ...pairParticipants] };
}

function addQualifyingEntries({
  qualifyingParticipantIds,
  autoEntryPositions,
  qualifyingProfiles,
  tournamentRecord,
  event,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'autoEntryPositions'> & {
  qualifyingParticipantIds: string[];
  qualifyingProfiles: NonNullable<MockDrawProfile['qualifyingProfiles']>;
  event: Event;
}) {
  let qualifyingIndex = 0; // used to take slices of participants array

  for (const { participantsCount, entryStageSequence, roundTarget } of getQualifyingEntryPlan(qualifyingProfiles)) {
    const participantIds = qualifyingParticipantIds.slice(qualifyingIndex, qualifyingIndex + participantsCount);
    const result = addEventEntriesRecorded({
      entryStage: QUALIFYING,
      entryStageSequence,
      autoEntryPositions,
      tournamentRecord,
      participantIds,
      roundTarget,
      event,
    });
    if (result.error) return result;

    qualifyingIndex += participantsCount;
  }

  return undefined;
}

function processOutcomes({
  matchUpStatusProfile,
  completeAllMatchUps,
  randomWinningSide,
  tournamentRecord,
  drawDefinition,
  completionGoal,
  matchUpFormat,
  drawProfile,
  drawType,
  random,
  event,
}: CompletionContext & {
  drawType: NonNullable<MockDrawProfile['drawType']>;
  drawProfile: MockDrawProfile;
}): ResultType & { goComplete?: GoComplete } {
  const goComplete: GoComplete = (p) => {
    const result = completeDrawMatchUps({
      completeAllMatchUps: p.completeAllMatchUps,
      completionGoal: p.completionGoal,
      matchUpStatusProfile,
      randomWinningSide,
      tournamentRecord,
      drawDefinition,
      matchUpFormat,
      random,
      event,
    });
    if (result.error) return result;

    if (drawType === ROUND_ROBIN_WITH_PLAYOFF) {
      // the playoff takes this pass's options: a goal's pass never completes the whole playoff
      const rrResult = completeRoundRobinPlayoff({
        completeAllMatchUps: p.completeAllMatchUps,
        completedCount: result.completedCount,
        completionGoal: p.completionGoal,
        matchUpStatusProfile,
        randomWinningSide,
        tournamentRecord,
        drawDefinition,
        matchUpFormat,
        random,
        event,
      });
      if (rrResult?.error) return rrResult;
    }
    return undefined;
  };

  // NOTE: completionGoal implies something less than "all matchUps"
  // ==> do this first with the assumption that any outcomes must come after
  // a completion error is the generation's error: discarded, a fixture reported success with its
  // matchUps unplayed (2026-10-17: gendered TEAM lineups refused, nothing completed, success: true)
  if (completionGoal) {
    const goalResult = goComplete({ completionGoal });
    if (goalResult?.error) return goalResult;
  }

  if (drawProfile.outcomes) {
    const outcomesResult = applyDefinedOutcomes({
      outcomes: drawProfile.outcomes,
      tournamentRecord,
      drawDefinition,
      event,
    });
    if (outcomesResult?.error) return outcomesResult;
  }

  // NOTE: do this last => complete any matchUps which have not already been completed; a completionGoal wins over
  // completeAllMatchUps: exactly that many are completed, as on the eventProfiles path
  if (completeAllMatchUps && !completionGoal) {
    const completeResult = goComplete({ completeAllMatchUps });
    if (completeResult?.error) return completeResult;
  }

  return { goComplete };
}

function completeRoundRobinPlayoff({
  matchUpStatusProfile,
  completeAllMatchUps,
  randomWinningSide,
  tournamentRecord,
  drawDefinition,
  completedCount,
  completionGoal,
  matchUpFormat,
  random,
  event,
}: CompletionContext & { completedCount?: number }) {
  const mainStructure = drawDefinition.structures?.find((structure) => structure.stage === MAIN);
  if (!mainStructure) return { error: STRUCTURE_NOT_FOUND };

  automatedPlayoffPositioningRecorded({
    structureId: mainStructure.structureId,
    tournamentRecord,
    drawDefinition,
    event,
  });
  // ignore when positioning cannot occur because of incomplete source structure

  const playoffCompletionGoal = completionGoal ? completionGoal - (completedCount ?? 0) : undefined;
  const result = completeDrawMatchUps({
    completionGoal: completionGoal ? playoffCompletionGoal : undefined,
    matchUpStatusProfile,
    completeAllMatchUps,
    randomWinningSide,
    tournamentRecord,
    drawDefinition,
    matchUpFormat,
    random,
    event,
  });
  if (result.error) return result;

  return undefined;
}

// outcomes by draw coordinates are the public `applyOutcomes`; a profile's outcome that matches
// nothing (or a BYE) is skipped as it always was
export function applyDefinedOutcomes({
  tournamentRecord,
  drawDefinition,
  outcomes,
  event,
}: Omit<ApplyOutcomesArgs, 'outcomes'> & { outcomes: MockOutcome[] }) {
  // each outcome's status and stage are checked where it is applied, by setMatchUpStatus
  const result = applyOutcomes({ tournamentRecord, drawDefinition, outcomes: outcomes as DrawOutcome[], event });
  return result.error ? result : undefined;
}

function processIterativeAdHoc({
  tournamentRecord,
  drawDefinition,
  drawProfileCopy,
  drawProfile,
  goComplete,
  category,
  isMock,
  event,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'isMock'> &
  Pick<DrawProfileValues, 'category'> & {
    goComplete: GoComplete;
    drawProfileCopy: MockDrawProfile;
    drawDefinition: DrawDefinition;
    drawProfile: MockDrawProfile;
    event: Event;
  }) {
  const totalRounds = drawProfileCopy.roundsCount ?? 0;
  // as generateDrawDefinition reads them, which validates them
  const { drawMatic: drawMaticOptions, matchUpType } = drawProfileArgs(drawProfile);
  const scaleName = drawMaticOptions?.scaleName ?? drawProfile.scaleName ?? category?.ratingType;

  for (let i = 2; i <= totalRounds; i++) {
    // Generate next round using drawMatic with dynamic ratings
    const drawMaticResult = drawMatic({
      eventType: drawMaticOptions?.eventType ?? matchUpType,
      // dynamic ratings are read from and stored on the record's participants: without a record none are asked for
      dynamicRatings: !!scaleName && !!tournamentRecord,
      generateMatchUps: true,
      tournamentRecord,
      drawDefinition,
      roundsCount: 1,
      scaleName,
      isMock,
      event,
    });
    if (drawMaticResult.error) return drawMaticResult;
    for (const { ratingChanges } of drawMaticResult.roundResults ?? []) {
      // without a tournamentRecord there are no participants to store the ratings on; later rounds pair unrated
      if (!ratingChanges || !tournamentRecord) continue;
      const applied = addDynamicRatings({
        tournamentRecord,
        modifiedScaleValues: ratingChanges,
        removePriorValues: true,
      });
      if (applied.error) return applied;
    }

    if (drawMaticResult.matchUps?.length) {
      const addResult = addAdHocMatchUpsRecorded({
        matchUps: drawMaticResult.matchUps,
        suppressNotifications: true,
        tournamentRecord,
        drawDefinition,
        event,
      });
      if (addResult.error) return addResult;
    }

    // Complete this round's matchUps
    const completeResult = goComplete({ completeAllMatchUps: true });
    if (completeResult?.error) return completeResult;
  }

  return undefined;
}

function addMockEntries({
  qualifyingParticipantsCount,
  consideredParticipants,
  isEventParticipantType,
  excessParticipantAlternates,
  tournamentAlternates,
  autoEntryPositions,
  qualifyingProfiles,
  participantsCount,
  alternatesCount,
  tournamentRecord,
  participantIds,
  isEventGender,
  drawSize,
  isMock,
  event,
  stage,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'autoEntryPositions' | 'isMock'> &
  Pick<MockDrawProfile, 'qualifyingProfiles' | 'stage'> & {
    isEventGender: ReturnType<typeof filterConsideredParticipants>['isEventGender'];
    isEventParticipantType: (participant: Participant) => boolean;
    consideredParticipants: Participant[];
    excessParticipantAlternates: boolean;
    qualifyingParticipantsCount: number;
    tournamentAlternates: number;
    participantsCount: number;
    alternatesCount: number;
    participantIds: string[];
    drawSize?: number;
    event: Event;
  }) {
  if (isMock && participantIds?.length) {
    const result = addEventEntriesRecorded({
      autoEntryPositions,
      // a profile's stage as addEventEntries takes it
      entryStage: stage as StageTypeUnion | undefined,
      tournamentRecord,
      participantIds,
      event,
    });
    if (result.error) return result;
  }

  const qualifyingParticipantIds = qualifyingParticipantsCount
    ? consideredParticipants
        .slice(participantsCount, participantsCount + qualifyingParticipantsCount)
        .map((p: Participant) => p.participantId)
    : [];

  // qualifying participants are counted from the qualifyingProfiles
  if (isMock && qualifyingProfiles && qualifyingParticipantIds.length) {
    const qResult = addQualifyingEntries({
      qualifyingParticipantIds,
      autoEntryPositions,
      qualifyingProfiles,
      tournamentRecord,
      event,
    });
    if (qResult?.error) return qResult;
  }

  const participantIdSet = new Set(participantIds);
  const alternatesParticipantIds = excessParticipantAlternates
    ? tournamentRecord?.participants
        ?.filter(({ participantId }: Participant) => !participantIdSet.has(participantId))
        .filter(isEventParticipantType)
        .filter(isEventGender)
        // without a drawSize there are no places left over: the tournament's alternates are taken
        .slice(0, alternatesCount || (drawSize !== undefined && drawSize - participantsCount) || tournamentAlternates)
        .map((p: Participant) => p.participantId)
    : undefined;

  if (isMock && alternatesParticipantIds?.length) {
    const result = addEventEntriesRecorded({
      participantIds: alternatesParticipantIds,
      autoEntryPositions: false,
      entryStatus: ALTERNATE,
      tournamentRecord,
      event,
    });
    if (result.error) return result;
  }

  return undefined;
}

function applySeedingScales({
  tournamentRecord,
  participantIds,
  seedingScaleName,
  seedsCount,
  startDate,
  eventType,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'startDate'> &
  Pick<MockDrawProfile, 'seedsCount' | 'eventType'> & {
    participantIds: string[];
    seedingScaleName: string;
  }): { error?: ErrorType } | undefined {
  if (!tournamentRecord || seedsCount == null) return undefined;
  // a count that is not a whole number is refused rather than read as no seeds
  if (!Number.isInteger(seedsCount) || seedsCount < 0) return { error: INVALID_VALUES };
  // more seeds than the draw has participants seeds every participant, as the draw caps its seed limit at its entries
  const seededCount = Math.min(seedsCount, participantIds.length);

  for (const [index, scaleValue] of generateRange(1, seededCount + 1).entries()) {
    const scaleItem = {
      scaleName: seedingScaleName,
      scaleDate: startDate,
      scaleType: SEEDING,
      scaleValue,
      // the profile's eventType, as the scale item takes it
      eventType: eventType as EventTypeUnion | undefined,
    };
    const participantId = participantIds[index];
    const result = setParticipantScaleItemRecorded({ tournamentRecord, participantId, scaleItem });
    if (result.error) return { error: result.error };
  }
  return undefined;
}

function generateAndAttachDraw({
  deferredOutcomes,
  matchUpStatusProfile,
  completeAllMatchUps,
  randomWinningSide,
  tournamentRecord,
  drawProfileCopy,
  seedingScaleName,
  drawExtensions,
  iterativeAdHoc,
  completionGoal,
  matchUpFormat,
  drawProfile,
  drawType,
  category,
  generate,
  drawName,
  isMock,
  random,
  eventId,
  publish,
  event,
  qualifyingPositions,
  stage,
}: MockCompletionOptions &
  Pick<GenerateEventWithDrawArgs, 'deferredOutcomes' | 'tournamentRecord' | 'random' | 'isMock'> &
  Pick<
    MockDrawProfile,
    'drawExtensions' | 'completionGoal' | 'drawName' | 'publish' | 'qualifyingPositions' | 'stage' | 'category'
  > & {
    drawType: NonNullable<MockDrawProfile['drawType']>;
    drawProfileCopy: MockDrawProfile;
    drawProfile: MockDrawProfile;
    seedingScaleName: string;
    iterativeAdHoc: boolean;
    matchUpFormat: string;
    generate: boolean;
    eventId: string;
    event: Event;
  }): ResultType & { drawDefinition?: DrawDefinition; drawId?: string } {
  // the iterative AD_HOC path runs unless `automated` is false, so round 1 is paired the same way the later rounds
  // are: generateDrawDefinition pairs an AD_HOC round only when `automated` is set
  const drawProfileForGeneration = iterativeAdHoc
    ? { ...makeDeepCopy(drawProfile, false, true), roundsCount: 1, automated: drawProfile.automated ?? true }
    : makeDeepCopy(drawProfile, false, true);

  // `seedingScaleName` is not a declared argument, but is read by the structure seeding the params are passed through
  // to; `eventId` is passed as it always was
  const drawArgs: GenerateDrawDefinitionArgs & { seedingScaleName: string; eventId: string } = {
    ...drawProfileArgs(drawProfileForGeneration),
    // declared required, but a standalone generateEventWithDraw generates its draw without a record
    tournamentRecord: tournamentRecord as Tournament,
    seedingScaleName,
    matchUpFormat,
    eventId,
    isMock,
    random,
    event,
  };
  const result = generateDrawDefinition(drawArgs);

  if (result.error) return result;
  if (!result.drawDefinition) return { error: DRAW_DEFINITION_NOT_FOUND };

  let { drawDefinition } = result;
  const drawId = drawDefinition.drawId;

  if (Array.isArray(drawExtensions)) {
    drawExtensions
      .filter((extension: Extension) => isValidExtension({ extension }))
      .forEach((extension: Extension) => addExtension({ element: drawDefinition, extension }));
  }

  if (generate) {
    // announced as a client's addDrawDefinition is, once the event is on the record; off the record nothing is
    const onRecord = !!tournamentRecord?.events?.includes(event);
    addDrawDefinitionRecorded({ drawDefinition, event, tournamentRecord, suppressNotifications: !onRecord });
    // the event stores a copy of the draw it is given: generation goes on with the stored draw
    drawDefinition = event.drawDefinitions?.find((draw) => draw.drawId === drawId) ?? drawDefinition;

    const manual = drawProfile.automated === false;
    // a tournament auto-scheduled after generation has its draws' results applied once it is scheduled, as a real
    // tournament is played: the schedulers never place a completed matchUp. An iterative AD_HOC draw
    // generates its rounds from results, and a draw not added to the event is never scheduled: both complete now
    const defer = deferredOutcomes && !iterativeAdHoc && drawProfile?.addEvent !== false;
    if (isMock && !manual && defer) {
      const { drawId: deferredDrawId } = drawDefinition;
      deferredOutcomes.push(() => {
        const found = findEvent({ tournamentRecord, drawId: deferredDrawId });
        if (!found.event || !found.drawDefinition) return undefined;
        return processOutcomes({
          drawDefinition: found.drawDefinition,
          event: found.event,
          matchUpStatusProfile,
          completeAllMatchUps,
          randomWinningSide,
          tournamentRecord,
          completionGoal,
          matchUpFormat,
          drawProfile,
          drawType,
          random,
        });
      });
    } else if (isMock && !manual) {
      const outcomesResult = processOutcomes({
        matchUpStatusProfile,
        completeAllMatchUps,
        randomWinningSide,
        tournamentRecord,
        drawDefinition,
        completionGoal,
        matchUpFormat,
        drawProfile,
        drawType,
        random,
        event,
      });
      if (outcomesResult?.error) return outcomesResult;

      if (iterativeAdHoc && outcomesResult.goComplete) {
        const adHocResult = processIterativeAdHoc({
          goComplete: outcomesResult.goComplete,
          tournamentRecord,
          drawDefinition,
          drawProfileCopy,
          drawProfile,
          category,
          isMock,
          event,
        });
        if (adHocResult?.error) return adHocResult;
      }
    }

    // off the record there is nothing to publish to
    if (publish && tournamentRecord) {
      publishEventRecorded({ tournamentRecord, event });
    }
  } else {
    const flightResult = addFlightRecorded({
      drawEntries: drawDefinition.entries,
      drawName: drawName || drawType,
      qualifyingPositions,
      force: true, // a mock event's draws may share participants
      drawId,
      event,
      stage,
    });
    if (flightResult.error) return flightResult;
  }

  return { drawDefinition, drawId };
}

/** Typed as succeeding, like `generateTournamentRecord`: a refusal still returns `{ error }` at runtime. */
export type GenerateEventWithDrawResult = ResultType & {
  targetParticipants: Participant[];
  drawDefinition?: DrawDefinition;
  uniqueParticipantIds: string[];
  eventId: string;
  drawId?: string;
  event: Event;
};

export type GenerateEventWithDrawArgs = MockCompletionOptions & {
  drawProfile: MockDrawProfile;
  participantsProfile?: MockParticipantsProfile;
  ratingsParameters?: Record<string, unknown>;
  /** participants already placed by earlier profiles of the same call */
  allUniqueParticipantIds?: string[];
  useExistingParticipants?: boolean;
  hydrateCollections?: boolean;
  autoEntryPositions?: boolean;
  tournamentRecord?: Tournament;
  /** add the event to `tournamentRecord`, which it then requires */
  addToRecord?: boolean;
  random?: () => number;
  /** the position of this profile among the call's drawProfiles */
  drawIndex?: number;
  startDate?: string;
  uuids?: string[];
  isMock?: boolean;
  nonRandom?: number;
  setState?: boolean;
  /** generateTournamentRecord's queue of outcomes to apply after scheduling; internal */
  deferredOutcomes?: (() => ResultType | undefined)[];
};

export function generateEventWithDraw(params: GenerateEventWithDrawArgs): GenerateEventWithDrawResult {
  const paramsCheck = checkRequiredParameters(params, [{ drawProfile: true, _ofType: OBJECT }]);
  if (paramsCheck.error) return paramsCheck as GenerateEventWithDrawResult;

  const {
    allUniqueParticipantIds = [],
    useExistingParticipants,
    participantsProfile = {},
    autoEntryPositions,
    hydrateCollections,
    ratingsParameters,
    tournamentRecord,
    isMock = true,
    drawProfile,
    addToRecord,
    startDate,
    drawIndex,
    random,
    uuids,
  } = params;

  // a drawProfile's own completion options take precedence over the top-level ones for that draw
  const { matchUpStatusProfile, completeAllMatchUps, randomWinningSide } = resolveCompletionOptions(
    drawProfile,
    params,
  );

  const drawProfileCopy = makeDeepCopy(drawProfile, false, true);

  // as a client's draw: a profile without a matchUpFormat takes the scoring policy's default, the profile's own policy
  // before the tournament's, and only then the built-in standard
  const profilePolicies = drawProfile.policyDefinitions as PolicyDefinitions | undefined;
  const policyDefaultMatchUpFormat =
    profilePolicies?.[POLICY_TYPE_SCORING]?.defaultMatchUpFormat ??
    getAppliedPolicies({ tournamentRecord }).appliedPolicies?.[POLICY_TYPE_SCORING]?.defaultMatchUpFormat;

  const {
    excessParticipantAlternates = true,
    matchUpFormat = policyDefaultMatchUpFormat ?? FORMAT_STANDARD,
    drawType = SINGLE_ELIMINATION,
    tournamentAlternates = 0,
    alternatesCount = 0,
    qualifyingPositions,
    qualifyingProfiles,
    generate = true,
    eventExtensions,
    drawExtensions,
    completionGoal,
    buildTeams,
    seedsCount,
    timeItems,
    drawName,
    category,
    publish,
    gender,
    stage,
  } = drawProfileCopy;

  const drawSize = drawProfileCopy.drawSize || (drawProfileCopy.ignoreDefaults ? undefined : 32);

  const eventId = drawProfileCopy.eventId || UUID(undefined, random);
  const eventType = drawProfile.eventType || drawProfile.matchUpType || SINGLES;
  // a tieFormat, tieFormatName or tieFormatId on a profile that is not TEAM is refused before anything is generated
  const tieFormatRefusal = nonTeamTieFormatRefusal(drawProfile, eventType);
  if (tieFormatRefusal) return tieFormatRefusal as GenerateEventWithDrawResult;
  // the event's values, each refused as addEvent refuses it
  const { values: eventValues = {}, ...valuesRefusal } = profileEventValues({ eventType, category, gender });
  if (valuesRefusal.error) return valuesRefusal as GenerateEventWithDrawResult;
  const isHybrid = eventType === HYBRID;
  const participantType = eventType === DOUBLES ? PAIR : INDIVIDUAL;

  const resolved = resolveTieFormat({
    drawProfile,
    tournamentRecord,
    eventValues,
    eventId,
    eventType,
    hydrateCollections,
    isMock,
  });
  if (resolved.error) return resolved as GenerateEventWithDrawResult;
  const { tieFormat } = resolved;

  const categoryName = category?.categoryName || category?.ageCategoryCode || category?.ratingType;

  const eventName = drawProfile.eventName || categoryName || `Generated ${eventType}`;
  let targetParticipants = tournamentRecord?.participants ?? [];

  const qualifyingParticipantsCount = calcQualifyingParticipantsCount({ qualifyingProfiles, participantType });

  // positions a qualifiersCount reserves are not filled by direct entries
  const directCapacity = drawSize && drawSize - (drawProfile.qualifiersCount ?? 0);
  const participantsCount =
    (!drawProfile.participantsCount || drawProfile.participantsCount > (directCapacity as number) // a missing capacity compares false
      ? directCapacity
      : drawProfile.participantsCount) || 0;

  const mockEvent = buildMockEvent({
    eventValues,
    eventName,
    tieFormat,
    eventId,
    timeItems,
    drawProfile,
    eventExtensions,
  });

  // in a client's order: the event is added (public addEvent, no bypass) before it has entries or a draw, and
  // everything after is written to the stored event. Without a record to add it to it is built off the record
  const added = addToRecord ? addEventRecorded({ tournamentRecord: tournamentRecord!, event: mockEvent }) : undefined;
  if (added?.error) return added as GenerateEventWithDrawResult;
  const event = added
    ? tournamentRecord!.events!.find((stored: { eventId: string }) => stored.eventId === eventId)
    : mockEvent;
  // the event just added is stored under its eventId
  if (!event) return { error: EVENT_NOT_FOUND } as GenerateEventWithDrawResult;

  const uniqueParticipantIds: string[] = [];
  // `useExistingParticipants` (set by `generateTournamentRecord` when the caller
  // passed pre-built `participants`) suppresses per-draw participant synthesis
  // so the supplied pool is used. Filtering by gender / eventType /
  // participantType still happens downstream via filterConsideredParticipants.
  // `gender: ANY` is "no gender constraint" — see getParticipantsCount.ts.
  // `teamGenders` / `teamNames` are read only by buildTeamParticipants, so a TEAM draw that asks for either builds its
  // own teams: the tournament pool's teams are dealt in order, gender-blind and named `Team N`.
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
  const shapesTeams = eventType === TEAM && Boolean(drawProfile.teamGenders || drawProfile.teamNames?.length);
  const needsUniqueParticipants =
    !useExistingParticipants &&
    (participantsProfile?.participantsCount === 0 ||
      drawProfile.uniqueParticipants ||
      qualifyingParticipantsCount ||
      !tournamentRecord ||
      (gender && gender !== ANY) ||
      category ||
      shapesTeams ||
      isHybrid);

  if (needsUniqueParticipants) {
    const drawParticipantsCount = (participantsCount || 0) + alternatesCount + qualifyingParticipantsCount;

    const genResult = generateEventParticipants({
      qualifyingParticipantsCount,
      participantsProfile,
      drawParticipantsCount,
      ratingsParameters,
      tournamentRecord,
      drawProfileCopy,
      participantType,
      categoryName,
      drawProfile,
      buildTeams,
      eventType,
      drawSize,
      isHybrid,
      drawIndex,
      category,
      gender,
      random,
      uuids,
    });
    if (genResult.error) return genResult as GenerateEventWithDrawResult;

    genResult.uniqueParticipantIds!.forEach((id) => uniqueParticipantIds.push(id));
    targetParticipants = genResult.targetParticipants as Participant[]; // present on success
  }

  const { consideredParticipants, participantIds, isEventParticipantType, isEventGender } =
    filterConsideredParticipants({
      allUniqueParticipantIds,
      targetParticipants,
      participantsCount,
      drawProfile,
      eventType,
      isHybrid,
    });

  const entriesResult = addMockEntries({
    qualifyingParticipantsCount,
    consideredParticipants,
    isEventParticipantType,
    excessParticipantAlternates,
    tournamentAlternates,
    autoEntryPositions,
    qualifyingProfiles,
    participantsCount,
    alternatesCount,
    tournamentRecord,
    participantIds,
    isEventGender,
    drawSize,
    isMock,
    event,
    stage,
  });
  if (entriesResult?.error) return entriesResult as GenerateEventWithDrawResult;

  const seedingScaleName = categoryName || eventName;
  const seedingResult = applySeedingScales({
    tournamentRecord,
    participantIds,
    seedingScaleName,
    seedsCount,
    startDate,
    eventType,
  });
  if (seedingResult?.error) return seedingResult as GenerateEventWithDrawResult;

  const iterativeAdHoc = Boolean(
    isAdHocType(drawType) &&
    completeAllMatchUps &&
    drawProfile.automated !== false &&
    (drawProfileCopy.roundsCount ?? 1) > 1,
  );

  // the draw takes the event's copy of a profile's tieFormat, whose mock collection ids its matchUps then carry
  const drawProfileForDraw = isObject(drawProfile.tieFormat) ? { ...drawProfile, tieFormat } : drawProfile;
  const genResult = generateAndAttachDraw({
    deferredOutcomes: params.deferredOutcomes,
    matchUpStatusProfile,
    completeAllMatchUps,
    randomWinningSide,
    tournamentRecord,
    drawProfileCopy,
    seedingScaleName,
    drawExtensions,
    iterativeAdHoc,
    completionGoal,
    matchUpFormat,
    drawProfile: drawProfileForDraw,
    drawType,
    category,
    generate,
    drawName,
    isMock,
    random,
    eventId,
    publish,
    event,
    qualifyingPositions,
    stage,
  });
  if (genResult.error) return genResult as GenerateEventWithDrawResult;

  return {
    ...SUCCESS,
    event: definedAttributes(event as Event),
    drawDefinition: genResult.drawDefinition,
    uniqueParticipantIds,
    targetParticipants,
    eventId,
    drawId: genResult.drawId,
  };
}

function calcQualifyingParticipantsCount({
  qualifyingProfiles,
  participantType,
}: Pick<MockDrawProfile, 'qualifyingProfiles'> & { participantType: string }) {
  // a structure profile without a drawSize counts its participantsCount, or nothing
  const rawCount =
    qualifyingProfiles
      ?.flatMap((profile: MockQualifyingProfile) => profile.structureProfiles ?? [])
      .reduce((count: number, profile) => {
        const qpc =
          !profile.participantsCount || profile.participantsCount > (profile.drawSize ?? Infinity)
            ? profile.drawSize
            : profile.participantsCount;
        return count + (qpc ?? 0);
      }, 0) || 0;
  return rawCount * (participantType === PAIR ? 2 : 1);
}

function buildMockEvent({
  eventValues,
  eventName,
  tieFormat,
  eventId,
  timeItems,
  drawProfile,
  eventExtensions,
}: Pick<MockDrawProfile, 'eventExtensions' | 'timeItems'> & {
  eventValues: EventValues;
  tieFormat?: TieFormat;
  drawProfile: MockDrawProfile;
  eventName: string;
  eventId: string;
}) {
  // the event's own category, named as the profile's will be once its participants are generated: the event is
  // added before that, and a client names the category it adds
  const { category, eventType, gender } = eventValues;
  const categoryName = category?.categoryName || category?.ageCategoryCode || category?.ratingType;
  const eventCategory = category && { ...category, categoryName };
  // a key with no value is left out, not held as undefined
  const event: Event = {
    eventName,
    eventType,
    ...(tieFormat !== undefined && { tieFormat }),
    ...(eventCategory !== undefined && { category: eventCategory }),
    eventId,
    ...(gender !== undefined && { gender }),
  };

  if (Array.isArray(timeItems)) {
    timeItems.forEach((timeItem) => addEventTimeItem({ event, timeItem }));
  }

  let { eventAttributes } = drawProfile;
  if (typeof eventAttributes !== 'object') eventAttributes = {};
  Object.assign(event, eventAttributes);

  if (eventExtensions?.length && Array.isArray(eventExtensions)) {
    const extensions = eventExtensions.filter((extension: Extension) => isValidExtension({ extension }));
    if (extensions?.length) Object.assign(event, { extensions });
  }

  return event;
}

function resolveTieFormat({
  drawProfile,
  tournamentRecord,
  eventValues,
  eventId,
  eventType,
  hydrateCollections,
  isMock,
}: Pick<GenerateEventWithDrawArgs, 'tournamentRecord' | 'hydrateCollections' | 'isMock'> & {
  eventType: NonNullable<MockDrawProfile['eventType']>;
  drawProfile: MockDrawProfile;
  eventValues: EventValues;
  eventId: string;
}): ReturnType<typeof profileTieFormat> {
  // a profile's own tieFormat is validated as addEvent validates it
  if (isObject(drawProfile.tieFormat))
    return profileTieFormat(withMockCollectionIds(drawProfile.tieFormat, { eventId, isMock }));

  if (drawProfile.tieFormatId) {
    const found = tournamentRecord?.events
      ?.find((e: Event) => e.eventId === eventId)
      ?.tieFormats?.find((tf: TieFormat) => tf.tieFormatId === drawProfile.tieFormatId);
    if (found) return { tieFormat: found };
  }

  if (eventType === TEAM) {
    const { category, gender } = eventValues;
    return { tieFormat: tieFormatDefaults({ event: { eventId, category, gender }, hydrateCollections, isMock }) };
  }

  return {};
}

function filterConsideredParticipants({
  allUniqueParticipantIds,
  targetParticipants,
  participantsCount,
  drawProfile,
  eventType,
  isHybrid,
}: {
  allUniqueParticipantIds: string[];
  targetParticipants: Participant[];
  participantsCount: number;
  drawProfile: MockDrawProfile;
  eventType: NonNullable<MockDrawProfile['eventType']>;
  isHybrid: boolean;
}) {
  const isEventParticipantType = (participant: Participant) => {
    const { participantType } = participant;
    if (isHybrid && (participantType === INDIVIDUAL || participantType === PAIR)) return true;
    if (isMatchUpEventType(SINGLES)(eventType) && participantType === INDIVIDUAL) return true;
    if (isMatchUpEventType(DOUBLES)(eventType) && participantType === PAIR) return true;
    return eventType === TEAM && participantType === TEAM;
  };

  const isEventGender = (participant: Participant): boolean | undefined => {
    if (!drawProfile.gender) return true;
    // `gender: ANY` is a no-op gender constraint — every participant qualifies.
    // Without this, the literal-equality check below filters everyone out
    // (no participant has person.sex === 'ANY'), leaving the draw empty.
    if (coercedGender(drawProfile.gender) === ANY) return true;
    // `gender: MIXED` on an INDIVIDUAL is meaningless — an individual can't
    // be mixed-sex. Treat as no constraint at the individual level. (For
    // PAIR/TEAM events MIXED is the "mixed-sex pair/team" constraint and
    // remains enforced by member-composition checks elsewhere — at the
    // generator level, not in this filter.)
    if (coercedGender(drawProfile.gender) === MIXED && participant.participantType === INDIVIDUAL) return true;
    if (coercedGender(participant.person?.sex) === coercedGender(drawProfile.gender)) return true;
    return participant.individualParticipantIds?.some((participantId) => {
      const individualParticipant = targetParticipants.find((p) => p.participantId === participantId);
      return individualParticipant && isEventGender(individualParticipant);
    });
  };

  const allUniqueSet = new Set(allUniqueParticipantIds);
  const consideredParticipants = targetParticipants
    .filter(isEventParticipantType)
    .filter(isEventGender)
    .filter(({ participantId }) => !allUniqueSet.has(participantId));

  const participantIds = consideredParticipants.slice(0, participantsCount).map((p) => p.participantId);

  return { consideredParticipants, participantIds, isEventParticipantType, isEventGender };
}
