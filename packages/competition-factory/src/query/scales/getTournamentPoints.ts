import { getPolicyDefinitions } from '@Query/extensions/getAppliedPolicies';
import { getQualityWinPoints } from '@Query/scales/getQualityWinPoints';
import { getParticipants } from '@Query/participants/getParticipants';
import { getTargetElement } from '@Query/scales/getTargetElement';
import { readRankingPolicyNumbers } from '@Query/scales/awardValue';
import { getAwardProfile } from '@Query/scales/getAwardProfile';
import { getAwardPoints } from '@Query/scales/getAwardPoints';
import { getDevContext } from '@Global/state/globalState';
import { policyRegistry } from '@Global/policyRegistry';
import { unique } from '@Tools/arrays';

// constants and types
import type { AwardProfile, LineValues, PointAward, RankingPolicy, TieWinPoints } from '@Types/rankingTypes';
import type { DerivedDrawInfo, DerivedEventInfo } from '@Query/participants/getParticipantEntries';
import type { ParticipantFilters, PolicyDefinitions } from '@Types/factoryTypes';
import type { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import { SPLIT_EVEN, TEAM_ONLY } from '@Constants/rankingConstants';
import type { Category, Tournament } from '@Types/tournamentTypes';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { DOUBLES, TEAM_EVENT } from '@Constants/eventConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_TOURNAMENT_RECORD,
  MISSING_POLICY_DEFINITION,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';

type AwardDates = Pick<Tournament, 'startDate' | 'endDate'>;
type ParticipantDraw = NonNullable<HydratedParticipant['draws']>[number];
type Participation = NonNullable<ParticipantDraw['structureParticipation']>[number] & {
  participantGroupOrder?: number;
};
type RawAward = Partial<PointAward> & Pick<PointAward, 'drawId'>;
type DrawAward = RawAward &
  Pick<PointAward, 'points' | 'positionPoints' | 'perWinPoints' | 'bonusPoints'> & {
    qualityWins?: ReturnType<typeof getQualityWinPoints>['qualityWins'];
  };
type AwardMaps = {
  participantIndividualIdsMap: Record<string, string[]>;
  participantPersonMap: Record<string, string>;
  personPoints: Record<string, RawAward[]>;
  pairPoints: Record<string, DrawAward[]>;
  teamPoints: Record<string, DrawAward[]>;
};
type ParticipantIdentity = Pick<HydratedParticipant, 'person' | 'participantId' | 'participantType'>;
type AwardContext = Pick<DerivedEventInfo[string], 'eventType' | 'gender' | 'category' | 'wheelchairClass'> &
  Pick<RankingPolicy, 'pointsAuthority'> &
  Pick<PointAward, 'drawId' | 'drawType' | 'startDate' | 'endDate' | 'level'>;
type ParticipationContext = Omit<AwardContext, 'drawId' | 'pointsAuthority'> &
  Pick<RankingPolicy, 'awardProfiles'> & {
    drawInfo?: DerivedDrawInfo[string];
    accum: ReturnType<typeof buildAccumulator>;
  };
type TeamAwardContext = Pick<AwardMaps, 'participantPersonMap' | 'participantIndividualIdsMap' | 'personPoints'> &
  Pick<AwardContext, 'pointsAuthority' | 'eventType' | 'category' | 'gender' | 'drawId'>;
type Distribution = AwardMaps & ParticipantIdentity & Pick<RankingPolicy, 'doublesAttribution'>;

function calculateBonusPoints(
  primaryAwardProfile: AwardProfile | undefined,
  bestFinishingPosition: number | undefined,
  level: number | undefined,
) {
  let bonusPoints = 0;
  if (primaryAwardProfile?.bonusPoints && bestFinishingPosition !== undefined) {
    for (const bp of primaryAwardProfile.bonusPoints) {
      if (bp.finishingPositions?.includes(bestFinishingPosition)) {
        const bonusValue = bp.value;
        if (typeof bonusValue === 'number') {
          bonusPoints = bonusValue;
        } else if (typeof bonusValue === 'object') {
          const resolved = getTargetElement(level, bonusValue.level ?? bonusValue);
          if (typeof resolved === 'number') bonusPoints = resolved;
        }
        break;
      }
    }
  }
  return bonusPoints;
}

/**
 * The category snapshot an award carries — what the event WAS when the points
 * were earned.
 *
 * `gender` is part of that snapshot and lives on the EVENT, not inside
 * `event.category`. Assigning `event.category` verbatim therefore dropped it:
 * `PointAward.category.gender` was declared in `rankingTypes.ts` and never
 * populated by anything, so a consumer reading the documented field correctly
 * got `undefined`. Measured downstream on 2026-09-06 —
 * `courthive-rankings.point_awards.gender` was NULL on all 3,552 production
 * rows, and every gendered ranking list it generated came out empty because
 * `WHERE gender = 'MALE'` never matches a NULL.
 *
 * Most events have no `category` object at all (123 of 129 in that corpus), so
 * the snapshot has to be CREATED when gender is the only thing known about the
 * category, not merged into an object that is assumed to exist.
 *
 * An explicit `category.gender` wins over the event's own: it is the more
 * specific statement, and an event that says both should be taken at its
 * narrower word.
 *
 * The value is recorded as the event declares it, including `ANY`. Whether an
 * `ANY` event counts toward a gendered ranking list is an aggregation policy
 * question and is deliberately NOT decided here — the engine's job is to record
 * what the event was. Recording it faithfully is what makes the choice
 * expressible downstream without re-deriving every award.
 */
function resolveAwardCategory(
  category: (Category & Pick<NonNullable<PointAward['category']>, 'gender'>) | undefined,
  gender: AwardContext['gender'],
) {
  if (!gender) return category;
  if (category?.gender) return category;
  return { ...category, gender };
}

function resolveLineValue(levelValue: number | LineValues, collectionPosition: number | undefined) {
  if (typeof levelValue === 'object' && levelValue.line) {
    // a line value is read by collection position: without one there is none
    if (collectionPosition === undefined) return undefined;
    if (levelValue.limit && collectionPosition > levelValue.limit) return undefined;
    return levelValue.line[collectionPosition - 1];
  }
  if (typeof levelValue === 'number') return levelValue;
  return undefined;
}

function awardLinePointsToWinningSide({
  tieMatchUp,
  lineValue,
  participantIndividualIdsMap,
  participantPersonMap,
  personPoints,
  pointsAuthority,
  eventType,
  category,
  gender,
  drawId,
}: TeamAwardContext & { tieMatchUp: TieMatchUp; lineValue: number }) {
  const { collectionPosition } = tieMatchUp;
  for (const side of tieMatchUp.sides ?? []) {
    if (side.sideNumber !== tieMatchUp.winningSide) continue;

    const sideParticipantId = side.participantId;
    if (!sideParticipantId) continue;

    const individualIds = participantIndividualIdsMap[sideParticipantId];
    const targetIds = individualIds || [sideParticipantId];

    for (const targetId of targetIds) {
      const personId = participantPersonMap[targetId];
      if (!personId) continue;

      if (!personPoints[personId]) personPoints[personId] = [];
      // Carries the same category snapshot as every other award. A team line
      // award that omitted it would reach a gendered ranking list with a NULL
      // gender and be filtered out of it — the identical defect, just confined
      // to team events.
      personPoints[personId].push({
        linePoints: lineValue,
        collectionPosition,
        pointsAuthority,
        eventType,
        category: resolveAwardCategory(category, gender),
        drawId,
      });
    }
  }
}

type TieSide = { sideNumber?: number; participantId?: string };
type TieMatchUp = { winningSide?: number; matchUpType?: string; collectionPosition?: number; sides?: TieSide[] };
type TeamMatchUp = {
  winningSide?: number;
  finishingPositionRange?: { loser?: number[] };
  sides?: TieSide[];
  tieMatchUps?: TieMatchUp[];
};
type TieWin = { personId: string; value: number; round: string; collectionPosition?: number };

/**
 * The tie wins a team's players earned in one structure, valued by AwardProfile.tieWinPoints: the tie's round (the
 * team draw positions its loser takes, '2' final, '3-4' semifinal, '5-8' quarterfinal) and the line (singles or
 * doubles, by collectionPosition). A player's own win counts whether or not the team won the tie.
 */
function collectTieWins({
  participantIndividualIdsMap,
  participantPersonMap,
  structureMatchUpIds,
  mappedMatchUps,
  participantId,
  tieWinPoints,
}: {
  participantIndividualIdsMap: Record<string, string[]>;
  participantPersonMap: Record<string, string>;
  mappedMatchUps: Record<string, TeamMatchUp>;
  structureMatchUpIds: string[];
  tieWinPoints: TieWinPoints;
  participantId: string;
}): TieWin[] {
  const wins: TieWin[] = [];
  for (const matchUpId of structureMatchUpIds) {
    const teamMatchUp = mappedMatchUps[matchUpId];
    const sideNumber = teamMatchUp?.sides?.find((side) => side.participantId === participantId)?.sideNumber;
    const loserRange = teamMatchUp?.finishingPositionRange?.loser;
    if (!sideNumber || !loserRange?.length) continue;

    const round = unique(loserRange).join('-');
    const roundValues = tieWinPoints.rounds[round];
    if (!roundValues) continue;

    for (const tieMatchUp of teamMatchUp.tieMatchUps ?? []) {
      if (tieMatchUp.winningSide !== sideNumber || !tieMatchUp.collectionPosition) continue;
      const lineValues = tieMatchUp.matchUpType === DOUBLES ? roundValues.doubles : roundValues.singles;
      const value = lineValues?.[tieMatchUp.collectionPosition - 1];
      if (!value) continue;

      const winnerId = tieMatchUp.sides?.find((side) => side.sideNumber === sideNumber)?.participantId;
      if (!winnerId) continue;
      for (const individualId of participantIndividualIdsMap[winnerId] ?? [winnerId]) {
        const personId = participantPersonMap[individualId];
        if (personId) wins.push({ personId, value, round, collectionPosition: tieMatchUp.collectionPosition });
      }
    }
  }
  return wins;
}

function calculateTeamLinePoints({
  participantType,
  participantId,
  awardProfile,
  participant,
  participation,
  mappedMatchUps,
  levelValue,
  participantIndividualIdsMap,
  participantPersonMap,
  personPoints,
  pointsAuthority,
  eventType,
  category,
  gender,
  drawId,
}: TeamAwardContext &
  Pick<ParticipantIdentity, 'participantType' | 'participantId'> & {
    participant: HydratedParticipant;
    participation: Participation;
    mappedMatchUps: Record<string, HydratedMatchUp>;
    awardProfile: AwardProfile;
    levelValue?: LineValues | number;
  }) {
  if (participantType !== TEAM_PARTICIPANT || !awardProfile || !levelValue) return;

  const teamStructureMatchUps = (participant.matchUps ?? []).filter(
    ({ structureId }) => structureId === participation.structureId,
  );
  for (const { matchUpId } of teamStructureMatchUps) {
    const matchUp = mappedMatchUps[matchUpId];
    const sideNumber = matchUp?.sides?.find((side) => side.participantId === participantId)?.sideNumber;

    if (!sideNumber || matchUp.winningSide !== sideNumber) continue;

    for (const tieMatchUp of matchUp.tieMatchUps ?? []) {
      if (!tieMatchUp.winningSide) continue;

      const lineValue = resolveLineValue(levelValue, tieMatchUp.collectionPosition);
      if (!lineValue) continue;

      awardLinePointsToWinningSide({
        tieMatchUp,
        lineValue,
        participantIndividualIdsMap,
        participantPersonMap,
        personPoints,
        pointsAuthority,
        eventType,
        category,
        gender,
        drawId,
      });
    }
  }
}

/**
 * The quality-win bonus a person earned in one draw, or undefined when there
 * is none. Singles only: a doubles draw is processed through the PAIR
 * participant, which has no person to rank against.
 *
 * The caller attaches the result to the award it builds for the same draw
 * rather than emitting a separate award. A separate award used to carry only
 * `{ qualityWinPoints, qualityWins, pointsAuthority, eventType, drawId }` — no
 * category, gender or dates — so `generateRankingList`'s category filter
 * dropped it from every age-category list, and a consumer storing awards
 * (courthive-rankings: `points`, `end_date` NOT NULL) could not persist it.
 */
function calculateQualityWinPoints({
  qualityWinProfiles,
  participant,
  drawId,
  mappedMatchUps,
  participantId,
  person,
  tournamentRecord,
  level,
}: Pick<RankingPolicy, 'qualityWinProfiles'> &
  Pick<ParticipantIdentity, 'person' | 'participantId'> & {
    participant: HydratedParticipant;
    drawId: string;
    mappedMatchUps: Record<string, HydratedMatchUp>;
    tournamentRecord: Tournament;
    level?: number;
  }): ReturnType<typeof getQualityWinPoints> | undefined {
  if (!qualityWinProfiles?.length || !participant.matchUps || !person?.personId) return undefined;

  const drawMatchUps = Object.values(participant.matchUps as Record<string, any>).filter(
    (m: any) => m.drawId === drawId && m.participantWon,
  );

  if (!drawMatchUps.length) return undefined;

  const wonMatchUpIds = drawMatchUps.map((m: any) => m.matchUpId);
  const participantSideMap: Record<string, number> = {};
  for (const m of drawMatchUps) {
    participantSideMap[m.matchUpId] = m.sideNumber;
  }

  const { qualityWinPoints, qualityWins } = getQualityWinPoints({
    qualityWinProfiles,
    wonMatchUpIds,
    mappedMatchUps,
    participantId,
    participantSideMap,
    tournamentParticipants: tournamentRecord.participants ?? [],
    tournamentStartDate: tournamentRecord.startDate,
    level,
  });

  return qualityWinPoints > 0 ? { qualityWinPoints, qualityWins } : undefined;
}

function resolveMaxCountable(awardProfile: AwardProfile, level: number | undefined, currentMax: number | undefined) {
  if (currentMax !== undefined || awardProfile.maxCountableMatches === undefined) return currentMax;
  const mcm = awardProfile.maxCountableMatches;
  if (typeof mcm === 'number') return mcm;
  if (typeof mcm === 'object') {
    const resolved = getTargetElement(level, mcm.level ?? mcm);
    if (typeof resolved === 'number') return resolved;
  }
  return currentMax;
}

function resolvePositionPoints({
  awardProfile,
  participation,
  level,
  drawSize,
}: {
  awardProfile: AwardProfile;
  participation: Participation;
  level: number | undefined;
  drawSize: number | undefined;
}) {
  const { finishingPositionRange, participationOrder, participantWon, flightNumber, rankingStage } = participation;

  let accessor = Array.isArray(finishingPositionRange) && Math.max(...finishingPositionRange);

  if (rankingStage === QUALIFYING && accessor && participation.finishingRound) {
    accessor = participantWon ? 1 : Math.pow(2, participation.finishingRound);
  }

  const { finishingPositionPoints, finishingPositionRanges, groupOrderPoints, finishingRound, flights } = awardProfile;

  const participationOrders = finishingPositionPoints?.participationOrders;
  const isValidOrder =
    !participationOrders || (participationOrder !== undefined && participationOrders.includes(participationOrder));

  let awardPoints = 0;
  let awardDefined = false;
  let winRequired;

  // a definition is looked up only when the key names one; a 0 it names is an award of no points
  const isNamed = (valueObj: unknown) => valueObj !== undefined && valueObj !== null;

  if (isValidOrder && finishingPositionRanges && accessor) {
    const valueObj = finishingPositionRanges[accessor];
    if (isNamed(valueObj)) {
      ({
        awardPoints,
        awardDefined,
        requireWin: winRequired,
      } = getAwardPoints({
        flightNumber,
        valueObj,
        drawSize,
        flights,
        level,
      }));
    }
  }

  // A Lucky Loser Round Robin: placed into the playoff without winning their group, they earn playoff points only by
  // winning a playoff match. Otherwise their group place scores (groupOrderPoints, read from the group participation).
  const { participantGroupOrder, winCount } = participation;
  const beyondFirst = (order: number | undefined) => order !== undefined && order > 1;
  if (
    awardProfile.luckyLoserRoundRobin &&
    beyondFirst(participantGroupOrder) &&
    beyondFirst(participationOrder) &&
    !winCount
  ) {
    awardPoints = 0;
    awardDefined = false;
  }

  if (!awardPoints && finishingRound && participationOrder === 1 && accessor) {
    const valueObj = finishingRound[accessor];
    if (isNamed(valueObj)) {
      const award = getAwardPoints({
        participantWon,
        flightNumber,
        valueObj,
        drawSize,
        flights,
        level,
      });
      ({ awardPoints, requireWin: winRequired } = award);
      awardDefined = awardDefined || award.awardDefined;
    }
  }

  // A round robin group place earns points of its own, independent of finishingPositionPoints.participationOrders:
  // only the group stage's participation carries a groupOrder.
  const { groupOrder } = participation;
  if (!awardPoints && groupOrderPoints && groupOrder) {
    const valueObj = groupOrderPoints[groupOrder];
    if (isNamed(valueObj)) {
      const award = getAwardPoints({
        flightNumber,
        valueObj,
        drawSize,
        flights,
        level,
      });
      ({ awardPoints, requireWin: winRequired } = award);
      awardDefined = awardDefined || award.awardDefined;
    }
  }

  return { awardPoints, awardDefined, winRequired, accessor };
}

/** `pointsPerWin` is a flat number or level-keyed, like `maxCountableMatches`; a level it does not name earns nothing */
function resolvePointsPerWin(pointsPerWin: AwardProfile['pointsPerWin'], level: number | undefined): number {
  if (typeof pointsPerWin === 'number') return pointsPerWin;
  if (pointsPerWin && typeof pointsPerWin === 'object') {
    const resolved = getTargetElement(level, pointsPerWin.level ?? pointsPerWin);
    if (typeof resolved === 'number') return resolved;
  }
  return 0;
}

function accumulatePerWinPoints({
  awardProfile,
  participation,
  level,
  maxCountable,
  countedWins,
}: {
  awardProfile: AwardProfile;
  participation: Participation;
  level: number | undefined;
  maxCountable: number | undefined;
  countedWins: number;
}) {
  const { participationOrder, winCount } = participation;
  const { pointsPerWin } = awardProfile;

  const effectiveWinCount =
    maxCountable !== undefined && maxCountable > 0
      ? Math.min(winCount || 0, Math.max(0, maxCountable - countedWins))
      : winCount;

  const dashRange = unique(participation.finishingPositionRange ?? []).join('-');

  let perWin = 0;
  let counted = 0;
  let rangeAccessor;

  const flatPerWin = resolvePointsPerWin(pointsPerWin, level);
  if (flatPerWin && effectiveWinCount) {
    perWin += effectiveWinCount * flatPerWin;
    counted += effectiveWinCount;
    rangeAccessor = dashRange;
  }

  const ppwProfile = Array.isArray(awardProfile.perWinPoints)
    ? awardProfile.perWinPoints?.find(
        (pwp) => participationOrder !== undefined && pwp.participationOrders?.includes(participationOrder),
      )
    : awardProfile.perWinPoints;

  if (winCount && ppwProfile) {
    const levelValue = getTargetElement(level, ppwProfile?.level);
    if (typeof levelValue === 'number') {
      perWin += (effectiveWinCount || 0) * levelValue;
      counted += effectiveWinCount || 0;
    } else if (!levelValue && ppwProfile.value) {
      perWin += (effectiveWinCount || 0) * ppwProfile.value;
      counted += effectiveWinCount || 0;
    }
  }

  return { perWin, counted, rangeAccessor };
}

function distributeAward({
  award,
  participantType,
  participantId,
  person,
  personPoints,
  pairPoints,
  teamPoints,
  doublesAttribution,
  participantIndividualIdsMap,
  participantPersonMap,
}: Distribution & { award: DrawAward }) {
  const personId = person?.personId;
  if (personId) {
    if (!personPoints[personId]) personPoints[personId] = [];
    personPoints[personId].push(award);
    return;
  }

  if (participantType === PAIR) {
    // The pair "owns" the award only when the policy treats the pair as
    // the ranking entity — either `teamOnly` (explicit pair ranking) or
    // no doublesAttribution declared at all (legacy default). Under
    // `fullToEach` and `splitEven` the per-individual rankings are the
    // target; the pair is bookkeeping for who played together and gets
    // nothing of its own.
    if (!doublesAttribution || doublesAttribution === TEAM_ONLY) {
      if (!pairPoints[participantId]) pairPoints[participantId] = [];
      pairPoints[participantId].push(award);
      return;
    }

    const multiplier = doublesAttribution === SPLIT_EVEN ? 0.5 : 1;
    const individualIds = participantIndividualIdsMap[participantId] ?? [];
    for (const indId of individualIds) {
      const indPersonId = participantPersonMap[indId];
      if (!indPersonId) continue;
      const individualAward = {
        ...award,
        points: Math.round(award.points * multiplier),
        positionPoints: Math.round(award.positionPoints * multiplier),
        perWinPoints: Math.round(award.perWinPoints * multiplier),
        bonusPoints: Math.round(award.bonusPoints * multiplier),
      };
      if (!personPoints[indPersonId]) personPoints[indPersonId] = [];
      personPoints[indPersonId].push(individualAward);
    }
    return;
  }

  if (participantType === TEAM_PARTICIPANT) {
    if (!teamPoints[participantId]) teamPoints[participantId] = [];
    teamPoints[participantId].push(award);
  }
}

function processParticipation({
  participation,
  awardProfiles,
  wheelchairClass,
  eventType,
  startDate,
  category,
  drawInfo,
  drawType,
  endDate,
  gender,
  level,
  accum,
}: ParticipationContext & { participation: Participation }) {
  const { finishingPositionRange, rankingStage, winCount } = participation;

  accum.totalWinsCount += winCount || 0;

  if (Array.isArray(finishingPositionRange) && finishingPositionRange.length) {
    const bestInParticipation = Math.min(...finishingPositionRange);
    if (accum.bestFinishingPosition === undefined || bestInParticipation < accum.bestFinishingPosition) {
      accum.bestFinishingPosition = bestInParticipation;
    }
  }

  const drawSize = drawInfo?.drawSize;

  const { awardProfile } = getAwardProfile({
    wheelchairClass,
    awardProfiles,
    participation,
    eventType,
    startDate,
    category,
    drawSize,
    drawType,
    endDate,
    gender,
    level,
  });

  if (awardProfile) {
    if (!drawSize) return { awardProfile, skip: true };

    if (awardProfile.profileName) accum.profileName = awardProfile.profileName;
    if (accum.primaryAwardProfile === undefined) {
      accum.primaryAwardProfile = awardProfile;
      accum.rankingStage = rankingStage;
    }

    accum.maxCountable = resolveMaxCountable(awardProfile, level, accum.maxCountable);

    const { awardPoints, awardDefined, winRequired, accessor } = resolvePositionPoints({
      awardProfile,
      participation,
      drawSize,
      level,
    });

    const firstRound = accessor && rankingStage !== QUALIFYING && finishingPositionRange?.includes(drawSize);

    if (awardProfile.requireWinForPoints !== undefined) accum.requireWin = awardProfile.requireWinForPoints;
    if (awardProfile.requireWinFirstRound !== undefined) accum.requireWinFirstRound = awardProfile.requireWinFirstRound;

    if (firstRound && accum.requireWinFirstRound !== undefined) {
      accum.requireWin = accum.requireWinFirstRound;
    }
    if (winRequired !== undefined) accum.requireWin = winRequired;

    if (awardPoints > accum.positionPoints && (!accum.requireWin || winCount)) {
      accum.positionPoints = awardPoints;
      // group-order points can be earned without a finishing range, and then there is no range to record
      accum.rangeAccessor = accessor || undefined;
      accum.primaryAwardProfile = awardProfile;
      accum.rankingStage = rankingStage;
    }

    // only a participation no position award names earns per-win points: an explicit 0 award is no points at all
    if (!awardDefined) {
      const pwResult = accumulatePerWinPoints({
        awardProfile,
        participation,
        maxCountable: accum.maxCountable,
        countedWins: accum.countedWins,
        level,
      });
      accum.perWinPoints += pwResult.perWin;
      accum.countedWins += pwResult.counted;
      if (pwResult.rangeAccessor) accum.rangeAccessor = pwResult.rangeAccessor;
    }
  }

  return { awardProfile, skip: false };
}

function calculateDrawPoints({
  participant,
  draw,
  eventInfo,
  drawInfo,
  mappedMatchUps,
  awardProfiles,
  requireWinForPoints,
  requireWinFirstRound: initialRequireWinFirstRound,
  doublesAttribution,
  qualityWinProfiles,
  personPoints,
  pairPoints,
  teamPoints,
  participantPersonMap,
  participantIndividualIdsMap,
  pointsAuthority,
  level,
  devContext,
  tournamentRecord,
}: AwardMaps &
  Partial<RankingPolicy> & {
    participant: HydratedParticipant;
    draw: ParticipantDraw & AwardDates;
    eventInfo: DerivedEventInfo[string] & AwardDates;
    drawInfo?: DerivedDrawInfo[string];
    mappedMatchUps: Record<string, HydratedMatchUp>;
    level?: number;
    tournamentRecord: Tournament;
    devContext: ReturnType<typeof getDevContext>;
  }) {
  const { participantType, participantId, person } = participant;
  const { drawId, structureParticipation } = draw;
  const drawType = drawInfo?.drawType;

  const { category, eventType, gender, wheelchairClass } = eventInfo ?? {};
  // an award is dated by its draw, then its event, then the tournament
  const startDate = draw.startDate || drawInfo?.startDate || eventInfo.startDate || tournamentRecord.startDate;
  const endDate = draw.endDate || drawInfo?.endDate || eventInfo.endDate || tournamentRecord.endDate;

  if (eventType === TEAM_EVENT && participantType !== TEAM_PARTICIPANT) {
    return;
  }

  // Mirror of the TEAM_EVENT guard above for DOUBLES: the PAIR
  // participant is the canonical processing path for every doubles
  // event regardless of policy mode. distributeAward's PAIR branch
  // routes the resulting award to either personPoints (fullToEach,
  // splitEven) or pairPoints (teamOnly, no attribution declared)
  // based on policy. The individual's own draw participation would
  // otherwise emit a duplicate per-personId award; under modes that
  // route to pairPoints it would also leak individual awards that
  // the policy explicitly didn't ask for.
  if (eventType === DOUBLES && participantType !== PAIR) {
    return;
  }

  let points;

  if (awardProfiles && structureParticipation) {
    const accum = buildAccumulator({ initialRequireWinFirstRound, requireWinForPoints });

    processAllParticipations({
      structureParticipation,
      awardProfiles,
      wheelchairClass,
      participantType,
      participantId,
      participant,
      eventType,
      startDate,
      category,
      drawInfo,
      drawType,
      endDate,
      gender,
      level,
      accum,
      mappedMatchUps,
      participantIndividualIdsMap,
      participantPersonMap,
      personPoints,
      pointsAuthority,
      drawId,
    });

    const bonusPoints = calculateBonusPoints(accum.primaryAwardProfile, accum.bestFinishingPosition, level);

    points = accum.positionPoints + accum.perWinPoints + bonusPoints;

    // Quality-win bonuses are part of the same draw context as the primary
    // award: they ride on it as `qualityWinPoints` (never folded into `points`,
    // which every consumer reads as position + per-win + bonus) and inherit its
    // category, dates and authority.
    const qualityWin = calculateQualityWinPoints({
      qualityWinProfiles,
      participant,
      drawId,
      mappedMatchUps,
      participantId,
      person,
      tournamentRecord,
      level,
    });

    if (accum.perWinPoints || accum.positionPoints || bonusPoints || qualityWin) {
      buildAndDistributeAward({
        accum,
        bonusPoints,
        points,
        qualityWin,
        eventType,
        drawId,
        category,
        gender,
        drawType,
        startDate,
        endDate,
        level,
        devContext,
        participantType,
        participantId,
        person,
        personPoints,
        pairPoints,
        teamPoints,
        doublesAttribution,
        participantIndividualIdsMap,
        participantPersonMap,
        pointsAuthority,
      });
    }
  }
}

function buildAccumulator({
  initialRequireWinFirstRound,
  requireWinForPoints,
}: {
  initialRequireWinFirstRound?: boolean;
  requireWinForPoints?: boolean;
}) {
  return {
    requireWinFirstRound: initialRequireWinFirstRound,
    requireWin: requireWinForPoints,
    bestFinishingPosition: undefined as number | undefined,
    primaryAwardProfile: undefined as AwardProfile | undefined,
    maxCountable: undefined as number | undefined,
    rangeAccessor: undefined as RawAward['rangeAccessor'],
    profileName: undefined as string | undefined,
    // rankingStage of the participation that contributed positionPoints —
    // tracked so emitted awards can be disambiguated by stage. Without it,
    // a Q-final loser (accessor rewritten to 2) and a MAIN finalist (max
    // finishingPositionRange = 2) share rangeAccessor=2 and downstream
    // consumers can't tell them apart.
    rankingStage: undefined as Participation['rankingStage'] | undefined,
    totalWinsCount: 0,
    positionPoints: 0,
    perWinPoints: 0,
    countedWins: 0,
  };
}

function processAllParticipations({
  structureParticipation,
  awardProfiles,
  wheelchairClass,
  participantType,
  participantId,
  participant,
  eventType,
  startDate,
  category,
  drawInfo,
  drawType,
  endDate,
  gender,
  level,
  accum,
  mappedMatchUps,
  participantIndividualIdsMap,
  participantPersonMap,
  personPoints,
  pointsAuthority,
  drawId,
}: ParticipationContext &
  TeamAwardContext &
  Pick<ParticipantIdentity, 'participantId' | 'participantType'> & {
    structureParticipation: Participation[];
    participant: HydratedParticipant;
    mappedMatchUps: Record<string, HydratedMatchUp>;
  }) {
  // The participant's place in their round robin group, when the draw has one: a playoff participation is read in
  // its light (AwardProfile.luckyLoserRoundRobin).
  const groupOrder = structureParticipation.find((p) => p.groupOrder)?.groupOrder;
  const tieWins: TieWin[] = [];
  let tieWinProfile: AwardProfile | undefined;

  for (const structureParticipationEntry of structureParticipation) {
    const participation = groupOrder
      ? { ...structureParticipationEntry, participantGroupOrder: groupOrder }
      : structureParticipationEntry;
    const { awardProfile, skip } = processParticipation({
      participation,
      awardProfiles,
      wheelchairClass,
      eventType,
      startDate,
      category,
      drawInfo,
      drawType,
      endDate,
      gender,
      level,
      accum,
    });

    if (skip) continue;

    if (participantType === TEAM_PARTICIPANT && awardProfile?.tieWinPoints) {
      tieWinProfile = awardProfile;
      const structureMatchUpIds = ((participant.matchUps ?? []) as { structureId?: string; matchUpId: string }[])
        .filter((matchUp) => matchUp.structureId === participation.structureId)
        .map((matchUp) => matchUp.matchUpId);
      tieWins.push(
        ...collectTieWins({
          tieWinPoints: awardProfile.tieWinPoints,
          participantIndividualIdsMap,
          participantPersonMap,
          structureMatchUpIds,
          mappedMatchUps,
          participantId,
        }),
      );
    }

    if (participantType === TEAM_PARTICIPANT && awardProfile) {
      const ppw = Array.isArray(awardProfile.perWinPoints)
        ? awardProfile.perWinPoints?.find((pwp: { participationOrders?: readonly (number | undefined)[] }) =>
            pwp.participationOrders?.includes(participation.participationOrder),
          )
        : awardProfile.perWinPoints;
      const levelValue = ppw && getTargetElement(level, ppw.level);

      calculateTeamLinePoints({
        participantType,
        participantId,
        awardProfile,
        participant,
        participation,
        mappedMatchUps,
        levelValue,
        participantIndividualIdsMap,
        participantPersonMap,
        personPoints,
        pointsAuthority: awardProfile.pointsAuthority ?? pointsAuthority,
        eventType,
        category,
        gender,
        drawId,
      });
    }
  }

  if (tieWinProfile?.tieWinPoints) {
    const pointsAuthorityForTies = tieWinProfile.pointsAuthority ?? pointsAuthority;
    for (const win of bestTieWins(tieWins, tieWinProfile.tieWinPoints.bestOnly)) {
      if (!personPoints[win.personId]) personPoints[win.personId] = [];
      personPoints[win.personId].push({
        linePoints: win.value,
        collectionPosition: win.collectionPosition,
        rangeAccessor: win.round,
        pointsAuthority: pointsAuthorityForTies,
        profileName: tieWinProfile.profileName,
        category: resolveAwardCategory(category, gender),
        eventType,
        startDate,
        endDate,
        drawId,
        level,
      });
    }
  }
}

// With bestOnly, each person keeps their single best tie win (ITF Juniors: one result per player per competition).
function bestTieWins(tieWins: TieWin[], bestOnly?: boolean): TieWin[] {
  if (!bestOnly) return tieWins;
  const best = new Map<string, TieWin>();
  for (const win of tieWins) {
    const current = best.get(win.personId);
    if (!current || win.value > current.value) best.set(win.personId, win);
  }
  return [...best.values()];
}

function buildAndDistributeAward({
  accum,
  bonusPoints,
  points,
  qualityWin,
  eventType,
  drawId,
  category,
  gender,
  drawType,
  startDate,
  endDate,
  level,
  devContext,
  participantType,
  participantId,
  person,
  personPoints,
  pairPoints,
  teamPoints,
  doublesAttribution,
  participantIndividualIdsMap,
  participantPersonMap,
  pointsAuthority,
}: Distribution &
  AwardContext & {
    accum: ReturnType<typeof buildAccumulator>;
    qualityWin?: ReturnType<typeof calculateQualityWinPoints>;
    bonusPoints: number;
    points: number;
    devContext: ReturnType<typeof getDevContext>;
  }) {
  // Profile authority wins over policy authority; falls back to the
  // policy default (or undefined) when no profile overrides.
  const effectiveAuthority = accum.primaryAwardProfile?.pointsAuthority ?? pointsAuthority;
  const award: DrawAward = {
    winCount: accum.totalWinsCount,
    positionPoints: accum.positionPoints,
    rangeAccessor: accum.rangeAccessor,
    perWinPoints: accum.perWinPoints,
    bonusPoints,
    pointsAuthority: effectiveAuthority,
    stage: accum.rankingStage,
    eventType,
    drawId,
    points,
    category: resolveAwardCategory(category, gender),
    drawType,
    startDate,
    endDate,
    level,
  };

  if (qualityWin) {
    award.qualityWinPoints = qualityWin.qualityWinPoints;
    award.qualityWins = qualityWin.qualityWins;
  }

  if (devContext && accum.profileName) award.profileName = accum.profileName;

  distributeAward({
    award,
    participantType,
    participantId,
    person,
    personPoints,
    pairPoints,
    teamPoints,
    doublesAttribution,
    participantIndividualIdsMap,
    participantPersonMap,
  });
}

type GetTournamentPointsArgs = {
  participantFilters?: ParticipantFilters;
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  policyName?: string;
  level?: number;
};
export function getTournamentPoints({
  participantFilters,
  policyDefinitions,
  tournamentRecord,
  policyName,
  level,
}: GetTournamentPointsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const devContext = getDevContext();

  const { policyDefinitions: attachedPolicies } = getPolicyDefinitions({
    policyTypes: [POLICY_TYPE_RANKING_POINTS],
    tournamentRecord,
  });

  const explicitOrAttached =
    policyDefinitions?.[POLICY_TYPE_RANKING_POINTS] ?? attachedPolicies?.[POLICY_TYPE_RANKING_POINTS];
  const resolvedPolicy =
    explicitOrAttached ??
    (policyName ? policyRegistry.lookup({ policyType: POLICY_TYPE_RANKING_POINTS, name: policyName }) : undefined);
  if (!resolvedPolicy) return { error: MISSING_POLICY_DEFINITION };

  // a policy is refused whole, before any points are worked out: a number written as text that names no number would
  // otherwise score as a value the policy leaves unset. Numbers written as text are read as the numbers they name.
  const { policy: pointsPolicy, unreadable } = readRankingPolicyNumbers(resolvedPolicy);
  if (unreadable) return { error: INVALID_VALUES, info: unreadable };

  const awardProfiles = pointsPolicy.awardProfiles;
  let requireWinFirstRound = pointsPolicy.requireWinFirstRound;
  const requireWinForPoints = pointsPolicy.requireWinForPoints;
  const doublesAttribution = pointsPolicy.doublesAttribution;
  const qualityWinProfiles = pointsPolicy.qualityWinProfiles;
  const pointsAuthority = pointsPolicy.pointsAuthority;

  const { participants, derivedEventInfo, derivedDrawInfo, mappedMatchUps } = getParticipants({
    withRankingProfile: true,
    participantFilters,
    tournamentRecord,
  }) as ReturnType<typeof getParticipants> & { mappedMatchUps: Record<string, HydratedMatchUp> };

  const participantsWithOutcomes = participants?.filter((p) => p.draws?.length);

  // build lookup maps for resolving individual participantId → personId
  const participantPersonMap: Record<string, string> = {};
  const participantIndividualIdsMap: Record<string, string[]> = {};
  for (const p of tournamentRecord.participants ?? []) {
    if (p.person?.personId) {
      participantPersonMap[p.participantId] = p.person.personId;
    }
    if (p.individualParticipantIds?.length) {
      participantIndividualIdsMap[p.participantId] = p.individualParticipantIds;
    }
  }

  // keep track of points earned per person / per team
  const personPoints = {};
  const teamPoints = {};
  const pairPoints = {};

  for (const participant of participantsWithOutcomes ?? []) {
    for (const draw of participant.draws!) {
      // both are returned with the participants on success
      const eventInfo = derivedEventInfo![draw.eventId];
      const drawInfo = derivedDrawInfo![draw.drawId];

      calculateDrawPoints({
        participant,
        draw,
        eventInfo,
        drawInfo,
        mappedMatchUps,
        awardProfiles,
        requireWinForPoints,
        requireWinFirstRound,
        doublesAttribution,
        qualityWinProfiles,
        personPoints,
        pairPoints,
        teamPoints,
        participantPersonMap,
        participantIndividualIdsMap,
        pointsAuthority,
        level,
        devContext,
        tournamentRecord,
      });
    }
  }

  return {
    participantsWithOutcomes,
    personPoints,
    pairPoints,
    teamPoints,
    ...SUCCESS,
  };
}
