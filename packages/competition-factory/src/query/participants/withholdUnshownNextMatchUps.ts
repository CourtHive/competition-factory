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
 * - `schedule.scheduleConflict`: the id of a matchUp that is not shown, played too soon before this one.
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
    const conflict = matchUp.schedule?.scheduleConflict;
    if (conflict && unshownIds.has(conflict)) delete matchUp.schedule?.scheduleConflict;
  }

  return shown;
}
