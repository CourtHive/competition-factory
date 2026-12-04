import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { captureRecord, compareRecord } from '@Tools/recordDiff';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { BYE, DEAD_RUBBER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import {
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS,
  CANNOT_CHANGE_WINNING_SIDE,
} from '@Constants/errorConditionConstants';

/**
 * A BACKDRAW THAT SENDS NOBODY SENDS A BYE INTO THE MAIN FINAL (found by randomized testing, DOUBLE_ELIMINATION 8/5).
 *
 * Two double walkovers on one Main finalist's path leave the Backdraw holding nothing but BYEs: their losers never
 * arrive, and the BYEs fed in from the Main structure meet each other all the way to the Backdraw final, a BYE against
 * a BYE. Within a structure a BYE beside a BYE sends a BYE on. Across the Backdraw's WINNER link nothing was sent, so
 * the Main final held its finalist against a seat nobody could ever fill, and with nothing left to play the draw
 * reported STALLED_POSITION.
 *
 * The Backdraw seat of the Main final now becomes a BYE, so the Main finalist is champion and the Decider is a
 * DEAD_RUBBER holding them alone, as when the Backdraw final is a double exit. It unwinds: when a double exit that
 * emptied the Backdraw is corrected or cleared, the BYE leaves the Main final, the seat opens again and the
 * championship goes with it. A Backdraw that gets a participant back sends them on into that seat.
 */

type Step = [at: string, outcome: Record<string, unknown>, refusal?: string];

const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const drawId = 'backdraw-sends-nobody';
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const at = (where: string) => getDrawMatchUps(drawId).find((matchUp) => coordinate(matchUp) === where);
const seated = (where: string) =>
  (at(where)?.sides ?? []).map((side: any) => side?.participantId).filter((participantId: any) => !!participantId);
const holdsBye = (where: string) => (at(where)?.sides ?? []).some((side: any) => side?.bye);

const MAIN_FINAL = 'Main|4|1';
const DECIDER = 'Decider|1|1';

function generate({ seed }: { seed: number }) {
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5, drawId }],
    nonRandom: seed,
    setState: true,
  });
}

function expectClean(label: string) {
  const drawDefinition = getDrawDefinition(drawId);
  const { inconsistencies } = getDrawInconsistencies({ drawDefinition, drawId });
  expect((inconsistencies ?? []).map(({ issueType }: any) => `${label}: ${issueType}`)).toEqual([]);
  const violations = getInvariantViolations({ matchUps: getDrawMatchUps(drawId), drawDefinition });
  expect(violations.map(({ rule }) => `${label}: ${rule}`)).toEqual([]);
}

const NOTICE_TOPICS = [MODIFY_POSITION_ASSIGNMENTS, MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP];

/** one call, its result as expected; a refusal writes nothing and announces nothing; either way the draw is consistent */
function call({ step: [where, outcome, refusal], propagateExitStatus }: { step: Step; propagateExitStatus: boolean }) {
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(NOTICE_TOPICS.map((topic) => [topic, () => notices.push(topic)])),
  });
  const tournamentId = tournamentEngine.getTournament().tournamentRecord.tournamentId;
  const before = captureRecord(getTournamentRecord(tournamentId));
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: at(where).matchUpId,
    propagateExitStatus,
    outcome,
    drawId,
  });
  const label = `${where} ${JSON.stringify(outcome)}`;
  expect([label, result.error?.code ?? result.success]).toEqual([label, refusal ?? true]);
  if (refusal) {
    expect(compareRecord(before, getTournamentRecord(tournamentId)).equal).toEqual(true);
    expect(notices).toEqual([]);
  }
  setSubscriptions({ subscriptions: {} });
  expectClean(label);
}

function play({ steps, propagateExitStatus }: { steps: Step[]; propagateExitStatus: boolean }) {
  for (const step of steps) call({ step, propagateExitStatus });
}

/** the Main finalist is champion: beside a BYE in the Main final, alone in a Decider that is not needed */
function expectChampion(finalist: string) {
  expect(at(MAIN_FINAL).matchUpStatus).toEqual(BYE);
  expect(holdsBye(MAIN_FINAL)).toEqual(true);
  expect(seated(MAIN_FINAL)).toEqual([finalist]);
  expect(at(DECIDER).matchUpStatus).toEqual(DEAD_RUBBER);
  expect(seated(DECIDER)).toEqual([finalist]);
}

