import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { findStructure } from '@Acquire/findStructure';
import { holdsReasons } from '../reasons';
import { scoreless } from './planShared';

// constants and types
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

type AwardView = Pick<OutcomeView, 'drawDefinition' | 'inContextDrawMatchUps' | 'retainedReceiptKey' | 'isTeam'>;
type Withdrawal = {
  ops: OutcomeOp[];
  /** Only this winner continued. A linked structure has its own draw positions. */
  onward?: { matchUpId: string; participantId: string; drawPosition: number; linked: boolean };
};

function stored(drawDefinition: DrawDefinition, entry: HydratedMatchUp) {
  const { structure } = findStructure({ drawDefinition, structureId: entry.structureId });
  const raw = matchUpsOf(structure)?.find((m) => m.matchUpId === entry.matchUpId);
  if (!raw?.matchUpStatus || raw.matchUpStatus !== entry.matchUpStatus || raw.winningSide !== entry.winningSide) return;
  if (raw.winnerMatchUpId !== entry.winnerMatchUpId || raw.loserMatchUpId !== entry.loserMatchUpId) return;
  return raw;
}

/**
 * Take back one incoming winner from a walkover or default that still stands. The caller supplies the
 * withdrawn origins. A missing edge in a saved draw is not evidence that the winner stopped here.
 * Keep the independent feeder's receipt under its stored key, and never reset the award or its loser link.
 * The caller must account for the returned onward seat before admitting any of these writes.
 */
export function retractStandingAward(
  view: AwardView,
  fromId: string,
  atId: string,
  withdrawn: ReadonlySet<string>,
  awardedPosition?: number,
): Withdrawal | undefined {
  const { drawDefinition, inContextDrawMatchUps: matches } = view;
  if (view.isTeam || !drawDefinition || !matches || !withdrawn.has(fromId) || withdrawn.has(atId)) return;
  const from = matches.find((m) => m.matchUpId === fromId);
  const at = matches.find((m) => m.matchUpId === atId);
  if (!from || !at || !from.winningSide || from.winnerMatchUpId !== atId || from.structureId !== at.structureId) return;
  if (!from.roundNumber || at.roundNumber !== from.roundNumber + 1) return;
  if (at.matchUpStatus !== WALKOVER && at.matchUpStatus !== DEFAULTED) return;
  if (!at.winningSide || !scoreless(at) || holdsReasons(at)) return;
  const source = stored(drawDefinition, from);
  const award = stored(drawDefinition, at);
  if (!source || !award?.schedule?.scoredTime || award.tieMatchUps?.length) return;

  const winner = from.sides?.find((s) => s.sideNumber === from.winningSide);
  const seat = at.sides?.find((s) => s.sideNumber === at.winningSide);
  const position = seat?.drawPosition;
  const participantId = seat?.participantId;
  if (!position || winner?.drawPosition !== position || winner.participantId !== participantId) return;
  // Only the place already proved by the paired feeder can stand for a missing name.
  if (!participantId && position !== awardedPosition) return;
  if (!source.drawPositions?.includes(position) || !award.drawPositions?.includes(position)) return;

  const keptSide = 3 - at.winningSide;
  const key = view.retainedReceiptKey?.(at, keptSide);
  const kept = key && award.sideExitProvenance?.[key];
  if (!key?.startsWith('["') || !kept || !kept.sourceMatchUpId || withdrawn.has(kept.sourceMatchUpId)) return;
  if (kept.sourceMatchUpId === atId || carriedExitStatus(kept) !== at.matchUpStatus) return;
  const origin = matches.find((m) => m.matchUpId === kept.sourceMatchUpId);
  if (!origin || !stored(drawDefinition, origin) || origin.matchUpStatus !== kept.previousMatchUpStatus) return;
  const winnerFeed = origin.winnerMatchUpId === atId;
  const loserFeed = origin.loserMatchUpId === atId;
  if (winnerFeed === loserFeed) return;
  if (key !== feederReceiptKey(winnerFeed ? 'winner' : 'loser', origin.structureId, origin.matchUpId)) return;
  // A second receipt can only be the arrival being withdrawn. Never discard another exit.
  const arrivalKey = feederReceiptKey('winner', from.structureId, fromId);
  if (key === arrivalKey) return;
  for (const [other, entry] of Object.entries(award.sideExitProvenance ?? {})) {
    if (other === key) continue;
    if (
      other !== arrivalKey ||
      entry.sourceMatchUpId !== fromId ||
      entry.matchUpStatus ||
      entry.previousMatchUpStatus !== from.matchUpStatus
    )
      return;
  }

  const onward = continuedWinner(drawDefinition, matches, at, position, participantId);
  if (onward === false) return;
  const ops: OutcomeOp[] = [
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: atId,
      drawPositions: award.drawPositions.filter((p) => p !== position),
      removedDrawPosition: position,
      withdrawsPendingAward: true,
      announcesContext: false,
    },
    { op: 'setSideExitProvenance', matchUpId: atId, provenance: { [key]: kept } },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: atId },
  ];
  return onward ? { ops, onward } : { ops };
}

/** A proven stop returns undefined. False means a broken or ambiguous path. */
function continuedWinner(
  drawDefinition: DrawDefinition,
  matches: HydratedMatchUp[],
  at: HydratedMatchUp,
  position: number,
  participantId?: string,
): Withdrawal['onward'] | false {
  const links =
    drawDefinition.links?.filter(
      (l) =>
        l.linkType === WINNER && l.source.structureId === at.structureId && l.source.roundNumber === at.roundNumber,
    ) ?? [];
  if (links.length > 1) return false;
  const [link] = links;
  if (!at.winnerMatchUpId) {
    const later = matches.some((m) => m.structureId === at.structureId && (m.roundNumber ?? 0) > (at.roundNumber ?? 0));
    return link || later ? false : undefined;
  }
  // Following an onward seat still requires a player.
  if (!participantId) return false;
  const next = matches.find((m) => m.matchUpId === at.winnerMatchUpId);
  if (!next || next === at) return false;
  const raw = stored(drawDefinition, next);
  if (!raw) return false;
  const linked = next.structureId !== at.structureId;
  if (linked) {
    if (!link || link.target.structureId !== next.structureId || link.target.roundNumber !== next.roundNumber)
      return false;
  } else if (link || !at.roundNumber || next.roundNumber !== at.roundNumber + 1) return false;

  const seats = next.sides?.filter((s) => s.participantId === participantId) ?? [];
  if (!seats.length) return false;
  const drawPosition = seats[0].drawPosition;
  if (seats.length !== 1 || !drawPosition || !raw.drawPositions?.includes(drawPosition)) return false;
  if (!linked && position !== drawPosition) return false;
  return { matchUpId: next.matchUpId, participantId, drawPosition, linked };
}
