import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { captureNotices } from '../notifications/noticeConformance/harness';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';

// constants
import { INCOMPATIBLE_MATCHUP_STATUS, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * RECORDS 7.x WROTE AROUND AN EXIT DECIDED FOR A SEAT STILL AWAITING ITS PARTICIPANT.
 *
 * OLYMPIC 16/16, `allowChangePropagation`, seed 20496362 (`aCarryIsCarriedPastADecidedSeat`). Italo walks over in
 * `East|1|7` and carries the walkover into `West|1|4`, whose other seat awaits the loser of `East|1|8`. 8.x holds that
 * exit pending. 7.x decided it at once for the awaited seat and sent Italo on to `South|1|2`, where Uhura was awarded
 * his walkover and then beat Nicole in `South|2|1`. The records here are built as 7.x left them.
 *
 * - **America walks over in `East|1|8` afterwards.** She arrives at `West|1|4` carrying a walkover of her own, and the
 *   two exits converge (an exit to an empty side waits for the opponent). The convergence would take back the award
 *   in `South|1|2` and the result recorded on from it, so it is refused over an untouched record. 7.x carried her past
 *   instead. The refusal does not depend on how the receipts are keyed.
 * - **America had walked over first, and 7.x carried her past.** She won `West|1|4` by Italo's walkover and carried hers
 *   on into `West|2|2`, where Nikola was awarded it and advanced to `West|3|1`. Nothing of hers was written on
 *   `West|1|4`. Re-entering `East|1|8` as played withdraws that carry where it was written: `West|2|2` returns to be
 *   played and Nikola leaves `West|3|1`, as in 7.x. Where the carry's receipt is still keyed by side number, the
 *   withdrawal would change a matchUp holding an unmigrated receipt, and the write is refused as unmigrated. Before
 *   this, the relabel looked for the carry only in `West|1|4`, found nothing, and succeeded with the walkover standing.
 */
const DRAW_ID = 'older-record';
const CONFIG = { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 16, drawSize: 16, seed: 20496362 };
type Step = [string, any];
type Find = (coordinates: string) => any;

const SETUP: Step[] = [
  ['East|1|6', { winningSide: 1 }],
  ['East|1|1', { winningSide: 1 }],
  ['East|1|2', { winningSide: 2 }],
  ['East|1|4', { winningSide: 1 }],
  ['East|1|5', { winningSide: 1 }],
  ['East|1|7', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['West|1|1', { winningSide: 1 }],
  ['East|1|3', { winningSide: 2 }],
  ['West|1|2', { matchUpStatus: WALKOVER, winningSide: 2 }],
  ['West|1|3', { winningSide: 2 }],
  // America arrives as a played loser: `West|1|4` is decided for her and Italo goes on, where 7.x sent him at once
  ['East|1|8', { winningSide: 1 }],
  ['South|2|1', { winningSide: 2 }],
];

const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const at = (coordinates: string) => getDrawMatchUps(DRAW_ID).find((matchUp: any) => key(matchUp) === coordinates);
const participantIds = (matchUp: any) => (matchUp.sides ?? []).map((side: any) => side?.participantId).filter(Boolean);
const stored = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const consistent = () =>
  expect(getDrawInconsistencies({ drawDefinition: getDrawDefinition(DRAW_ID) }).inconsistencies ?? []).toEqual([]);

function apply([coordinates, outcome]: Step) {
  return tournamentEngine.setMatchUpStatus({
    allowChangePropagation: true,
    propagateExitStatus: true,
    matchUpId: at(coordinates).matchUpId,
    drawId: DRAW_ID,
    outcome,
  });
}

/** the draw after SETUP, its stored record edited to the shape 7.x left, then loaded */
function olderRecord(edit: (find: Find, structure: (name: string) => any) => void) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, DRAW_ID)).toEqual(true);
  for (const step of SETUP) expect(apply(step).error, step[0]).toBeUndefined();
  const { tournamentRecord } = tournamentEngine.getTournament();
  const structures = tournamentRecord.events[0].drawDefinitions[0].structures;
  const structure = (name: string) => structures.find((candidate: any) => candidate.structureName === name);
  const find = (coordinates: string) => {
    const [name, round, position] = coordinates.split('|');
    return structure(name).matchUps.find(
      (matchUp: any) => matchUp.roundNumber === Number(round) && matchUp.roundPosition === Number(position),
    );
  };
  edit(find, structure);
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
}

/** each carried exit's receipt keyed by the side it stands on, as 7.x stored it */
function keyBySide(find: Find) {
  for (const [coordinates, side] of [
    ['West|1|4', 1],
    ['South|1|1', 2],
    ['South|1|2', 2],
  ] as const) {
    const matchUp = find(coordinates);
    const [entry] = Object.values(matchUp.sideExitProvenance);
    matchUp.sideExitProvenance = { [side]: entry };
  }
}

