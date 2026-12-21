import { compareCrossing } from '@Tests/testHarness/outcome/compareCrossing';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * A loser fed across a link to a matchUp where a carried WALKOVER or DEFAULTED waits is awarded it, and the exit's own
 * loser then crosses the next link, carrying the exit on (`planWinnerArrivals`). The old writer reserves that seat with
 * a BYE as the award is made, which advances the position opposite and reaches the seat the landing's own loser link
 * feeds, and its forward settle takes each back out before placing the loser.
 *
 * Check the stored decisions, result notices and the fold count, including
 * when a further link takes a loser into another structure.
 */
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'forward-loser';
const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const RESULTS: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  ['a RETIRED', retired],
];

const firstRound = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .filter((matchUp: any) => matchUp.stageSequence === 1 && matchUp.roundNumber === 1)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition)
    .slice(0, 2);

function compare(drawType: string, drawSize: number) {
  let planned = 0;
  for (const exit of [WALKOVER, DEFAULTED])
    for (const first of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400102,
        setState: true,
      });
      const pair = firstRound();
      // the exit's loser carries it across the link, where it waits for the other feeder's loser
      const entered = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: exit, winningSide: 2 },
        matchUpId: pair[first].matchUpId,
        propagateExitStatus: true,
        drawId,
      });
      expect(entered.success).toEqual(true);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [label, outcome] of RESULTS)
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - first].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${exit}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            const { recorded, folds } = compareCrossing({ prepared, params }, context);
            if (recorded) {
              planned += 1;
              expect(folds, context).toBe(1);
            }
          }
    }
  return planned;
}

it.each([
  [COMPASS, 16],
  [COMPASS, 32],
  [OLYMPIC, 16],
])("%s of %s: the awarded exit's loser crosses every linked structure", (drawType, drawSize) => {
  expect(compare(drawType, drawSize)).toBe(48);
});
