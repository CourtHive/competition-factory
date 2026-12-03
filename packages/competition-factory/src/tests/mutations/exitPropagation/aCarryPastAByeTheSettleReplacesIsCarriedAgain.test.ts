import {
  getDrawDefinition,
  getDrawMatchUps,
  observeMutation,
  projectDraw,
} from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { BYE, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A CARRY PAST A BYE THE SETTLE PUTS BACK IS CARRIED AGAIN (census A1 wave 3 R12, the on/off path: COMPASS 32/32 seed
 * 21097909 and 32/31 21155755, each on the off and the on arm, 4 rows; this is 21097909 shrunk to three
 * walkovers, the arrivals they await, and the probe).
 *
 * Three first-round walkovers in East send their carriers into West. A winner is set only where a seat is held, so each
 * carried walkover waits there PENDING (no winningSide, nobody sent on) until the loser it awaits arrives. With the
 * arrivals played, `West|1|3`'s carrier goes on into `South|1|2`, is beaten there by `West|1|4`'s loser, and goes on into
 * `Southeast|1|1`, where their walkover waits pending; `West|1|2`'s carrier waits pending in `South|1|1` for
 * `West|1|1`'s loser, and `West|1|1`'s carrier for `East|1|2`'s.
 *
 * The probe, a double walkover at `East|1|2`, turns `West|1|1` into a BYE match, so `South|1|1` is a BYE match too and
 * `Southeast|1|1` takes a BYE: the carrier there is carried past it into `Southeast|2|1`. Clearing it unwinds all of that
 * and returns the draw it started from. When `East|1|2` is then played its loser arrives in `West|1|1`, which is decided
 * for them; the carrier goes on into `South|1|1`, where the two carried walkovers converge, and the double walkover puts
 * the BYE back in front of the carrier in `Southeast|1|1`, who is carried past it again into `Southeast|2|1`, pending.
 * Before the fix the carry past a late BYE (`reconcileCarriesPastByes`) was asked only in `settleDraw`, before the
 * forward settle wrote the BYE, and `Southeast|2|1` was left TO_BE_PLAYED with the carrier in it.
 */

const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 32, seed: 21097909, drawSize: 32 };
const DRAW_ID = 'carry-past-a-bye-the-settle-replaces';
const CLEAR = { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (key: string) => getDrawMatchUps(DRAW_ID).find((matchUp: any) => coordinate(matchUp) === key);

function enter(key: string, outcome: any) {
  const observed = observeMutation({
    propagateExitStatus: true,
    matchUpId: find(key).matchUpId,
    drawId: DRAW_ID,
    outcome,
  });
  expect(observed.error).toBeUndefined();
  expect(observed.thrown).toBeUndefined();
}

// the losers the three carried walkovers in West await, except `East|1|2`'s, which the probe is entered at
const ARRIVALS = ['East|1|3', 'East|1|5', 'East|1|7', 'East|1|8', 'West|1|4'];

function expectPending(key: string, matchUpStatus = WALKOVER) {
  const matchUp = find(key);
  expect(matchUp.matchUpStatus, key).toEqual(matchUpStatus);
  expect(matchUp.winningSide, key).toBeUndefined();
  return matchUp;
}
const sideIds = (matchUp: any) => matchUp.sides.map((side: any) => side.participantId);

it('a carrier passing a BYE the forward settle placed again is carried past it again', () => {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, DRAW_ID)).toBe(true);
  enter('East|1|6', { matchUpStatus: WALKOVER, winningSide: 2 });
  enter('East|1|4', { matchUpStatus: WALKOVER, winningSide: 1 });
  enter('East|1|1', { matchUpStatus: WALKOVER, winningSide: 2 });
  for (const key of ARRIVALS) enter(key, { winningSide: 1 });

  // pending: each carried walkover awaits the loser of an unplayed match, and the carrier stops there
  const west = expectPending('West|1|1');
  expect(sideIds(west)[1]).toBeUndefined();
  expect(sideIds(expectPending('South|1|1'))[0]).toBeUndefined();
  const waiting = expectPending('Southeast|1|1');
  const carrier = sideIds(waiting)[1];
  expect(carrier).toBeDefined();
  expect(sideIds(waiting)[0]).toBeUndefined();
  expect(sideIds(find('Southeast|2|1')).filter(Boolean)).toEqual([]);
  const before = projectDraw(getDrawDefinition(DRAW_ID));

  // the probe's BYEs carry the carrier past `Southeast|1|1`, and its clear takes them back
  enter('East|1|2', { matchUpStatus: DOUBLE_WALKOVER });
  expect(find('West|1|1').matchUpStatus).toEqual(BYE);
  expect(find('South|1|1').matchUpStatus).toEqual(BYE);
  expect(find('Southeast|1|1').matchUpStatus).toEqual(BYE);
  expect(sideIds(expectPending('Southeast|2|1'))[0]).toEqual(carrier);
  enter('East|1|2', CLEAR);
  expect(projectDraw(getDrawDefinition(DRAW_ID))).toEqual(before);

  // the arrival: `West|1|1` is decided for them, the carriers converge in `South|1|1`, and its BYE carries the carrier on
  enter('East|1|2', { winningSide: 1 });
  expect(find('West|1|1')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(find('South|1|1').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(find('Southeast|1|1').matchUpStatus).toEqual(BYE);
  const after = expectPending('Southeast|2|1');
  expect(after.sides.find((side: any) => side.sideNumber === 1)?.participantId).toEqual(carrier);
  expect(after.sideExitProvenance?.[1]?.matchUpStatus).toEqual(WALKOVER);
});
