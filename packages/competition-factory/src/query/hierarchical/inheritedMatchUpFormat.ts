import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { choiceMatchUpType } from '@Helpers/matchUpTypeOptions';

// constants and types
import type { CollectionDefinition, DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/matchUpTypes';

type Inheritance = {
  /** a TEAM line's collection, from the tieFormat it plays under */
  collectionDefinition?: CollectionDefinition;
  drawDefinition?: Pick<DrawDefinition, 'matchUpFormat' | 'matchUpType'>;
  structure?: Pick<Structure, 'matchUpFormat' | 'matchUpType'>;
  matchUp: Pick<MatchUp, 'collectionId' | 'matchUpFormat' | 'matchUpType'>;
  event?: Pick<Event, 'matchUpFormat' | 'eventType'>;
};

/**
 * THE FORMAT A MATCHUP PLAYS UNDER, read from where it is stored: its own, then its structure's, its draw's, its
 * event's. A TEAM line starts from its collection's and not its own. Nothing is hydrated to answer it; a matchUp in
 * context is given this same answer.
 */
export function inheritedMatchUpFormat({
  collectionDefinition,
  drawDefinition,
  structure,
  matchUp,
  event,
}: Inheritance): string | undefined {
  const own = matchUp.collectionId ? collectionDefinition?.matchUpFormat : matchUp.matchUpFormat;
  return own ?? structure?.matchUpFormat ?? drawDefinition?.matchUpFormat ?? event?.matchUpFormat;
}

/**
 * The type a matchUp is played as, read the same way: its own, its collection's, its structure's, its draw's, then
 * its event's unless that is TEAM. A line whose collection still offers a choice of type has none yet.
 */
export function inheritedMatchUpType({ collectionDefinition, drawDefinition, structure, matchUp, event }: Inheritance) {
  return choiceMatchUpType(
    collectionDefinition,
    matchUp.matchUpType ||
      collectionDefinition?.matchUpType ||
      structure?.matchUpType ||
      drawDefinition?.matchUpType ||
      (isMatchUpEventType(TEAM)(event?.eventType) ? undefined : event?.eventType),
  );
}
