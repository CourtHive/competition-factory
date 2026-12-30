import { getAllPositionedParticipantIds } from '@Query/drawDefinition/positionsGetter';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getDrawIsPublished } from '@Query/publishing/getDrawIsPublished';
import { isStructureVisible } from '@Query/publishing/isStructureVisible';
import { isBeyondRoundLimit } from '@Query/publishing/applyRoundLimit';
import { isEventPublished } from '@Query/readModel/readModelPublish';
import { getPublishState } from '@Query/publishing/getPublishState';
import { getFlightProfile } from '@Query/event/getFlightProfile';

// constants and types
import type { EventPublishStatus } from '@Types/factoryTypes';
import type { DrawDefinition, Entry, Event, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { PUBLIC } from '@Constants/timeItemConstants';

type StructureRef = Pick<Structure, 'structureId' | 'stage'> & { drawId: string };
type MatchUpRef = Pick<HydratedMatchUp, 'containerStructureId' | 'structureId' | 'roundNumber' | 'drawId' | 'stage'>;

/** what a read shows of an event: all of it, or what is published of it */
export type EventView = {
  /** the event's publish status, for the schedule details a published view withholds */
  publishStatus?: EventPublishStatus;
  showsDraw: (drawId: string) => boolean;
  showsStructure: (structure: StructureRef) => boolean;
  showsMatchUp: (matchUp: MatchUpRef) => boolean;
  /** a draw as the view shows it: the stored draw, or a copy with the structures shown and the links between them */
  shownDraw: (drawDefinition: DrawDefinition) => DrawDefinition;
};

/** the view of a read that does not use the publish state: the whole event */
export function getWholeEventView(): EventView {
  return {
    showsDraw: () => true,
    showsStructure: () => true,
    showsMatchUp: () => true,
    shownDraw: (drawDefinition) => drawDefinition,
  };
}

/**
 * What a published view shows of an event: nothing of an event that is not published. An event is published when one
 * of its draws is, or its seeding (which is published on its own). Its draws are read as
 * `getEventData({ usePublishState: true })` reads them: those visibly published (published, embargo lifted), within
 * them the structures their stage and structure details show, and within an ad hoc structure the rounds up to its
 * round limit.
 *
 * Answers `undefined` for an event that is not published.
 */
export function getPublishedEventView({
  status = PUBLIC,
  event,
}: {
  status?: string;
  event: Event;
}): EventView | undefined {
  // a draw is shown only when the event has a published draw: published seeding alone publishes none
  const drawsPublished = !!getPublishState({ event, status }).publishState?.status?.published;
  const publishStatus = getEventPublishStatus({ event, status });
  if (!drawsPublished && !isEventPublished(publishStatus)) return undefined;

  const showsDraw = (drawId: string) => drawsPublished && getDrawIsPublished({ publishStatus, drawId });
  const drawTypes = new Map((event.drawDefinitions ?? []).map(({ drawId, drawType }) => [drawId, drawType]));

  const showsStructure = ({ drawId, structureId, stage }: StructureRef) =>
    showsDraw(drawId) && isStructureVisible({ drawDetail: publishStatus?.drawDetails?.[drawId], structureId, stage });

  // a round robin group is published with its container, which is the structure the draw's details name
  const showsMatchUp = ({ containerStructureId, structureId, roundNumber, drawId, stage }: MatchUpRef) => {
    const publishedStructureId = containerStructureId ?? structureId;
    return (
      showsStructure({ structureId: publishedStructureId, drawId, stage }) &&
      !isBeyondRoundLimit({
        structureDetail: publishStatus?.drawDetails?.[drawId]?.structureDetails?.[publishedStructureId],
        drawType: drawTypes.get(drawId),
        roundNumber,
      })
    );
  };

  // a link to or from a structure that is not shown would tell that the structure exists
  const shownDraw = (drawDefinition: DrawDefinition): DrawDefinition => {
    const { drawId, structures = [], links } = drawDefinition;
    const shown = structures.filter(({ structureId, stage }) => showsStructure({ drawId, structureId, stage }));
    if (shown.length === structures.length) return drawDefinition;

    const shownIds = new Set(shown.map(({ structureId }) => structureId));
    const shownLinks = links?.filter(
      ({ source, target }) => shownIds.has(source.structureId) && shownIds.has(target.structureId),
    );
    return { ...drawDefinition, structures: shown, ...(links && { links: shownLinks }) };
  };

  return { publishStatus, showsDraw, showsStructure, showsMatchUp, shownDraw };
}

/**
 * A published event as a participant filter reads it: its entries, and of its draws and flights only those the
 * published view shows. A draw with a stage or structure that is not shown keeps the structures shown, and loses
 * the entries of the players placed only in the others: such an entry or position would tell who is in what is not
 * published. The entry of a player placed nowhere in the draw (an alternate) stays, as it does in a draw shown whole.
 *
 * Answers `undefined` for an event that is not published.
 */
export function getPublishedEvent({ status = PUBLIC, event }: { status?: string; event: Event }): Event | undefined {
  const view = getPublishedEventView({ event, status });
  if (!view) return undefined;

  // by drawId, the players placed only in structures that are not shown
  const withheldFrom: Record<string, Set<string>> = {};
  const placedIn = (drawDefinition: DrawDefinition) =>
    getAllPositionedParticipantIds({ drawDefinition }).allPositionedParticipantIds ?? [];
  const drawDefinitions = (event.drawDefinitions ?? [])
    .filter(({ drawId }) => view.showsDraw(drawId))
    .map((stored) => {
      const drawDefinition = view.shownDraw(stored);
      if (drawDefinition === stored) return stored;
      const shown = new Set(placedIn(drawDefinition));
      const withheld = new Set(placedIn(stored).filter((participantId) => !shown.has(participantId)));
      withheldFrom[stored.drawId] = withheld;
      return {
        ...drawDefinition,
        entries: stored.entries?.filter(({ participantId }) => !withheld.has(participantId)),
      };
    });

  // every draw has a flight holding a copy of its entries, whether or not the draw is shown
  const { flightProfile } = getFlightProfile({ event });
  const flights = (flightProfile?.flights ?? [])
    .filter(({ drawId }) => view.showsDraw(drawId))
    .map((flight) => {
      const withheld = withheldFrom[flight.drawId];
      const shownEntries = (entries: Entry[]) => entries.filter(({ participantId }) => !withheld.has(participantId));
      return withheld && Array.isArray(flight.drawEntries)
        ? { ...flight, drawEntries: shownEntries(flight.drawEntries) }
        : flight;
    });

  return {
    ...event,
    drawDefinitions,
    // read before the flight profile extension of an earlier record, which is left as stored
    ...(flightProfile && { flightProfile: { ...flightProfile, flights } }),
  };
}