/** the Main final's Backdraw seat is open again and nobody is champion */
function expectSeatOpen() {
  expect(holdsBye(MAIN_FINAL)).toEqual(false);
  expect(at(MAIN_FINAL).matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(seated(DECIDER)).toEqual([]);
  expect(at(DECIDER).matchUpStatus).toEqual(TO_BE_PLAYED);
}

// the two shapes the randomized search found: the BYE on either side of the Main final
const SHAPES: { seed: number; exits: Step[] }[] = [
  {
    seed: 33,
    exits: [
      ['Main|1|2', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|2|2', { matchUpStatus: 'DOUBLE_WALKOVER' }],
    ],
  },
  {
    seed: 18,
    exits: [
      ['Main|2|1', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|3', { matchUpStatus: 'DOUBLE_WALKOVER' }],
    ],
  },
];

const PROPAGATION = [false, true];

describe.each(PROPAGATION)('propagateExitStatus: %s', (propagateExitStatus) => {
  it.each(SHAPES)('seed $seed: the Main finalist is champion over the BYE the Backdraw sends', ({ seed, exits }) => {
    generate({ seed });
    play({ steps: exits, propagateExitStatus });
    const backdraw = getDrawMatchUps(drawId).filter((matchUp: any) => matchUp.structureName === 'Backdraw');
    expect(backdraw.flatMap((matchUp: any) => seated(coordinate(matchUp)))).toEqual([]);
    expect(at('Backdraw|4|1').matchUpStatus).toEqual(BYE);
    const [finalist] = seated(MAIN_FINAL);
    expect(finalist).toBeDefined();
    expectChampion(finalist);

    // a BYE is not scored, and a Decider holding one finalist cannot be played
    play({
      propagateExitStatus,
      steps: [
        [MAIN_FINAL, { winningSide: 1 }, INVALID_MATCHUP_STATUS.code],
        [MAIN_FINAL, { matchUpStatus: 'WALKOVER', winningSide: 2 }, INVALID_MATCHUP_STATUS.code],
        [DECIDER, { winningSide: 1 }, INVALID_MATCHUP_STATUS.code],
      ],
    });
    expectChampion(finalist);
  });

  // each double exit that emptied the Backdraw, corrected to either result or cleared
  const UNWINDS = SHAPES.flatMap(({ seed, exits }) =>
    exits.flatMap(([where]) =>
      [{ winningSide: 1 }, { winningSide: 2 }, CLEAR].map((outcome) => ({
        name: `${where} ${JSON.stringify(outcome)}`,
        unwind: [where, outcome] as Step,
        exits,
        seed,
      })),
    ),
  );

  it.each(UNWINDS)('seed $seed, $name: the BYE leaves the Main final and the seat opens', ({ seed, exits, unwind }) => {
    generate({ seed });
    play({ steps: exits, propagateExitStatus });
    play({ steps: [unwind], propagateExitStatus });
    expectSeatOpen();
  });

  it.each(SHAPES)('seed $seed: re-entered as the other double exit, the BYE stays', ({ seed, exits }) => {
    generate({ seed });
    play({ steps: exits, propagateExitStatus });
    const [finalist] = seated(MAIN_FINAL);
    const [where, { matchUpStatus }] = exits[0];
    const other = matchUpStatus === 'DOUBLE_WALKOVER' ? 'DOUBLE_DEFAULT' : 'DOUBLE_WALKOVER';
    play({ steps: [[where, { matchUpStatus: other }]], propagateExitStatus });
    expectChampion(finalist);
  });

  it('seed 33: a cleared double exit entered again sends the BYE again', () => {
    const [{ seed, exits }] = SHAPES;
    generate({ seed });
    play({ steps: exits, propagateExitStatus });
    const [finalist] = seated(MAIN_FINAL);
    play({ steps: [['Main|2|2', CLEAR]], propagateExitStatus });
    expectSeatOpen();
    play({ steps: [['Main|2|2', { matchUpStatus: 'DOUBLE_WALKOVER' }]], propagateExitStatus });
    expectChampion(finalist);
  });

  it('seed 33: a Backdraw that gets a participant back sends them into the open seat', () => {
    const [{ seed, exits }] = SHAPES;
    generate({ seed });
    play({ steps: exits, propagateExitStatus });
    const [finalist] = seated(MAIN_FINAL);

    // the first double exit corrected: its loser enters the Backdraw, and the finalist has a semi-final to play again
    play({ steps: [['Main|1|2', { winningSide: 1 }]], propagateExitStatus });
    expectSeatOpen();
    // the finalist wins it, and its loser enters the Backdraw too
    play({ steps: [['Main|2|1', { winningSide: 1 }]], propagateExitStatus });
    expect(seated(MAIN_FINAL)).toEqual([finalist]);
    expectSeatOpen();
    // the Backdraw is played: its champion crosses the BYE in the Backdraw final into the Main final
    play({ steps: [['Backdraw|3|1', { winningSide: 1 }]], propagateExitStatus });
    const [backdrawChampion] = seated('Backdraw|3|1');
    expect(seated(MAIN_FINAL).sort()).toEqual([finalist, backdrawChampion].sort());
    expect(holdsBye(MAIN_FINAL)).toEqual(false);

    // the correction the Main structure has played on from is refused, writing nothing
    play({
      steps: [['Main|1|2', { matchUpStatus: 'DOUBLE_WALKOVER' }, INCOMPATIBLE_MATCHUP_STATUS.code]],
      propagateExitStatus,
    });

    // the Main final is played and won by the undefeated finalist: the Decider is not needed
    const finalistSide = at(MAIN_FINAL).sides.find((side: any) => side.participantId === finalist).sideNumber;
    play({ steps: [[MAIN_FINAL, { winningSide: finalistSide }]], propagateExitStatus });
    expect(at(DECIDER).matchUpStatus).toEqual(DEAD_RUBBER);
    play({ steps: [['Backdraw|3|1', { winningSide: 2 }, CANNOT_CHANGE_WINNING_SIDE.code]], propagateExitStatus });
  });
});
