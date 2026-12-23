import { normalizeDrawPositions } from '@Mutate/matchUps/drawPositions/normalizeDrawPositions';
import { getDrawPositionSideNumber } from '@Query/matchUps/getDrawPositionSides';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';

// constants and types
import { TEAM } from '@Constants/matchUpTypes';
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';

const positionKeys = new Set(['sideNumber', 'drawPosition', 'displaySideNumber']);

type SetMatchUpDrawPositionsArgs = {
  drawPositions: (number | undefined)[];
  drawDefinition?: DrawDefinition;
  /** false where the caller assigns `winningSide` itself, from the side the arrival takes (the arrival path) */
  rekeyWinningSide?: boolean;
  structureId?: string;
  matchUp: MatchUp;
};

/**
 * THE ONE WRITER OF A MATCHUP'S `drawPositions`, AND WHAT IT CARRIES WITH IT.
 *
 * A lone position sits on its BRACKET side; two positions sort ASCENDING. In every paired round of a feed-in
 * structure those disagree, so the participant already in a matchUp changes side when the other seat fills or
 * empties (`draw-positions.md` § 2).
 * Everything a matchUp records BY SIDE must change side with them, or it goes on naming a side that now holds the
 * other participant:
 *
 *  - `sideExitProvenance`: which side an exit arrived at, and from where;
 *  - `sideStatusCodes`: the reason code a side's exit carries (the badge beside the participant);
 *  - a TEAM matchUp's stored `sides`, each holding its team's line-up, which leaves when the team does;
 *  - `winningSide`, except where the caller assigns it itself.
 *
 * `winningSide` was the only one re-keyed, on arrival. The census found the rest stale eight times in 1,800 seeds,
 * six of them wrong in effect: a relabel at the exit's source did not reach the carry, and a re-score to a played
 * win did not withdraw it (`sideFactsFollowTheSeat.test.ts`).
 *
 * The persistent occupant is the one position present both before and after. Its side is read STRUCTURALLY at each
 * state (`getDrawPositionSideNumber`): by index when both positions are present, through the round profile when it
 * is alone. Hydrated `sides` are withheld from that read, because they describe the state being replaced.
 */
export function setMatchUpDrawPositions(args: SetMatchUpDrawPositionsArgs) {
  const { sideChanged } = rekeySideFacts(args);
  args.matchUp.drawPositions = normalizeDrawPositions(args.drawPositions);
  return { sideChanged };
}

/**
 * The re-keying half alone, for a writer that must swap the side facts BEFORE its own logic reads them and writes
 * `drawPositions` later (the arrival, which rebuilds the exit's codes for the side the arrival takes).
 */
export function rekeySideFacts({
  rekeyWinningSide = true,
  drawDefinition,
  drawPositions,
  structureId,
  matchUp,
}: SetMatchUpDrawPositionsArgs) {
  const before: (number | undefined)[] = matchUp.drawPositions ?? [];
  const after = normalizeDrawPositions(drawPositions);
  const sideChanged = occupantChangesSide({ matchUp, before, after, drawDefinition, structureId });
  // read while the position is still held, and before the sides are swapped
  releaseDepartedLineUps({ matchUp, before, after, drawDefinition, structureId });
  if (sideChanged) swapSideFacts(matchUp, rekeyWinningSide);
  // A later dual starts without sides. Once its last team leaves, the numbers
  // added for those positions describe nobody. Never remove line-ups or other side data.
  if (
    matchUp.matchUpType === TEAM &&
    before.length &&
    !after.length &&
    (matchUp.roundNumber ?? 0) > 1 &&
    matchUp.sides?.every((side) => Object.keys(side).every((key) => positionKeys.has(key)))
  )
    delete matchUp.sides;
  return { sideChanged };
}

/**
 * Whether writing `drawPositions` will move the participant already here to the other side: a writer that records a
 * side fact BEFORE the positions are written must key it in the frame the record is still in, so that the re-keying
 * which follows carries it to the seat it names.
 */
export function arrivalMovesOccupant({
  drawDefinition,
  drawPositions,
  structureId,
  matchUp,
}: SetMatchUpDrawPositionsArgs): boolean {
  const before: (number | undefined)[] = matchUp.drawPositions ?? [];
  return occupantChangesSide({
    matchUp,
    before,
    after: normalizeDrawPositions(drawPositions),
    drawDefinition,
    structureId,
  });
}

