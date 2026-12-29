import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getDrawIsPublished } from '@Query/publishing/getDrawIsPublished';
import { isStructureVisible } from '@Query/publishing/isStructureVisible';
import { isBeyondRoundLimit } from '@Query/publishing/applyRoundLimit';
import { isEventPublished } from '@Query/readModel/readModelPublish';
import { getPublishState } from '@Query/publishing/getPublishState';

// constants and types
import type { EventPublishStatus } from '@Types/factoryTypes';
import type { Event, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { PUBLIC } from '@Constants/timeItemConstants';

type StructureRef = Pick<Structure, 'structureId' | 'stage'> & { drawId: string };
type MatchUpRef = Pick<HydratedMatchUp, 'containerStructureId' | 'structureId' | 'roundNumber' | 'drawId' | 'stage'>;

/** what a read shows of an event: all of it, or what is published of it */
export type EventView = {
  /** the event with only the draws the view shows; each draw is the stored one, whole */
  event: Event;
  /** the event's publish status, for the schedule details a published view withholds */
  publishStatus?: EventPublishStatus;
  showsDraw: (drawId: string) => boolean;
  showsStructure: (structure: StructureRef) => boolean;
  showsMatchUp: (matchUp: MatchUpRef) => boolean;
};

/** the view of a read that does not use the publish state: the whole event */
export function getWholeEventView(event: Event): EventView {
  return { event, showsDraw: () => true, showsStructure: () => true, showsMatchUp: () => true };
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
  const drawDefinitions = (event.drawDefinitions ?? []).filter(({ drawId }) => showsDraw(drawId));
  const drawTypes = new Map(drawDefinitions.map(({ drawId, drawType }) => [drawId, drawType]));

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

  return { event: { ...event, drawDefinitions }, publishStatus, showsDraw, showsStructure, showsMatchUp };
}
