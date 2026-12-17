import type { MatchUp, Side, TeamCompetitor } from '@Types/tournamentTypes';

// An assignment updates an existing numbered side in place. On first assignment both side
// objects are numbered. A team with no line-up leaves the side without the key.
export function commitAssignedLineUp(matchUp: MatchUp, sideNumber: number | undefined, lineUp?: TeamCompetitor[]) {
  if (sideNumber && matchUp.sides?.some((side) => side.sideNumber === sideNumber)) {
    for (const side of matchUp.sides) if (side.sideNumber === sideNumber) setLineUp(side, lineUp);
    return;
  }
  matchUp.sides = [1, 2].map((number) => ({
    ...(matchUp.sides?.find((each) => each.sideNumber === number) ?? {}),
    sideNumber: number,
  }));
  const target = matchUp.sides.find((side) => side.sideNumber === sideNumber);
  if (target) setLineUp(target, lineUp);
}

function setLineUp(side: Side, lineUp?: TeamCompetitor[]) {
  if (lineUp) side.lineUp = lineUp;
  else delete side.lineUp;
}
