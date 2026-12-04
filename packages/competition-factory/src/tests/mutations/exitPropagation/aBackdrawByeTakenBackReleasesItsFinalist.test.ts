import { ADVANCED_ACROSS_LINK_FROM_UNDECIDED } from '@Query/drawDefinition/getStructureInconsistencies';
import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { captureRecord, compareRecord } from '@Tools/recordDiff';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { CANNOT_CHANGE_OUTCOME, INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/**
 * A BYE TAKEN BACK OUT OF THE BACKDRAW TAKES ITS FINALIST BACK OUT OF THE MAIN FINAL, AND ONLY THEM
 * (found by randomized testing, DOUBLE_ELIMINATION 4).
 *
 * A double exit in a Main first-round matchUp sends nobody into the Backdraw: its seat there holds a BYE, which carries
 * the other first-round loser through the Backdraw and across its WINNER link into the Main final, under their own
 * Main position. The double exit's produced exit decides the Main semi-final too, so the Main final holds two positions
 * of one first-round half: the Main winner's and the Backdraw finalist's.
 *
 * Correcting the double exit to a played result (or clearing it) takes both out again: the semi-final is to be played,
 * so its winner leaves the Main final, and the BYE is taken back, so the finalist it carried leaves too. The planned
 * BYE withdrawal followed the Backdraw final's winner edge into the Main final and took out the position numbered as
 * the finalist's BACKDRAW position, read from the Main final as it stood before the semi-final's own release: one
 * position was taken out twice and the other stayed. The Main final kept a participant with nothing behind them,
 * reported as ADVANCED_FROM_UNDECIDED or, while the finalist stood in Backdraw round 1 again, not at all; a later
 * Backdraw result then read ADVANCED_ACROSS_LINK_FROM_UNDECIDED or WINNING_SIDE_ADVANCEMENT_MISMATCH. The withdrawal
 * across the link is now made by the release that follows the participant across it (exit-propagation.md, "A BYE in
 * the Backdraw final follows the link too").
 */

type Step = [at: string, outcome: Record<string, unknown>, refusal?: string];

const CLEAR = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };
const drawId = 'backdraw-bye';
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const at = (where: string) => getDrawMatchUps(drawId).find((matchUp) => coordinate(matchUp) === where);
const seated = (where: string) =>
  (at(where)?.sides ?? []).map((side: any) => side?.participantId).filter((participantId: any) => !!participantId);