function occupantChangesSide({
  matchUp,
  before,
  after,
  drawDefinition,
  structureId,
}: Omit<SetMatchUpDrawPositionsArgs, 'drawPositions'> & { before: (number | undefined)[]; after: number[] }): boolean {
  if (!drawDefinition || !structureId) return false;
  const held = (positions: (number | undefined)[]) => positions.filter((position): position is number => !!position);
  const present = new Set(held(after));
  const stayed = held(before).filter((position) => present.has(position));
  // nobody stayed, or nobody left and nobody arrived: no participant can have moved. One position written in place of
  // another leaves the count as it was, and can still move the participant who stayed: [2, 5] written [5, 9]
  if (stayed.length !== 1 || (held(before).length === 1 && held(after).length === 1)) return false;

  const [drawPosition] = stayed;
  const sideAt = (drawPositions: (number | undefined)[], asGiven?: boolean) =>
    getDrawPositionSideNumber({
      matchUp: { ...matchUp, sides: undefined, drawPositions },
      drawDefinition,
      drawPosition,
      structureId,
      asGiven,
    });
  const sideBefore = sideAt(before);
  // ...and the state being written is read AS written: the round profile is built from the structure's matchUps, where
  // this one still holds the position that is leaving (census run-17 F2 20751564, `aSeatThatEmptiesReadsItsOwnSide`)
  const sideAfter = sideAt(after, true);
  return !!sideBefore && !!sideAfter && sideBefore !== sideAfter;
}

/** A team's line-up leaves with its position: left on the side, it would name the departed team's players for the next */
function releaseDepartedLineUps({
  drawDefinition,
  structureId,
  matchUp,
  before,
  after,
}: Omit<SetMatchUpDrawPositionsArgs, 'drawPositions'> & { before: (number | undefined)[]; after: number[] }) {
  if (!drawDefinition || !structureId || !matchUp.sides?.some((side) => side.lineUp)) return;
  for (const drawPosition of before) {
    if (!drawPosition || after.includes(drawPosition)) continue;
    const sideNumber = getDrawPositionSideNumber({
      matchUp: { ...matchUp, sides: undefined },
      drawDefinition,
      drawPosition,
      structureId,
    });
    const side = sideNumber ? matchUp.sides.find((candidate) => candidate.sideNumber === sideNumber) : undefined;
    if (side?.lineUp) delete side.lineUp;
  }
}

// a side that names no sideNumber is left as it is: it is not side 2, and swapping must not make it side 1
const otherSide = (sideNumber?: number) => (sideNumber === 1 || sideNumber === 2 ? 3 - sideNumber : sideNumber);

const swapKeys = (record?: Record<string | number, any>, keepNamedKeys = false) => {
  if (!record) return record;
  const swapped: typeof record = {};
  for (const [key, value] of Object.entries(record)) {
    if (keepNamedKeys && key !== '1' && key !== '2') {
      swapped[key] = value;
      continue;
    }
    const other = otherSide(Number(key)) as number;
    swapped[other] = value?.sideNumber ? { ...value, sideNumber: other } : value;
  }
  return swapped;
};

export function swapSideFacts(matchUp: MatchUp, rekeyWinningSide: boolean) {
  if (hasPositionalReceipts(matchUp)) matchUp.sideExitProvenance = swapKeys(matchUp.sideExitProvenance, true);
  if (matchUp.sideStatusCodes) matchUp.sideStatusCodes = swapKeys(matchUp.sideStatusCodes);
  if (matchUp.sides?.some((side) => side.lineUp)) {
    const renumbered = matchUp.sides.map((side) => ({ ...side, sideNumber: otherSide(side.sideNumber) }));
    matchUp.sides = renumbered.sort((a, b) => (a.sideNumber ?? 0) - (b.sideNumber ?? 0));
  }
  if (rekeyWinningSide && (matchUp.winningSide === 1 || matchUp.winningSide === 2)) {
    matchUp.winningSide = 3 - matchUp.winningSide;
  }
}
