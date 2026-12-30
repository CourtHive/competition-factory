// constants and types
import { BYE, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

type PotentialPair = NonNullable<HydratedMatchUp['potentialParticipants']>[number];

const QUALIFIER = 'qualifier';
const keyOf = (ids: (string | undefined)[]) => ids.filter(Boolean).join('|');

/** who a pair of potential participants is: its participantIds, a qualifier placeholder counted as one */
const pairKey = (pair: PotentialPair) =>
  keyOf(pair.map((potential) => potential?.participantId ?? (potential?.qualifier ? QUALIFIER : undefined)));

/** the pair a matchUp sends on while it is undecided, as it is written on the matchUps its players may reach */
function pairSentOn({ matchUpStatus, winningSide, sides }: HydratedMatchUp): string {
  const decided = !!winningSide || (!!matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus));
  if (decided || matchUpStatus === BYE) return '';
  return keyOf(
    (sides ?? []).map(
      (side) => side?.participant?.participantId ?? side?.participantId ?? (side?.qualifier ? QUALIFIER : undefined),
    ),
  );
}

/**
 * The matchUps a published view shows, with nothing of those it does not. Next matchUps are worked out over every
 * matchUp of a draw, so a matchUp that is shown may carry what a matchUp that is not shown gave it:
 *
 * - `winnerTo` / `loserTo`: where and when the next matchUp is played, when that matchUp is not shown;
 * - `potentialParticipants`: the pair of an undecided matchUp that is not shown, who may come from it;
 * - `schedule.scheduleConflict`: the id of a matchUp that is not shown, played too soon before this one;
 * - `sidesTo`: the next round of each side, named although no matchUp of that round is shown, or carrying the
 *   stored schedule of a matchUp whose time, court and venue the view withholds.
 *
 * Each is removed. The stored `winnerMatchUpId` / `loserMatchUpId` are kept, as the published draw keeps them.
 */
export function withholdUnshownNextMatchUps({
  matchUps,
  shows,
}: {
  matchUps: HydratedMatchUp[];
  shows: (matchUp: HydratedMatchUp) => boolean;
}): HydratedMatchUp[] {
  const shown = matchUps.filter(shows);
  withholdNextRounds(shown);
  if (shown.length === matchUps.length) return shown;

  const shownById = new Map(shown.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const unshown = matchUps.filter(({ matchUpId }) => !shownById.has(matchUpId));
  const unshownIds = new Set(unshown.map(({ matchUpId }) => matchUpId));

  for (const matchUp of unshown) {
    const sentOn = pairSentOn(matchUp);
    if (!sentOn) continue;
    for (const targetId of new Set([matchUp.winnerTo?.matchUpId, matchUp.loserTo?.matchUpId])) {
      const target = targetId ? shownById.get(targetId) : undefined;
      const pairs = target?.potentialParticipants;
      const index = pairs?.findIndex((pair) => pairKey(pair) === sentOn) ?? -1;
      if (!target || !pairs || index < 0) continue;
      pairs.splice(index, 1);
      if (!pairs.length) delete target.potentialParticipants;
    }
  }

  for (const matchUp of shown) {
    if (matchUp.winnerTo && unshownIds.has(matchUp.winnerTo.matchUpId)) delete matchUp.winnerTo;
    if (matchUp.loserTo && unshownIds.has(matchUp.loserTo.matchUpId)) delete matchUp.loserTo;
    // a next matchUp may carry its own copy of the schedule
    for (const schedule of [matchUp.schedule, matchUp.winnerTo?.schedule, matchUp.loserTo?.schedule]) {
      if (schedule?.scheduleConflict && unshownIds.has(schedule.scheduleConflict)) delete schedule.scheduleConflict;
    }
  }

  return shown;
}

/**
 * `sidesTo` names the next round of each side of a matchUp, with the schedule of the matchUp played there as it is
 * stored. It is given only when a matchUp of that round is shown, and its schedule holds only what that matchUp's
 * own schedule shows: an embargoed round keeps its date and loses its time, court and venue here as it does there.
 */
function withholdNextRounds(shown: HydratedMatchUp[]) {
  const roundKey = (structureId?: string, roundNumber?: number) => `${structureId}|${roundNumber}`;
  const shownRounds = new Set(shown.map(({ structureId, roundNumber }) => roundKey(structureId, roundNumber)));
  const shownById = new Map(shown.map((matchUp) => [matchUp.matchUpId, matchUp]));

  for (const matchUp of shown) {
    if (!matchUp.sidesTo) continue;
    if (!shownRounds.has(roundKey(matchUp.structureId, (matchUp.roundNumber ?? 0) + 1))) {
      delete matchUp.sidesTo;
      continue;
    }
    for (const sideTo of matchUp.sidesTo) {
      if (!sideTo.schedule) continue;
      const shownSchedule = (sideTo.matchUpId && shownById.get(sideTo.matchUpId)?.schedule) || {};
      const withheld = Object.keys(sideTo.schedule).filter((key) => !(key in shownSchedule));
      if (!withheld.length) continue;
      sideTo.schedule = Object.fromEntries(Object.entries(sideTo.schedule).filter(([key]) => key in shownSchedule));
    }
  }
}
