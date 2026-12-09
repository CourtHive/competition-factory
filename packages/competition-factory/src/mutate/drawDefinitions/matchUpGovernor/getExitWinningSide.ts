import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';

type ExitWinningSideArgs = {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawPosition?: number;
  matchUpId: string;
};

export function getExitWinningSide({ inContextDrawMatchUps, drawPosition, matchUpId }: ExitWinningSideArgs) {
  // determine which sideNumber { drawPosition } will be and assign winningSide
  // NOTE: at present this is dependent on presence of .winnerMatchUpId and .loserMatchUpId

  const matchUp = inContextDrawMatchUps.find((matchUp: HydratedMatchUp) => matchUp.matchUpId === matchUpId);
  // an unknown target has no sides to name
  if (!matchUp) return undefined;

  const sourceMatchUps = orderedFeeders(
    inContextDrawMatchUps.filter(
      ({ winnerMatchUpId, loserMatchUpId }: HydratedMatchUp) =>
        loserMatchUpId === matchUpId || winnerMatchUpId === matchUpId,
    ),
    matchUp.structureId,
  );

  // A BYE draw position can never be the winning side. Callers currently strip
  // BYE positions before calling, so this guard is a no-op for them today — it
  // exists so a future caller that forgets to filter cannot resurrect the
  // "advance the empty/BYE side" bug class (see the progressExitStatus
  // single-participant fix).
  const targetSide = matchUp.sides?.find((side: HydratedSide) => side.drawPosition === drawPosition);
  if (targetSide?.bye) return undefined;

  const feedRound = matchUp.feedRound;

  // On a fed round the matchUp's OWN derived sides are the authority on which side a drawPosition
  // occupies. `feedRound => 1` is a topology proxy for that fact: it holds while the position being
  // advanced is the one that arrived over the feed link, and fails when the position arrived from
  // the previous round of the SAME structure. Measured across the 600-cell exit-propagation matrix,
  // the proxy is consulted 47 times and disagrees with the derived side 4 times — every one of them
  // the DOUBLE_ELIMINATION Main final, where the undefeated main-bracket winner sits on side 2 and
  // the empty fed slot is side 1, so the proxy handed the walkover to a side holding nobody.
  // The proxy is kept as a fallback for a matchUp whose sides do not yet carry the drawPosition.
  if (feedRound) return targetSide?.sideNumber ?? 1;
  if (!sourceMatchUps) return undefined;

  // A drawPosition is a number in ONE structure, and `winnerMatchUpId`/`loserMatchUpId` point across
  // links. A feeder in the SAME structure is matched by number; one in ANOTHER structure holds its own
  // numbering, so it is matched by the participant now occupying the position. Matched by number, a
  // COMPASS West r1p1 fed by East r1p1 and r1p2 placed West 2 on side 1 because East r1p1 "contains 2".
  const participantId = targetSide?.participantId;
  return sourceMatchUps.reduce((sideNumber: number | undefined, sourceMatchUp: HydratedMatchUp, index: number) => {
    const fedFromHere =
      sourceMatchUp.structureId === matchUp.structureId
        ? // a matchUp's drawPositions can hold a slot nobody has reached, and an absent drawPosition is compared with it
          (sourceMatchUp.drawPositions as (number | undefined)[] | undefined)?.includes(drawPosition)
        : !!participantId && sourceMatchUp.sides?.some((side) => side.participantId === participantId);
    return fedFromHere ? index + 1 : sideNumber;
  }, undefined);
}

/**
 * Feeders in side order: by roundPosition. Without one on every feeder, feeders in the target's own structure
 * follow their drawPositions (bracket order); feeders from another structure have no order to read, and the
 * side is not named (`undefined`) rather than taken from the order the list happens to arrive in.
 */
function orderedFeeders(feeders: HydratedMatchUp[], structureId?: string): HydratedMatchUp[] | undefined {
  if (feeders.length < 2) return feeders;
  const byNumber = (a?: number, b?: number) => (a ?? 0) - (b ?? 0);
  if (feeders.every(({ roundPosition }) => typeof roundPosition === 'number'))
    return [...feeders].sort((a, b) => byNumber(a.roundPosition, b.roundPosition));
  const lowestPosition = (feeder: HydratedMatchUp) => Math.min(...(feeder.drawPositions ?? []).filter(Boolean));
  const positioned = feeders.every(
    (feeder) => feeder.structureId === structureId && Number.isFinite(lowestPosition(feeder)),
  );
  if (!positioned) return undefined;
  return [...feeders].sort((a, b) => lowestPosition(a) - lowestPosition(b));
}