function generate({ seed }: { seed: number }) {
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 4, participantsCount: 4, drawId }],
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
  let result: any = tournamentEngine.setMatchUpStatus({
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

// each schedule's last call takes back a BYE that had carried a first-round loser across into the Main final
const SCHEDULES: { name: string; seed: number; steps: Step[]; propagation: boolean[] }[] = [
  {
    name: 'a double default corrected to a result',
    propagation: [false],
    seed: 10,
    steps: [
      ['Main|1|2', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|1', { matchUpStatus: 'DEFAULTED', winningSide: 1 }],
      ['Main|1|2', { winningSide: 2 }],
    ],
  },
  {
    name: 'a double walkover cleared',
    propagation: [false, true],
    seed: 36,
    steps: [
      ['Main|1|2', { winningSide: 2 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|1|1', CLEAR],
    ],
  },
  {
    name: 'a double walkover corrected to a result',
    propagation: [false, true],
    seed: 327,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|1|1', { winningSide: 1 }],
    ],
  },
  {
    name: 'a double default corrected to a result, beside a walkover',
    propagation: [false],
    seed: 1289,
    steps: [
      ['Main|1|2', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
      ['Main|1|2', { winningSide: 1 }],
    ],
  },
];

// under propagateExitStatus a double default corrected beside a recorded exit is refused before any write (its produced
// exit's feeder cannot be verified), so those two are asked with propagation off only
const CASES = SCHEDULES.flatMap(({ propagation, ...schedule }) =>
  propagation.map((propagateExitStatus) => ({ ...schedule, propagateExitStatus })),
);

it.each(CASES)(
  '$name (propagateExitStatus: $propagateExitStatus): the Main final keeps nobody the correction took back',
  ({ seed, steps, propagateExitStatus }) => {
    generate({ seed });
    play({ steps: steps.slice(0, -1), propagateExitStatus });
    // before the correction: the BYE carried the Backdraw finalist into the Main final beside the semi-final's winner
    const finalist = seated('Backdraw|1|1')[0];
    expect(seated('Main|3|1')).toContain(finalist);
    expect(seated('Main|3|1')).toHaveLength(2);

    play({ steps: steps.slice(-1), propagateExitStatus });
    // the semi-final is to be played and the finalist plays in Backdraw round 1: neither is in the Main final
    expect(at('Main|2|1').winningSide).toBeUndefined();
    expect(at('Backdraw|1|1').winningSide).toBeUndefined();
    expect(seated('Main|3|1')).toEqual([]);
  },
);

// the randomized schedules these were minimized from, each ending in the inconsistency it reached on the earlier code
const FOUND: { seed: number; propagateExitStatus: boolean; steps: Step[] }[] = [
  {
    seed: 327,
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|1|1', { winningSide: 1 }],
      ['Main|2|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
      ['Main|3|1', { matchUpStatus: 'DEFAULTED', winningSide: 1 }],
      ['Backdraw|1|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
    ],
  },
  {
    seed: 467,
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
      ['Main|2|1', { winningSide: 1 }],
      // the Backdraw finalist is no longer in the Main final, so it has nobody to play
      ['Main|3|1', { winningSide: 1 }, INVALID_MATCHUP_STATUS.code],
      ['Backdraw|1|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
    ],
  },
  {
    seed: 1133,
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|1|1', { winningSide: 2 }],
      ['Main|2|1', { winningSide: 2 }],
      ['Main|3|1', { winningSide: 1 }, INVALID_MATCHUP_STATUS.code],
      ['Backdraw|1|1', { winningSide: 2 }],
    ],
  },
  {
    seed: 371,
    propagateExitStatus: true,
    steps: [
      ['Main|1|1', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|2', { winningSide: 2 }],
      ['Main|1|1', { winningSide: 1 }],
    ],
  },
  {
    seed: 685,
    propagateExitStatus: false,
    steps: [
      ['Main|1|1', { winningSide: 2 }],
      ['Main|1|2', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|2', CLEAR],
      ['Main|1|1', CLEAR],
    ],
  },
  {
    seed: 1289,
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { matchUpStatus: 'DOUBLE_DEFAULT' }],
      ['Main|1|1', { matchUpStatus: 'WALKOVER', winningSide: 2 }],
      ['Main|1|2', { winningSide: 1 }],
      ['Main|2|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Backdraw|1|1', { winningSide: 2 }],
    ],
  },
];

it.each(FOUND)('seed $seed: every call leaves the draw consistent', ({ seed, propagateExitStatus, steps }) => {
  generate({ seed });
  play({ steps, propagateExitStatus });
});

it('a correction the Main final has played on from is refused, writing nothing', () => {
  generate({ seed: 327 });
  play({
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
      ['Main|3|1', { winningSide: 1 }],
      ['Main|1|1', { winningSide: 1 }, CANNOT_CHANGE_OUTCOME.code],
    ],
  });
});

it('reports a finalist across the link whose furthest Backdraw matchUp, before the final, has no result', () => {
  generate({ seed: 327 });
  play({
    propagateExitStatus: false,
    steps: [
      ['Main|1|2', { winningSide: 1 }],
      ['Main|1|1', { matchUpStatus: 'DOUBLE_WALKOVER' }],
    ],
  });
  const finalist = seated('Backdraw|1|1')[0];
  const firstRound = at('Backdraw|1|1');
  const seatOfMainLoser = firstRound.sides.find((side: any) => side.bye).drawPosition;
  const mainLoser = at('Main|1|1').sides[1].participantId;
  // CONTROL: the BYE carried the finalist into the Main final, and the draw is consistent
  expect(seated('Main|3|1')).toContain(finalist);
  expectClean('control');

  // the earlier leftover, on a copy: the BYE taken back (the Main loser seated, the first round to be played) and the
  // finalist taken back out of the Backdraw final, but left in the Main final
  const drawDefinition = structuredClone(getDrawDefinition(drawId));
  const backdraw = drawDefinition.structures.find(({ structureName }: any) => structureName === 'Backdraw');
  const seat = backdraw.positionAssignments.find(({ drawPosition }: any) => drawPosition === seatOfMainLoser);
  delete seat.bye;
  seat.participantId = mainLoser;
  const stored = (where: string) => backdraw.matchUps.find(({ matchUpId }: any) => matchUpId === at(where).matchUpId);
  stored('Backdraw|1|1').matchUpStatus = 'TO_BE_PLAYED';
  const finalistSeat = firstRound.sides.find((side: any) => side.participantId === finalist).drawPosition;
  stored('Backdraw|2|1').drawPositions = stored('Backdraw|2|1').drawPositions.map((position: number) =>
    position === finalistSeat ? undefined : position,
  );

  const { inconsistencies } = getDrawInconsistencies({ drawDefinition, drawId });
  const across = (inconsistencies ?? []).filter(
    ({ issueType }: any) => issueType === ADVANCED_ACROSS_LINK_FROM_UNDECIDED,
  );
  expect(across).toHaveLength(1);
  expect(across[0]).toMatchObject({
    sourceMatchUpId: firstRound.matchUpId,
    matchUpId: at('Main|3|1').matchUpId,
    participantId: finalist,
    linkType: 'WINNER',
  });
});
