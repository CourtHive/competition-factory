import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { expect, it, vi } from 'vitest';
import path from 'path';
import fs from 'fs';

/**
 * A DISSOLVED DOUBLE EXIT TAKES ITS CARRIER'S SEAT BACK FROM THE NEXT ROUND (census S4, F2 run 16, COMPASS 16/14
 * seed 20586104 under `doubleExitPropagateBye: false`, shrunk from 27 steps to 9).
 *
 * `West|2|1` was a double walkover: 312fa9 carried a walkover in on side 1, and `West|1|2`'s double walkover produced
 * one on side 2. Policy off, the double exit advanced its seats structurally, and `West|3|1` held 312fa9's dp 2.
 * Re-entering `East|1|4`'s walkover as RETIRED takes 2a6fd4's exit back: they win `West|1|2` and `West|2|1` re-derives
 * to the single WALKOVER they win against 312fa9's. 312fa9 is now that matchUp's LOSER, and their dp 2 stood in
 * `West|3|1` — the withdrawal released only vacant seats of a pending exit — so 2a6fd4, sent on as forward play sends
 * them, was refused ERR_EXISTING_POSITION_ASSIGNMENT after the correction had written.
 *
 * A correction the rules accept ends where forward play ends: the same results entered directly, the corrected
 * walkover never entered. Compared over the whole draw, by coordinate.
 */

const FIXTURE = path.join(
  __dirname,
  '../../fixtures/exitPropagation/aDissolvedDoubleExitReleasesItsLoser20586104.json',
);
const { config, steps } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };

function play(schedule: any[], drawId: string, propagateRetirementAsExit = false) {
  setSubscriptions({});
  expect(prepareDraw(config, drawId, { ...POLICY_OFF, [POLICY_TYPE_SCORING]: { propagateRetirementAsExit } })).toBe(
    true,
  );
  const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  for (const step of schedule) {
    const target = matchUps().find(
      (matchUp) => coordinate(matchUp) === `${step.structureName}|${step.roundNumber}|${step.roundPosition}`,
    );
    const observed = observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
    // a divergence the differential pipeline throws is caught into `thrown`, not `error`
    expect(observed.thrown).toBeUndefined();
  }
  // read before the next draw is prepared: preparing replaces engine state
  const names = new Map(matchUps().map((matchUp) => [matchUp.matchUpId, coordinate(matchUp)]));
  return Object.fromEntries(
    matchUps().map((matchUp) => [
      coordinate(matchUp),
      {
        matchUpStatus: matchUp.matchUpStatus,
        winningSide: matchUp.winningSide,
        drawPositions: matchUp.drawPositions,
        participants: (matchUp.sides ?? []).map((side: any) => side?.participantId),
        provenance: Object.fromEntries(
          Object.entries(matchUp.sideExitProvenance ?? {}).map(([side, entry]: any) => [
            side,
            {
              ...entry,
              sourceMatchUpId: names.get(entry?.sourceMatchUpId) ?? entry?.sourceMatchUpId,
              ...(entry?.byeClaims ? { byeClaims: entry.byeClaims.map((id: string) => names.get(id) ?? id) } : {}),
            },
          ]),
        ),
      },
    ]),
  );
}

it.each([false, true])(
  're-entering East|1|4 as RETIRED matches forward play with retirement propagation %s',
  (carry) => {
    expect(config.seed).toEqual(20586104);
    const corrected = play(steps, 'dissolved-double-exit-corrected', carry);
    // The same results, with the retirement entered directly.
    const forward = play(
      [...steps.slice(0, 5), steps[8], ...steps.slice(6, 8)],
      'dissolved-double-exit-forward',
      carry,
    );

    const award = corrected['West|2|1'];
    if (carry) {
      expect(award).toMatchObject({ matchUpStatus: 'DOUBLE_WALKOVER', drawPositions: [2] });
      expect(award.winningSide).toBeUndefined();
    } else {
      expect(award).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: 2, drawPositions: [2, 4] });
    }
    expect(corrected).toEqual(forward);
  },
);

it('keeps the first time of the award through a BYE when the exit changes', () => {
  const drawId = 'relabel-through-bye';
  const first = '2026-10-25T10:00:00.000Z';
  const read = (name: string) =>
    tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps.find((m) => coordinate(m) === name)!;
  setClock(first);
  try {
    play([steps[1], steps[2], steps[8]], drawId);
    expect(read('West|1|1').matchUpStatus).toBe('BYE');
    expect(read('West|2|1')).toMatchObject({
      matchUpStatus: 'DEFAULTED',
      winningSide: 2,
      schedule: { scoredTime: first },
    });
    setClock('2026-10-25T11:00:00.000Z');
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const result = tournamentEngine.setMatchUpStatus({
      matchUpId: read('East|1|2').matchUpId,
      propagateExitStatus: true,
      outcome: steps[6].outcome,
      drawId,
    });
    expect(result.success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expect(read('West|2|1')).toMatchObject({
      matchUpStatus: 'WALKOVER',
      winningSide: 2,
      schedule: { scoredTime: first },
    });
  } finally {
    vi.restoreAllMocks();
    setClock();
  }
});

// East 1/2 and East 1/5 have both been corrected at this point.
// Enter just their standing results in a fresh draw.
it('records the player arriving from West 2/2 when the opposing walkover remains', () => {
  const corrected = play(steps.slice(0, 8), 'withdrawn-carry');
  const fresh = play([steps[0], steps[2], ...steps.slice(4, 8)], 'standing-results');
  const final = corrected['West|3|1'];
  expect(final).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: 2, drawPositions: [5] });
  expect(Object.values(final.provenance)).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: 'West|2|2', previousMatchUpStatus: 'WALKOVER' }),
  );
  expect(corrected).toStrictEqual(fresh);
});
