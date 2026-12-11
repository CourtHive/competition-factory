import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { collectionChoiceRefusal } from '@Query/matchUp/collectionChoice';
import { generateScoreString } from '@Scoring/views/generateScoreString';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { DELEGATED_OUTCOME } from '@Constants/extensionConstants';
import type { DelegatedOutcome, DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import {
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_MATCHUP,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';

type DelegatedOutcomeArgs = {
  /** stored, or in context: an inContext matchUp names its structure */
  matchUp?: MatchUp & { structureId?: string };
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  outcome: DelegatedOutcome;
  disableNotice?: boolean;
  matchUpId?: string;
  event?: Event;
};

export function setDelegatedOutcome({
  drawDefinition,
  tournamentRecord,
  disableNotice,
  matchUpId,
  outcome,
  matchUp,
  event,
}: DelegatedOutcomeArgs) {
  if (!matchUp && !drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!outcome) return { error: MISSING_VALUE, info: 'missing outcome' };
  if (!matchUp && !matchUpId) return { error: MISSING_MATCHUP };

  // a stored matchUp carries no structureId (an inContext one does): the lookup's structure names it
  let structureId = matchUp?.structureId;
  if (!matchUp) {
    // without a matchUp, the absence of either was refused above
    const givenMatchUpId = matchUpId as string;
    const result = findDrawMatchUp({
      drawDefinition: drawDefinition as DrawDefinition,
      matchUpId: givenMatchUpId,
    });
    if (result.error) return result;
    matchUp = result.matchUp;
    structureId = holdingStructureId(result.structure, givenMatchUpId);
  }

  const choice = collectionChoiceRefusal({ drawDefinition, event, matchUp });
  if (choice) return choice;

  // Accept the canonical outcome: either pre-derived per-side score strings OR a
  // `score.sets` array. Requiring callers to pre-compute scoreStringSide1/2 (as
  // this mutation historically did) forced them to round-trip the canonical
  // score into strings; `setMatchUpStatus` never demanded that.
  const score = typeof outcome === 'object' ? outcome.score : undefined;
  const hasSideStrings = !!(score?.scoreStringSide1 && score?.scoreStringSide2);
  const hasSets = Array.isArray(score?.sets);
  if (!hasSideStrings && !hasSets) {
    return { error: INVALID_VALUES };
  }

  // When only sets are supplied, derive the side strings here with the factory's
  // own generator so the stored outcome stays display-ready.
  // a copy: the outcome and its score.sets are not stored as the caller's own
  const value = makeDeepCopy(hasSideStrings ? outcome : withDerivedSideStrings(outcome, matchUp), false, true);

  const result = setFirstClassOrExtension({
    element: matchUp,
    attribute: 'delegatedOutcome',
    name: DELEGATED_OUTCOME,
    value,
  });
  if (result.error) return result;

  // A delegatedOutcome is a first-class matchUp attribute (NATIVE writeMode);
  // dispatch MODIFY_MATCHUP so downstream projections/consumers see the change
  // (and so `mutationStatus` is set, marking the record modified for persistence).
  // a missing matchUp was refused by the write above
  if (!disableNotice && matchUp) {
    modifyMatchUpNotice({
      drawDefinition,
      tournamentId: tournamentRecord?.tournamentId,
      structureId,
      eventId: event?.eventId,
      event,
      matchUp,
    });
  }

  return result;
}

/**
 * The structureId an inContext matchUp carries: a round robin group's matchUp, and a TEAM line of one (named as its
 * dual), names its group; any other matchUp names the structure the lookup found it in.
 */
function holdingStructureId(structure: Structure | undefined, matchUpId: string): string | undefined {
  const group = structuresOf(structure)?.find((group) =>
    matchUpsOf(group)?.some(
      (matchUp) => matchUp.matchUpId === matchUpId || matchUp.tieMatchUps?.some((line) => line.matchUpId === matchUpId),
    ),
  );
  return (group ?? structure)?.structureId;
}

function withDerivedSideStrings(outcome: DelegatedOutcome, matchUp?: MatchUp) {
  const params = {
    sets: outcome.score.sets,
    winningSide: outcome.winningSide,
    matchUpStatus: outcome.matchUpStatus,
    matchUpFormat: outcome.matchUpFormat ?? matchUp?.matchUpFormat,
    // each side's string reads from that side's perspective, whoever won (winner-first would print the
    // winner's score on both sides when side two wins)
    winnerFirst: false,
  };
  const side1 = generateScoreString(params);
  const side2 = generateScoreString({ ...params, reversed: true });
  return {
    ...outcome,
    score: {
      ...outcome.score,
      scoreStringSide1: typeof side1 === 'string' ? side1 : '',
      scoreStringSide2: typeof side2 === 'string' ? side2 : '',
    },
  };
}
