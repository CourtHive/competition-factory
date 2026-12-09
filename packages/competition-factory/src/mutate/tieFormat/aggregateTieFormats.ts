import { eventAttributesKey, modifyEventNoticeIfChanged } from '@Mutate/events/eventChangeNotice';
import { modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { compareTieFormats } from '@Query/hierarchical/tieFormats/compareTieFormats';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { UUID } from '@Tools/UUID';

// constants and types
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type AggreateTieFormatsArgs = {
  tournamentRecord: Tournament;
};
export function aggregateTieFormats({
  tournamentRecord,
}: AggreateTieFormatsArgs): ResultType & { addedCount?: number } {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  let addedCount = 0;

  const tournamentId = tournamentRecord.tournamentId;

  for (const event of tournamentRecord.events ?? []) {
    const eventBefore = eventAttributesKey(event);
    const tieFormats = event.tieFormats ?? [];
    // read before the event, its draws and their structures exchange their inline tieFormats for references
    const effectiveTieFormats = getEffectiveTieFormats(event);

    // returns whether obj's inline tieFormat was replaced by a tieFormatId
    const checkTieFormat = (obj: Pick<DrawDefinition, 'tieFormat' | 'tieFormatId'>): boolean => {
      if (!obj.tieFormat) return false;

      let identifiedTieFormatId;
      for (const tieFormat of tieFormats) {
        if (sameTieFormat(obj.tieFormat, tieFormat)) identifiedTieFormatId = tieFormat.tieFormatId;
      }

      if (identifiedTieFormatId) {
        obj.tieFormatId = identifiedTieFormatId;
        delete obj.tieFormat;
      } else {
        const newTieFormat = makeDeepCopy(obj.tieFormat, undefined, true);
        newTieFormat.tieFormatId ??= UUID();

        obj.tieFormatId = newTieFormat.tieFormatId;
        delete obj.tieFormat;

        tieFormats.push(newTieFormat);
        addedCount += 1;
      }
      return true;
    };

    checkTieFormat(event);

    for (const drawDefinition of event.drawDefinitions ?? []) {
      aggregateDrawTieFormats({ checkTieFormat, drawDefinition, tournamentId, eventId: event.eventId });
    }

    const setTieFormatId = (matchUp: MatchUp, drawDefinition: DrawDefinition, tieFormatId: string) => {
      matchUp.tieFormatId = tieFormatId;
      delete matchUp.tieFormat;
      modifyMatchUpNotice({
        tournamentId,
        eventId: event.eventId,
        drawDefinition,
        matchUp,
        event,
      });
    };
    const addNewTieFormat = (matchUp: MatchUp, drawDefinition: DrawDefinition) => {
      // a TEAM matchUp in a record with no tieFormat anywhere (an import) has no format to register
      if (!matchUp.tieFormat) return;
      const newTieFormat = makeDeepCopy(matchUp.tieFormat, undefined, true);
      newTieFormat.tieFormatId ??= UUID();
      tieFormats.push(newTieFormat);
      addedCount += 1;

      setTieFormatId(matchUp, drawDefinition, newTieFormat.tieFormatId);
    };

    // The stored TEAM matchUps, read draw by draw: a stored matchUp carries no drawId, and `modifyMatchUpNotice`
    // needs the draw that holds it to name the draw and the structure.
    for (const drawDefinition of event.drawDefinitions ?? []) {
      const { matchUps = [] } = allDrawMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] },
        drawDefinition,
        event,
      });

      for (const matchUp of matchUps) {
        // a matchUp with no tieFormat of its own is identified by the one it inherits from its structure, draw or
        // event: compared as having none, it was not different from any, and took the last one registered
        const tieFormat = effectiveTieFormats.get(matchUp.matchUpId);
        let identifiedTieFormatId;
        for (const registered of tieFormats) {
          if (tieFormat && sameTieFormat(tieFormat, registered)) identifiedTieFormatId = registered.tieFormatId;
        }
        if (identifiedTieFormatId) {
          setTieFormatId(matchUp, drawDefinition, identifiedTieFormatId);
        } else {
          addNewTieFormat(matchUp, drawDefinition);
        }
      }
    }
    if (tieFormats.length) event.tieFormats = tieFormats;
    // event.tieFormats and the event's own tieFormat/tieFormatId are event attributes
    modifyEventNoticeIfChanged({ tournamentId, before: eventBefore, event });
  }

  return { ...SUCCESS, addedCount };
}

/**
 * Whether a reference to `registered` scores and presents a matchUp as `tieFormat` does. The comparison of values and
 * formats alone does not see a renamed or reordered collection, or the format's name, and each is shown to the people
 * who score and read the matchUp: a reference that dropped them would change the matchUp's tieFormat.
 */
function sameTieFormat(tieFormat: TieFormat, registered: TieFormat): boolean {
  const considerations = { collectionName: true, collectionOrder: true };
  const { different } = compareTieFormats({ descendant: tieFormat, ancestor: registered, considerations });
  return !different && tieFormat.tieFormatName === registered.tieFormatName;
}

/** each TEAM matchUp's tieFormat: its own, or the one it inherits from its structure, its draw or its event */
function getEffectiveTieFormats(event: Event): Map<string, TieFormat> {
  const effective = new Map<string, TieFormat>();
  for (const drawDefinition of event.drawDefinitions ?? []) {
    const { matchUps = [] } = allDrawMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] },
      drawDefinition,
      event,
    });
    for (const matchUp of matchUps) {
      // a record with no tieFormat anywhere (an import) has none to resolve
      const { tieFormat } = getTieFormat({ matchUpId: matchUp.matchUpId, drawDefinition, event });
      if (tieFormat) effective.set(matchUp.matchUpId, tieFormat);
    }
  }
  return effective;
}

type AggregateDrawTieFormatsArgs = {
  checkTieFormat: (obj: DrawDefinition | Structure) => boolean;
  drawDefinition: DrawDefinition;
  tournamentId: string;
  eventId: string;
};

// a draw or structure whose inline tieFormat became a tieFormatId reference is a modified draw
function aggregateDrawTieFormats({
  checkTieFormat,
  drawDefinition,
  tournamentId,
  eventId,
}: AggregateDrawTieFormatsArgs) {
  const drawModified = checkTieFormat(drawDefinition);
  const structureIds: string[] = [];
  for (const structure of drawDefinition.structures ?? []) {
    if (checkTieFormat(structure)) structureIds.push(structure.structureId);
  }
  if (drawModified || structureIds.length) {
    modifyDrawNotice({
      structureIds: drawModified ? undefined : structureIds,
      drawDefinition,
      tournamentId,
      eventId,
    });
  }
}
