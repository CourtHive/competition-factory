import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { CURTIS_CONSOLATION, MAIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';

const drawId = 'repeated-winner';
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
const enter = (roundNumber: number, roundPosition: number, outcome: MatchUpOutcome) =>
  expect(
    engine.setMatchUpStatus({ matchUpId: main(roundNumber, roundPosition).matchUpId, outcome, drawId }).success,
  ).toBe(true);

const won = { winningSide: 1 };
const results: Record<string, MatchUpOutcome> = {
  'a win': won,
  'a walkover': { matchUpStatus: WALKOVER, winningSide: 1 },
  'a default': { matchUpStatus: DEFAULTED, winningSide: 1 },
  'a retirement': { matchUpStatus: RETIRED, winningSide: 1 },
};

/** the winner is awarded the semi-final by one double exit and the final by another */
function finalAfter(drawType: DrawTypeUnion, entered: MatchUpOutcome[], exitFirst: boolean) {
  mocks.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawType, drawId }], nonRandom: 1, setState: true });
  enter(1, 1, { matchUpStatus: DOUBLE_WALKOVER });
  enter(1, 3, won);
  enter(1, 4, won);
  const [first, ...again] = entered;
  if (exitFirst) enter(2, 2, { matchUpStatus: DOUBLE_DEFAULT });
  enter(1, 2, first);
  if (!exitFirst) enter(2, 2, { matchUpStatus: DOUBLE_DEFAULT });
  for (const outcome of again) enter(1, 2, outcome);
  const { matchUpStatus, winningSide, drawPositions, sideExitProvenance } = main(3, 1);
  return { matchUpStatus, winningSide, drawPositions, sideExitProvenance };
}

const pairs = Object.keys(results).flatMap((from) =>
  Object.keys(results)
    .filter((to) => to !== from)
    .map((to) => [from, to]),
);

it.each(
  [SINGLE_ELIMINATION, CURTIS_CONSOLATION].flatMap((drawType) =>
    pairs.map(([from, to]) => [drawType, from, to] as [DrawTypeUnion, string, string]),
  ),
)('%s: %s entered again as %s leaves the final as a new draw has it', (drawType, from, to) => {
  const fresh = finalAfter(drawType, [results[to]], false);
  expect(Object.keys(defined(fresh.sideExitProvenance))).toHaveLength(2);
  expect(finalAfter(drawType, [results[to]], true)).toEqual(fresh);
  expect(finalAfter(drawType, [results[from], results[to]], false)).toEqual(fresh);
  expect(finalAfter(drawType, [results[from], results[to]], true)).toEqual(fresh);
});
