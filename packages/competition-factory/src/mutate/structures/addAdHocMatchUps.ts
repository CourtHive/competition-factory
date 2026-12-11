import { isRotatingPartnerDraw, validateRotatingPartnerMatchUps } from '@Validators/rotatingPartnerDraw';
import { addMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getMatchUpId } from '@Functions/global/extractors';
import { validMatchUps } from '@Validators/validMatchUp';
import { mustBeAnArray } from '@Tools/mustBeAnArray';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { writeAdHocRoster } from './adHocRoster';
import { overlap } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  INVALID_VALUES,
  INVALID_STRUCTURE,
  MISSING_DRAW_DEFINITION,
  MISSING_STRUCTURE_ID,
  STRUCTURE_NOT_FOUND,
  EXISTING_MATCHUP_ID,
} from '@Constants/errorConditionConstants';

type AddAdHocMatchUpsParams = {
  suppressNotifications?: boolean; // internal - avoid duplicate notifications from mocksEngine
  tournamentRecord?: Tournament;
  structureId?: string;
  drawDefinition: any;
  matchUps: MatchUp[];
  event: Event;
};

// the declared request; the body reads the draw's structures unguarded, so its own parameter keeps the loose draw
export function addAdHocMatchUps(
  params: Omit<AddAdHocMatchUpsParams, 'drawDefinition'> & { drawDefinition: DrawDefinition },
): ResultType;
// eslint-disable-next-line no-redeclare -- overload implementation
export function addAdHocMatchUps(params: AddAdHocMatchUpsParams): ResultType {
  const { suppressNotifications, tournamentRecord, drawDefinition, event } = params;
  if (typeof drawDefinition !== 'object') return { error: MISSING_DRAW_DEFINITION };

  let structureId = params?.structureId;
  if (!structureId && drawDefinition.structures?.length === 1)
    structureId = drawDefinition.structures?.[0]?.structureId;

  if (typeof structureId !== 'string') return { error: MISSING_STRUCTURE_ID };

  if (!validMatchUps(params.matchUps)) return { error: INVALID_VALUES, info: mustBeAnArray('matchUps') };
  // the structure stores its own copies of the matchUps: every later write to them (sides, scores, schedules) would
  // otherwise be made to the caller's objects
  const matchUps = makeDeepCopy(params.matchUps, false, true);

  const structure = drawDefinition.structures?.find((structure: Structure) => structure.structureId === structureId);
  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // a stored structure may omit matchUps; it holds none
  const existingMatchUps: MatchUp[] = structure.matchUps ?? [];
  const structureHasRoundPositions = existingMatchUps.find((matchUp: MatchUp) => !!matchUp.roundPosition);

  if (structure.structures || structureHasRoundPositions || structure.finishingPosition === ROUND_OUTCOME) {
    return { error: INVALID_STRUCTURE };
  }

  if (isRotatingPartnerDraw(drawDefinition, event)) {
    const validation = validateRotatingPartnerMatchUps({ drawDefinition, tournamentRecord, matchUps });
    if (validation.error) return validation;
  }

  const existingMatchUpIds =
    allTournamentMatchUps({
      tournamentRecord,
      inContext: false,
    })?.matchUps?.map(getMatchUpId) ?? [];

  const newMatchUpIds = matchUps.map(getMatchUpId);

  if (overlap(existingMatchUpIds, newMatchUpIds)) {
    return {
      error: EXISTING_MATCHUP_ID,
      info: 'One or more matchUpIds already present in tournamentRecord',
    };
  }

  structure.matchUps = existingMatchUps;
  structure.matchUps.push(...matchUps);
  // a participant the new matchUps put on a side joins the roster (`writeAdHocRoster`)
  writeAdHocRoster({ tournamentRecord, drawDefinition, structure, event });

  const tieMatchUps = matchUps
    .map(({ tieMatchUps }) => tieMatchUps)
    .filter(Boolean)
    .flat();

  if (!suppressNotifications) {
    addMatchUpsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUps: [...tieMatchUps, ...matchUps] as MatchUp[],
      eventId: event?.eventId,
      drawDefinition,
    });
    modifyDrawNotice({ drawDefinition, structureIds: [structureId] });
  }

  return { ...SUCCESS };
}
