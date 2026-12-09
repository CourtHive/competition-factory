import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { buildIndividualIdsMap, idsShareIndividual } from '@Query/participants/individualParticipantIds';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { generateTieMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { getAvailableMatchUpsCount } from './getAvailableMatchUpsCount';
import { decorateResult } from '@Functions/global/decorateResult';
import { definedAttributes } from '@Tools/definedAttributes';
import { isConvertableInteger } from '@Tools/math';
import { takePooledId } from '@Tools/drawIdPools';
import { generateRange } from '@Tools/arrays';
import { UUID } from '@Tools/UUID';

// constants and types
import { DrawDefinition, Event, MatchUp, MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';
import {
  SHARED_INDIVIDUAL_PARTICIPANT,
  MISSING_DRAW_DEFINITION,
  INVALID_VALUES,
  ErrorType,
} from '@Constants/errorConditionConstants';

type GenerateAdHocMatchUpsArgs = {
  participantIdPairings?: {
    participantIds: (string | undefined)[];
  }[];
  ignoreLastRoundNumber?: boolean;
  restrictMatchUpsCount?: boolean; // defaults to true
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsCount?: number; // number of matchUps to be generated
  matchUpIds?: string[];
  roundNumber?: number;
  structureId?: string;
  newRound?: boolean; // optional - whether to auto-increment to the next roundNumber
  idPrefix?: string;
  isMock?: boolean;
  event: Event;
};

type GeneratedAdHocMatchUps = {
  matchUpsCount?: number;
  roundNumber?: number;
  matchUps?: MatchUp[];
  error?: ErrorType;
  info?: unknown;
};

export function generateAdHocMatchUps(params: GenerateAdHocMatchUpsArgs): GeneratedAdHocMatchUps {
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return storedRefusal;
  return generateFromParams(params);
}

function generateFromParams(params: GenerateAdHocMatchUpsArgs): GeneratedAdHocMatchUps {
  const { matchUpIds = [], drawDefinition, roundNumber, newRound, isMock, event } = params;
  if (typeof drawDefinition !== 'object') return { error: MISSING_DRAW_DEFINITION };
  let { participantIdPairings, matchUpsCount } = params;

  // Explicit pairings describe the output, not the size of the candidate entry pool.
  // Overlapping PAIR entries can number C(n, 2) while a legal round has only n / 4 matches.
  if (participantIdPairings !== undefined) {
    if (!Array.isArray(participantIdPairings)) {
      return { error: INVALID_VALUES, info: 'matchUpsCount or pairings error' };
    }
    if (matchUpsCount !== undefined && matchUpsCount !== participantIdPairings.length) {
      return decorateResult({
        result: { error: INVALID_VALUES, info: 'matchUpsCount and pairings disagree' },
        context: { matchUpsCount, pairingsCount: participantIdPairings.length },
      });
    }
    matchUpsCount = participantIdPairings.length;
  }

  const availableResult = getAvailableMatchUpsCount(params);
  if (availableResult.error) return decorateResult({ result: availableResult });

  const { lastRoundNumber, availableMatchUpsCount = 0, roundMatchUpsCount = 0 } = availableResult;

  const inferCount = participantIdPairings === undefined;
  const restrictCount = params.restrictMatchUpsCount !== false;
  if (inferCount && !matchUpsCount) {
    if (newRound) {
      matchUpsCount = roundMatchUpsCount;
    } else if (availableMatchUpsCount > 0) matchUpsCount = availableMatchUpsCount;
  } else if (inferCount && matchUpsCount! > roundMatchUpsCount && restrictCount) {
    return decorateResult({
      result: { error: INVALID_VALUES, info: 'matchUpsCount error', context: { roundMatchUpsCount } },
    });
  }

  if (
    (matchUpsCount && !isConvertableInteger(matchUpsCount)) ||
    (matchUpIds && !Array.isArray(matchUpIds)) ||
    (!participantIdPairings && !matchUpsCount)
  ) {
    return { error: INVALID_VALUES, info: 'matchUpsCount or pairings error' };
  }

  if (matchUpsCount && restrictCount && matchUpsCount > 32) {
    return { error: INVALID_VALUES, info: 'matchUpsCount must be less than 33' };
  }

  if (roundNumber && !params.ignoreLastRoundNumber && roundNumber - 1 > (lastRoundNumber || 0)) {
    return { error: INVALID_VALUES, info: 'roundNumber error' };
  }

  // a person cannot be on both sides of a matchUp; refuse the pairing rather than generate it
  if (participantIdPairings?.length) {
    const individualIdsMap = buildIndividualIdsMap(params.tournamentRecord?.participants);
    const conflictingPairings = participantIdPairings
      .map(({ participantIds }) => participantIds)
      .filter(([a, b]) => a && b && idsShareIndividual(individualIdsMap, a, b));
    if (conflictingPairings.length) {
      return decorateResult({
        result: { error: SHARED_INDIVIDUAL_PARTICIPANT },
        context: { conflictingPairings },
      });
    }
  }

  const nextRoundNumber = roundNumber ?? ((newRound && (lastRoundNumber ?? 0) + 1) || lastRoundNumber || 1);

  participantIdPairings =
    participantIdPairings ??
    generateRange(0, matchUpsCount).map(() => ({
      participantIds: [undefined, undefined],
    }));

  const getPrefixedId = (index: number) => {
    if (!params.idPrefix) return undefined;
    const drawId = drawDefinition.drawId;
    const idPrefix = params.idPrefix ?? 'ah';
    return `${drawId}-${idPrefix}-${nextRoundNumber}-${index}`;
  };

  const matchUps = participantIdPairings?.map((pairing, i) => {
    // always 2 sides in generated matchUps; the caller's pairing is read, never padded
    const participantIds = [...(pairing?.participantIds ?? []), undefined, undefined].slice(0, 2);
    const sides = participantIds.map((participantId, i) =>
      definedAttributes({
        sideNumber: i + 1,
        participantId,
      }),
    );

    const matchUpId = matchUpIds[i] ?? getPrefixedId(i) ?? takePooledId('matchUp') ?? UUID();

    return {
      roundNumber: nextRoundNumber,
      // object-literal inference widens the literal const to `string`; re-narrow to
      // the matchUpStatus union so the built matchUp is assignable to MatchUp.
      matchUpStatus: TO_BE_PLAYED as MatchUpStatusUnion,
      matchUpId,
      sides,
    };
  });

  if (matchUps?.length) {
    const tieFormat = resolveTieFormat({ drawDefinition, event })?.tieFormat;

    if (tieFormat) {
      matchUps.forEach((matchUp) => {
        const { tieMatchUps } = generateTieMatchUps({
          tieFormat,
          matchUp,
          isMock,
        });
        Object.assign(matchUp, { tieMatchUps, matchUpType: TEAM });
      });
    }
  }

  return { roundNumber: nextRoundNumber, matchUpsCount: matchUps?.length ?? 0, matchUps, ...SUCCESS };
}
