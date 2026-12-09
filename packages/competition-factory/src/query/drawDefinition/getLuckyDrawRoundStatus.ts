import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { calculateMatchUpMargin, isNoMarginMatchUpStatus } from '@Query/matchUp/calculateMatchUpMargin';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { findExtension } from '@Helpers/extensions/findExtension';
import { isLucky } from '@Query/drawDefinition/isLucky';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { ErrorType, INVALID_VALUES, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { BYE, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { DrawDefinition, MatchUp, Tournament } from '@Types/tournamentTypes';
import { LOSER } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

export type LuckyParticipantInfo = {
  participantId: string;
  participantName?: string;
  matchUpId: string;
  scoreString?: string;
  margin?: number;
  gameRatio?: number;
  pointRatio?: number;
  setRatio?: number;
  gameDifferential?: number;
  setsWonByLoser?: number;
};

type ConsolidationLinkInfo = {
  targetStructureId: string;
  targetRoundNumber: number;
  feedProfile?: string;
  losersPlaced: boolean;
};

export type LuckyRoundInfo = {
  roundNumber: number;
  matchUpsCount: number;
  completedCount: number;
  isComplete: boolean;
  isPreFeedRound: boolean;
  needsLuckySelection: boolean;
  nextRoundHasOpenPosition: boolean;
  requiredLuckyLoserCount: number;
  advancingWinners?: LuckyParticipantInfo[];
  eligibleLosers?: LuckyParticipantInfo[];
  /** losers by walkover or default: never ranked or selectable as lucky losers, but still sent on by LOSER links */
  excludedLosers?: LuckyParticipantInfo[];
  consolidationLinks?: ConsolidationLinkInfo[];
};

type GetLuckyDrawRoundStatusArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structureId?: string;
  cumulativeMargin?: boolean;
};

type GetLuckyDrawRoundStatusResult = {
  isLuckyDraw?: boolean;
  rounds?: LuckyRoundInfo[];
  success?: boolean;
  error?: ErrorType;
};

const finiteOrUndefined = (value?: number) => (Number.isFinite(value) ? value : undefined);

// narrowest defeat first; a margin that is not a finite number ranks below every real margin
function byNarrowestMargin(a: LuckyParticipantInfo, b: LuckyParticipantInfo): number {
  const marginA = Number.isFinite(a.margin) ? (a.margin as number) : -1;
  const marginB = Number.isFinite(b.margin) ? (b.margin as number) : -1;
  if (marginB !== marginA) return marginB - marginA;
  return (b.setsWonByLoser ?? 0) - (a.setsWonByLoser ?? 0);
}

/**
 * Returns the status of each round in a lucky draw, identifying which rounds
 * need a lucky loser selection and providing eligible losers ranked by margin.
 */
export function getLuckyDrawRoundStatus({
  tournamentRecord,
  drawDefinition,
  structureId,
  cumulativeMargin,
}: GetLuckyDrawRoundStatusArgs): GetLuckyDrawRoundStatusResult {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const isLuckyDrawType = isLuckyBasedDraw(drawDefinition.drawType);

  structureId = structureId || drawDefinition.structures?.[0]?.structureId;
  if (!structureId) {
    return isLuckyDrawType ? { error: INVALID_VALUES } : { ...SUCCESS, isLuckyDraw: false, rounds: [] };
  }

  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return { error: INVALID_VALUES };

  // Detect lucky draw from either the draw type or the structure's matchUp layout
  const isLuckyDraw = isLuckyDrawType || isLucky({ drawDefinition, structure });
  if (!isLuckyDraw) return { ...SUCCESS, isLuckyDraw: false, rounds: [] };

  const matchUps = matchUpsOf(structure) ?? [];
  const { roundProfile, roundNumbers } = getRoundMatchUps({ matchUps });
  if (!roundProfile || !roundNumbers?.length) return { ...SUCCESS, isLuckyDraw: true, rounds: [] };

  // LUCKY_DRAW with an explicit `roundProfile` persists the per-round
  // matchUp-count profile as a structure extension. When present, the required
  // lucky-loser count for each transition derives from the size delta
  // (2 * next - current), instead of the implicit "odd matchUp count → 1 LL"
  // rule used by the default ceil-halving cascade.
  const customRoundProfile = findExtension({ element: structure, name: 'customRoundProfile' }).extension?.value as
    number[] | undefined;

  // Build lookup maps for resolving participants from drawPositions
  const positionAssignments = positionAssignmentsOf(structure) ?? [];
  const positionToParticipantId: Record<number, string> = {};
  for (const pa of positionAssignments) {
    if (pa.drawPosition && pa.participantId) {
      positionToParticipantId[pa.drawPosition] = pa.participantId;
    }
  }

  const participantMap: Record<string, string> = {};
  if (tournamentRecord?.participants) {
    for (const p of tournamentRecord.participants) {
      if (p.participantId && p.participantName) {
        participantMap[p.participantId] = p.participantName;
      }
    }
  }

  const rounds: LuckyRoundInfo[] = roundNumbers.map((roundNumber) => {
    const profile = roundProfile[roundNumber];
    const roundMatchUps = matchUps.filter((m) => m.roundNumber === roundNumber);
    const completedCount = roundMatchUps.filter(
      (m) =>
        (m.matchUpStatus && completedMatchUpStatuses.includes(m.matchUpStatus)) ||
        m.winningSide ||
        m.matchUpStatus === BYE,
    ).length;
    const isComplete = completedCount === profile.matchUpsCount;
    const isFinalRound = profile.matchUpsCount === 1;

    // requiredLuckyLoserCount: number of lucky losers this round contributes to
    // the next round. When the structure has a `customRoundProfile` extension
    // (LUCKY_DRAW generated with explicit roundProfile), the count derives from
    // the size delta; otherwise fall back to the legacy "current round odd → 1 LL"
    // inference used by the default ceil-halving cascade.
    let requiredLuckyLoserCount = 0;
    if (!isFinalRound) {
      if (customRoundProfile) {
        const currentSize = customRoundProfile[roundNumber - 1];
        const nextSize = customRoundProfile[roundNumber];
        if (currentSize && nextSize) {
          requiredLuckyLoserCount = Math.max(0, 2 * nextSize - currentSize);
        }
      } else if (profile.matchUpsCount % 2 !== 0) {
        requiredLuckyLoserCount = 1;
      }
    }
    const isPreFeedRound = requiredLuckyLoserCount > 0;

    const nextRoundNumber = roundNumber + 1;
    const nextRoundMatchUps = matchUps.filter((m) => m.roundNumber === nextRoundNumber);
    const nextRoundHasOpenPosition = nextRoundMatchUps.some((m) => {
      if (!m.drawPositions || m.drawPositions.filter(Boolean).length < 2) return true;
      // drawPositions exist but check if they actually have participants assigned
      return m.drawPositions.some((dp: number) => {
        if (!dp) return true;
        const assignment = positionAssignments.find((a) => a.drawPosition === dp);
        return !assignment?.participantId && !assignment?.bye;
      });
    });

    const needsLuckySelection = isPreFeedRound && isComplete && nextRoundHasOpenPosition;

    // Check for LOSER links from this round to consolidation/playoff structures
    const loserLinks = (drawDefinition.links ?? []).filter(
      (link) =>
        link.linkType === LOSER &&
        link.source.structureId === structureId &&
        (link.source.roundNumber || 1) === roundNumber,
    );

    const consolidationLinks: ConsolidationLinkInfo[] = loserLinks.map((link) => {
      const targetStructureId = link.target.structureId;
      const targetRoundNumber = link.target.roundNumber;

      // Check if losers have already been placed in the target structure
      const { structure: targetStructure } = findStructure({ drawDefinition, structureId: targetStructureId });
      const targetAssignments = positionAssignmentsOf(targetStructure) ?? [];
      const targetMatchUps = (matchUpsOf(targetStructure) ?? []).filter((m) => m.roundNumber === targetRoundNumber);
      const targetDrawPositions = new Set(targetMatchUps.flatMap((m) => (m.drawPositions ?? []).filter(Boolean)));

      const losersPlaced =
        targetDrawPositions.size > 0 &&
        [...targetDrawPositions].some((dp) => targetAssignments.some((a) => a.drawPosition === dp && a.participantId));

      return {
        targetStructureId,
        targetRoundNumber,
        feedProfile: link.target.feedProfile,
        losersPlaced,
      };
    });

    const roundInfo: LuckyRoundInfo = {
      roundNumber,
      matchUpsCount: profile.matchUpsCount,
      completedCount,
      isComplete,
      isPreFeedRound,
      needsLuckySelection,
      nextRoundHasOpenPosition,
      requiredLuckyLoserCount,
      ...(consolidationLinks.length && { consolidationLinks }),
    };

    // Resolve participantId for a given side of a matchUp.
    // Hydrated matchUps have sides[]; raw structure matchUps only have drawPositions[].
    const resolveParticipantId = (m: MatchUp, sideNumber: number): string | undefined => {
      // Try hydrated sides first
      const side = m.sides?.find((s) => s.sideNumber === sideNumber);
      if (side) return side.participantId || side.participant?.participantId;
      // Fall back to drawPositions → positionAssignments, the side read structurally
      const drawPosition = getSideDrawPosition({ matchUp: m, sideNumber, drawDefinition, structureId });
      return drawPosition ? positionToParticipantId[drawPosition] : undefined;
    };

    const resolveParticipantName = (m: MatchUp, sideNumber: number, participantId: string): string | undefined => {
      const side = m.sides?.find((s) => s.sideNumber === sideNumber);
      return side?.participant?.participantName || participantMap[participantId];
    };

    const getParticipantInfo = (m: MatchUp, sideNumber: number): LuckyParticipantInfo | undefined => {
      const participantId = resolveParticipantId(m, sideNumber);
      if (!participantId) return undefined;

      const participantName = resolveParticipantName(m, sideNumber, participantId);
      const result = calculateMatchUpMargin({ matchUp: m });
      return {
        participantId,
        participantName,
        matchUpId: m.matchUpId,
        scoreString: m.score?.scoreStringSide1,
        margin: finiteOrUndefined(result.margin),
        gameRatio: finiteOrUndefined(result.gameRatio),
        pointRatio: finiteOrUndefined(result.pointRatio),
        setRatio: finiteOrUndefined(result.setRatio),
        gameDifferential: result.gameDifferential ?? 0,
        setsWonByLoser: result.setsWonByLoser ?? 0,
      };
    };

    // Build advancingWinners in roundPosition order so placement logic
    // can correctly determine which half of the next round each participant
    // feeds into. Scored winners and BYE-advanced participants are interleaved
    // by their matchUp's roundPosition rather than appended separately.
    const completedMatchUps = roundMatchUps.filter((m) => m.winningSide);
    const sortedRoundMatchUps = [...roundMatchUps].sort((a, b) => (a.roundPosition || 0) - (b.roundPosition || 0));

    const advancingWinners: LuckyParticipantInfo[] = [];
    for (const m of sortedRoundMatchUps) {
      if (m.winningSide) {
        const info = getParticipantInfo(m, m.winningSide);
        if (info) advancingWinners.push(info);
      } else if (m.matchUpStatus === BYE) {
        // BYE-advanced: find the non-BYE participant
        const dps = m.drawPositions ?? [];
        for (const dp of dps) {
          if (!dp) continue;
          const assignment = positionAssignments.find((a) => a.drawPosition === dp);
          if (assignment?.participantId && !assignment.bye) {
            advancingWinners.push({
              participantId: assignment.participantId,
              participantName: participantMap[assignment.participantId],
              matchUpId: m.matchUpId,
              margin: 0,
              gameDifferential: 0,
              setsWonByLoser: 0,
            } as LuckyParticipantInfo);
            break;
          }
        }
      }
    }

    roundInfo.advancingWinners = advancingWinners;

    if (isPreFeedRound) {
      // Eligible losers sorted by narrowest margin. Only scored matchUps have eligible losers: a participant who
      // lost by walkover or default has no margin of defeat and is excluded from the ranked list.
      const getLoserInfo = (m: MatchUp) => getParticipantInfo(m, m.winningSide === 1 ? 2 : 1);
      const excludedLosers = completedMatchUps
        .filter((m) => isNoMarginMatchUpStatus(m.matchUpStatus))
        .map(getLoserInfo)
        .filter((l): l is LuckyParticipantInfo => !!l);

      const losers = completedMatchUps
        .filter((m) => !isNoMarginMatchUpStatus(m.matchUpStatus))
        .map((m) => {
          const info = getLoserInfo(m);
          if (!info || !cumulativeMargin) return info;

          // Cumulative: average margin across all prior matchUps for this participant
          const priorMatchUps = matchUps.filter((pm) => {
            if (!pm.roundNumber || pm.roundNumber > roundNumber || !pm.winningSide) return false;
            const id1 = resolveParticipantId(pm, 1);
            const id2 = resolveParticipantId(pm, 2);
            return id1 === info.participantId || id2 === info.participantId;
          });

          let totalMargin = 0;
          let count = 0;
          for (const pm of priorMatchUps) {
            const pmResult = calculateMatchUpMargin({ matchUp: pm });
            if (Number.isFinite(pmResult.margin)) {
              const pmSide1Id = resolveParticipantId(pm, 1);
              const isLoser =
                (pmSide1Id === info.participantId && pm.winningSide !== 1) ||
                (pmSide1Id !== info.participantId && pm.winningSide !== 2);
              totalMargin += isLoser ? (pmResult.margin ?? 0) : 1 - (pmResult.margin ?? 0);
              count++;
            }
          }

          if (count > 0) info.margin = totalMargin / count;
          return info;
        })
        .filter((l): l is LuckyParticipantInfo => !!l)
        .sort(byNarrowestMargin);

      roundInfo.eligibleLosers = losers;
      roundInfo.excludedLosers = excludedLosers;
    }

    return roundInfo;
  });

  return { ...SUCCESS, isLuckyDraw: true, rounds };
}
