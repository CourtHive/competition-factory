import { observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import path from 'path';
import fs from 'fs';

/**
 * TWO FIRST ENTRIES LEAVE THE SAME DRAW IN EITHER ORDER, AND SO DOES THE ARRIVAL THEY AWAIT (census run-17 baseline
 * DRAW_INCONSISTENCY ADVANCED_ACROSS_LINK_FROM_UNDECIDED, COMPASS 16/15 seeds 20709099 and 20729822 and 32-draw
 * siblings, `doubleExitPropagateBye: false`).
 *
 * `East|1|2`'s default sends its loser past `West|1|1`'s BYE into `West|2|1` side 1. The other side awaits `West|1|2`'s
 * winner, so the exit is PENDING there: no winningSide, and the loser is not sent on to `Southwest|1|1`. `East|1|3`'s
 * double default sends its produced exit into `West|1|2`, which awaits `East|1|4`'s loser and so is pending too: the
 * empty position it leaves goes nowhere yet. The old rule awarded both exits to their empty seats, and the empty position
 * then arrived at `West|2|1` and cleared its award while its loser stood in `Southwest|1|1`.
 *
 * When `East|1|4` is played its loser arrives in `West|1|2`, takes the produced default and advances to `West|2|1`, where
 * the carried default is decided for them in turn and the carrier goes on, pending again, into `Southwest|1|1`. Either
 * order of the two first entries reaches the same draw, before and after the arrival.
 */
const FIXTURE = path.join(__dirname, '../../fixtures/exitPropagation/anEmptyArrivalKeepsTheAward20709099.json');
const { config } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const DEFAULTED_EAST_1_2 = { at: 'East|1|2', outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 } };
const DOUBLE_EAST_1_3 = { at: 'East|1|3', outcome: { matchUpStatus: 'DOUBLE_DEFAULT' } };
// the participant `West|1|2` awaits: `East|1|4`'s loser
const ARRIVAL = { at: 'East|1|4', outcome: { winningSide: 1 } };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

function play(schedule: { at: string; outcome: any }[], drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  for (const { at, outcome } of schedule) {
    const target = matchUps().find((matchUp) => coordinate(matchUp) === at);
    const observed = observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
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
        participants: (matchUp.sides ?? []).map((side: any) => side?.participantId ?? (side?.bye ? 'BYE' : undefined)),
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

it('the default then the double default leaves the draw the other order leaves', () => {
  expect(config.seed).toEqual(20709099);
  const defaultFirst = play([DEFAULTED_EAST_1_2, DOUBLE_EAST_1_3], 'empty-arrival-default-first');
  const doubleFirst = play([DOUBLE_EAST_1_3, DEFAULTED_EAST_1_2], 'empty-arrival-double-first');

  // PENDING: both exits wait for the participants their empty seats await; nobody is sent on
  const carrierId = defaultFirst['West|2|1'].participants[0];
  expect(defaultFirst['West|2|1'].matchUpStatus).toEqual('DEFAULTED');
  expect(defaultFirst['West|2|1'].winningSide).toBeUndefined();
  expect(defaultFirst['West|1|2'].matchUpStatus).toEqual('DEFAULTED');
  expect(defaultFirst['West|1|2'].winningSide).toBeUndefined();
  expect(defaultFirst['Southwest|1|1'].participants).not.toContain(carrierId);
  expect(defaultFirst).toEqual(doubleFirst);
});

it('the arrival both exits await decides them in turn, in either order', () => {
  const defaultFirst = play([DEFAULTED_EAST_1_2, DOUBLE_EAST_1_3, ARRIVAL], 'empty-arrival-default-first-arrived');
  const doubleFirst = play([DOUBLE_EAST_1_3, DEFAULTED_EAST_1_2, ARRIVAL], 'empty-arrival-double-first-arrived');

  const arrivalId = defaultFirst['West|1|2'].participants[1];
  const carrierId = defaultFirst['West|2|1'].participants[0];
  expect(arrivalId).toBeDefined();
  // the arrival takes the produced default and advances into `West|2|1`, where the carried default is decided for them
  expect(defaultFirst['West|1|2']).toMatchObject({ matchUpStatus: 'DEFAULTED', winningSide: 2 });
  expect(defaultFirst['West|2|1']).toMatchObject({ matchUpStatus: 'DEFAULTED', winningSide: 2 });
  expect(defaultFirst['West|2|1'].participants).toEqual([carrierId, arrivalId]);
  expect(defaultFirst['West|3|1'].participants).toContain(arrivalId);
  // and the carrier goes on over the loser link, where the default waits again
  expect(defaultFirst['Southwest|1|1']).toMatchObject({ matchUpStatus: 'DEFAULTED', winningSide: undefined });
  expect(defaultFirst['Southwest|1|1'].participants).toContain(carrierId);
  expect(defaultFirst).toEqual(doubleFirst);
});
