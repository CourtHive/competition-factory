import { indexedRound, indexedStructure, type TargetIndex } from '@Query/matchUp/targetIndex';
import { winnerFeedWidth } from '@Helpers/drawTopology/winnerFeedWidth';
import { traversesByRound } from '@Helpers/drawTopology/linkTraversal';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';

// constants and types
import { DRAW, FIRST_MATCHUP, LOSER, ROUND_OUTCOME, WINNER } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, DrawLink, MatchUp } from '@Types/tournamentTypes';
import { INVALID_STRUCTURE } from '@Constants/errorConditionConstants';
import type { GoesToMap } from '@Query/matchUps/addGoesTo';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView } from './types';

type Read = {
  drawDefinition: DrawDefinition;
  targetIndex: TargetIndex;
  stored: Map<string, MatchUp>;
  goesTo: GoesToMap;
};

function uniquePosition(index: TargetIndex, match: HydratedMatchUp) {
  const { structureId, roundNumber, roundPosition } = match;
  const round = indexedRound(index, structureId, roundNumber);
  return !!roundPosition && !round.some((other) => other !== match && other.roundPosition === roundPosition);
}

/** A DRAW link reserves places for a later placement. A fixed feed must identify one receiver in the named round. */
function agrees(link: DrawLink | undefined, receiver?: HydratedMatchUp) {
  if (!link || link.target.feedProfile === DRAW) return true;
  return (
    !!receiver && receiver.structureId === link.target.structureId && receiver.roundNumber === link.target.roundNumber
  );
}

function directedLinks(drawDefinition: DrawDefinition, { structureId, roundNumber }: HydratedMatchUp) {
  const links = (drawDefinition.links ?? []).filter(
    (link) =>
      traversesByRound(link, drawDefinition) &&
      link.source.structureId === structureId &&
      link.source.roundNumber === roundNumber,
  );
  const winners = links.filter((link) => link.linkType === WINNER && !link.linkCondition);
  const losers = links.filter((link) => link.linkType === LOSER && !link.linkCondition);
  const conditional = links.filter((link) => link.linkType === LOSER && link.linkCondition === FIRST_MATCHUP);
  if (winners.length > 1 || losers.length > 1 || conditional.length > 1) return;
  return { winner: winners[0], loser: losers[0] ?? conditional[0] };
}

function uncertainFeed(read: Read, source: HydratedMatchUp) {
  const { drawDefinition, targetIndex, stored, goesTo } = read;
  const { structureId, roundNumber, matchUpId } = source;
  const { structure } = indexedStructure({ drawDefinition, structureId, targetIndex });
  if (!structure) return 'Missing source structure';
  if (structure.finishingPosition !== ROUND_OUTCOME || isAdHoc({ structure })) return;
  const links = directedLinks(drawDefinition, source);
  if (!links) return 'Several links direct the same result';
  const original = stored.get(matchUpId);
  const winnerId = goesTo.winnerMatchUpIds[matchUpId];
  const loserId = goesTo.loserMatchUpIds[matchUpId];
  if (original?.winnerMatchUpId && original.winnerMatchUpId !== winnerId)
    return 'Winner target conflicts with the draw';
  if (original?.loserMatchUpId && original.loserMatchUpId !== loserId) return 'Loser target conflicts with the draw';
  const winner = targetIndex.byMatchUpId.get(winnerId);
  const loser = targetIndex.byMatchUpId.get(loserId);
  if (!agrees(links.winner, winner)) return 'Winner link has no unique receiver';
  if (!agrees(links.loser, loser)) return 'Loser link has no unique receiver';
  if (!winner && !links.winner) {
    const current = indexedRound(targetIndex, structureId, roundNumber);
    const next = indexedRound(targetIndex, structureId, (roundNumber ?? 0) + 1);
    if (winnerFeedWidth(current.length, next.length)) return 'Cannot identify the next round match';
  }
  if ((winner || loser) && !uniquePosition(targetIndex, source)) return 'Cannot identify the feeder position';
  if (winner && !uniquePosition(targetIndex, winner)) return 'Ambiguous winner position';
  if (loser && !uniquePosition(targetIndex, loser)) return 'Ambiguous loser position';
  return undefined;
}

/** The index selects the first match at a position. Before accepting a derived edge, prove that the
 * position names only one match. Follow only the paths that can be reached from this result. */
export function unreadableFeed(
  sourceId: string,
  drawDefinition: DrawDefinition,
  targetIndex: TargetIndex,
  matches: MatchUp[],
  goesTo: GoesToMap,
): OutcomeView['unreadableLink'] {
  const stored = new Map(matches.map((match) => [match.matchUpId, match]));
  const read = { drawDefinition, targetIndex, stored, goesTo };
  const pending = new Set([sourceId]);
  for (const matchUpId of pending) {
    const source = targetIndex.byMatchUpId.get(matchUpId);
    const info = source ? uncertainFeed(read, source) : 'Missing match at the receiving position';
    if (info) return { error: INVALID_STRUCTURE, info, context: { matchUpId } };
    const winner = goesTo.winnerMatchUpIds[matchUpId];
    const loser = goesTo.loserMatchUpIds[matchUpId];
    if (winner) pending.add(winner);
    if (loser) pending.add(loser);
  }
  return undefined;
}