/** `East|1|8` not yet played: `West|1|4` decided for its empty seat, Italo sent on, and the South results recorded */
const awaitingArrival = (bySide: boolean) =>
  olderRecord((find, structure) => {
    const origin = find('East|1|8');
    origin.matchUpStatus = TO_BE_PLAYED;
    delete origin.winningSide;
    delete origin.score;
    const seat = structure('West').positionAssignments.find((assignment: any) => assignment.drawPosition === 8);
    delete seat.participantId;
    const onward = find('West|2|2');
    onward.drawPositions = onward.drawPositions.map((position: number) => (position === 8 ? undefined : position));
    if (bySide) keyBySide(find);
  });

/**
 * America's `East|1|8` a walkover, carried past `West|1|4` into `West|2|2` and awarded there to Nikola, who stands in
 * `West|3|1`. The carry's receipt names `East|1|8` as its origin, keyed by side 2 as 7.x keyed it, or by the feeder
 * that delivered it, `West|1|4`, as 8.x keys a carry relayed on.
 */
const carriedPast = (bySide: boolean) =>
  olderRecord((find, structure) => {
    const origin = find('East|1|8');
    origin.matchUpStatus = WALKOVER;
    const passed = find('West|1|4');
    const carry = find('West|2|2');
    const nikola = carry.drawPositions.find((position: number) => position !== 8);
    carry.matchUpStatus = WALKOVER;
    carry.winningSide = carry.drawPositions.indexOf(nikola) + 1;
    const entry = { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: origin.matchUpId };
    const fedBy = JSON.stringify(['winner', structure('West').structureId, passed.matchUpId]);
    carry.sideExitProvenance = { [bySide ? 3 - carry.winningSide : fedBy]: entry };
    find('West|3|1').drawPositions = [nikola];
    if (bySide) keyBySide(find);
  });

it.each([
  ['keyed by feeder', false],
  ['keyed by side', true],
])(
  'an exit arriving at a seat 7.x decided for its empty side converges, and over a recorded result is refused (%s)',
  (_label, bySide) => {
    awaitingArrival(bySide);
    // CONTROL: the 7.x shape: an exit won by the empty seat, its loser sent on, and a result recorded below
    const decided = at('West|1|4');
    expect(decided).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(participantIds(decided)).toHaveLength(1);
    expect(at('South|2|1').matchUpStatus).toEqual(COMPLETED);

    const before = stored();
    const notices = captureNotices(() => {
      const refused = apply(['East|1|8', { matchUpStatus: WALKOVER, winningSide: 1 }]);
      expect(refused.error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
    });
    expect(notices).toEqual([]);
    expect(stored()).toEqual(before);
  },
);

it('a carry 7.x wrote past a decided seat is withdrawn where it was written when its origin is played', () => {
  const summary = () =>
    ['West|1|4', 'West|2|2', 'West|3|1'].map((coordinates) => {
      const matchUp = at(coordinates);
      return [matchUp.matchUpStatus, matchUp.winningSide, participantIds(matchUp)];
    });
  olderRecord(() => undefined);
  const entered = summary();

  carriedPast(false);
  // CONTROL: the carry stands in `West|2|2`, and its winner in `West|3|1`
  expect(at('West|2|2')).toMatchObject({ matchUpStatus: WALKOVER });
  expect(participantIds(at('West|3|1'))).toHaveLength(1);

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  try {
    expect(apply(['East|1|8', { winningSide: 1 }]).error).toBeUndefined();
    expect(recorder).not.toHaveBeenCalled();
  } finally {
    recorder.mockRestore();
  }
  const twoTwo = at('West|2|2');
  expect(twoTwo.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(twoTwo.winningSide).toBeUndefined();
  expect(twoTwo.sideExitProvenance).toBeUndefined();
  expect(participantIds(at('West|3|1'))).toEqual([]);
  expect(summary()).toEqual(entered);
  consistent();
});

it('a carry 7.x wrote past a decided seat, its receipt keyed by side, refuses the played origin as unmigrated', () => {
  carriedPast(true);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const before = stored();
  const notices = captureNotices(() => {
    const refused = apply(['East|1|8', { winningSide: 1 }]);
    expect(refused.error).toEqual(INVALID_VALUES);
    expect(refused.info).toContain('unmigrated sideExitProvenance');
    expect(recorder).not.toHaveBeenCalled();
  });
  expect(notices).toEqual([]);
  expect(stored()).toEqual(before);
});
