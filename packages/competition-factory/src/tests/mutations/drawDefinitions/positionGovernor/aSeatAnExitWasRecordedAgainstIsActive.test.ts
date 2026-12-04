import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { ALTERNATE_PARTICIPANT, LUCKY_PARTICIPANT, QUALIFYING_PARTICIPANT } from '@Constants/positionActionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * THE SEAT OF A PARTICIPANT AN EXIT WAS RECORDED AGAINST IS ACTIVE, before the opponent arrives as after (found by
 * randomized testing).
 *
 * A WALKOVER or DEFAULTED recorded against the side opposite an unfilled qualifier seat, or one still waiting for its
 * opponent (exit-propagation.md, "The pending propagated exit"), left the exiting participant's seat inactive. An
 * alternate, a lucky loser or a qualifier could then replace them, and the newcomer was read as the arrival the exit
 * waits for: the matchUp was decided for them and they advanced. The exit was left with nobody who walked over
 * (EXIT_WITHOUT_LOSER), or, when the real opponent then arrived, the matchUp held two positions its one feeder sent
 * (TWO_POSITIONS_FROM_ONE_FEEDER), a clear left the newcomer advanced (ADVANCED_FROM_UNDECIDED), a BYE beside them was
 * not advanced (BYE_ADVANCEMENT_MISSING), or a result was refused for a seat they held (ERR_EXISTING_POSITION_ASSIGNMENT).
 *
 * The participant has a result, so their seat is active: the replacement is refused, writes nothing and announces
 * nothing, and `positionActions` does not offer it. Every other step of each schedule still succeeds and the draw stays
 * consistent.
 */

const drawId = 'd';
const qualifyingProfiles = [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }];

type Who = 'alternate' | 'qualifyingLoser' | 'qualifyingWinner';
type Step =
  | { score: string; outcome: any }
  | { replace: 'alternate' | 'luckyLoser' | 'qualifier'; drawPosition: number }
  | { withdraw: number }
  | { bye: number };

const REPLACEMENTS = {
  alternate: { method: 'alternateDrawPositionAssignment', key: 'alternateParticipantId', who: 'alternate' },
  luckyLoser: { method: 'luckyLoserDrawPositionAssignment', key: 'luckyLoserParticipantId', who: 'qualifyingLoser' },
  qualifier: { method: 'qualifierDrawPositionAssignment', key: 'qualifyingParticipantId', who: 'qualifyingWinner' },
} as const;
const OFFERED = {
  alternate: ALTERNATE_PARTICIPANT,
  luckyLoser: LUCKY_PARTICIPANT,
  qualifier: QUALIFYING_PARTICIPANT,
};

const CASES: { label: string; drawProfile: any; seed: number; schedule: Step[] }[] = [
  {
    label: 'an alternate for the participant who walked over against a qualifier seat',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 5, qualifyingProfiles },
    seed: 3252,
    schedule: [
      { score: 'Main|1|4', outcome: { matchUpStatus: WALKOVER, winningSide: 2 } },
      { replace: 'alternate', drawPosition: 7 },
    ],
  },
  {
    label: 'a lucky loser for the participant who walked over against a qualifier seat',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 5, qualifyingProfiles },
    seed: 4206,
    schedule: [
      { score: 'Main|1|2', outcome: { matchUpStatus: WALKOVER, winningSide: 1 } },
      { replace: 'luckyLoser', drawPosition: 4 },
    ],
  },
  {
    label: 'a qualifier for the participant defaulted against a qualifier seat',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 7, qualifyingProfiles },
    seed: 5979,
    schedule: [
      { score: 'Main|1|3', outcome: { matchUpStatus: DEFAULTED, winningSide: 2 } },
      { replace: 'qualifier', drawPosition: 5 },
    ],
  },
  {
    label: 'an alternate for the participant whose walkover waits for its opponent',
    drawProfile: { drawType: CURTIS_CONSOLATION, drawSize: 8, participantsCount: 5 },
    seed: 2618,
    schedule: [
      { score: 'Main|2|1', outcome: { matchUpStatus: WALKOVER, winningSide: 2 } },
      { replace: 'alternate', drawPosition: 1 },
      { score: 'Main|1|2', outcome: { winningSide: 1 } },
    ],
  },
  {
    label: 'an alternate for the participant whose default waits, and the default then cleared',
    drawProfile: { drawType: FEED_IN_CHAMPIONSHIP_TO_QF, drawSize: 16, participantsCount: 13 },
    seed: 2954,
    schedule: [
      { score: 'Main|2|2', outcome: { matchUpStatus: DEFAULTED, winningSide: 2 } },
      { replace: 'alternate', drawPosition: 5 },
      { score: 'Main|1|4', outcome: { winningSide: 1 } },
      {
        score: 'Main|2|2',
        outcome: { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
      },
    ],
  },
  {
    label: 'an alternate for the participant whose default waits, and a BYE beside an emptied seat',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 5 },
    seed: 6986,
    schedule: [
      { score: 'Main|2|2', outcome: { matchUpStatus: DEFAULTED, winningSide: 1 } },
      { replace: 'alternate', drawPosition: 8 },
      { withdraw: 1 },
      { score: 'Main|1|3', outcome: { winningSide: 1 } },
      { bye: 1 },
    ],
  },
  {
    label: 'an alternate for the participant whose walkover waits, and its opponent then decided',
    drawProfile: { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 5 },
    seed: 2838,
    schedule: [
      { score: 'Main|2|2', outcome: { winningSide: 2 } },
      { score: 'Main|2|1', outcome: { matchUpStatus: WALKOVER, winningSide: 2 } },
      { replace: 'alternate', drawPosition: 1 },
      { score: 'Main|1|2', outcome: { winningSide: 2 } },
    ],
  },
];

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const find = (key: string) => drawMatchUps().find((matchUp: any) => coordinate(matchUp) === key);
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const mainStructureId = () =>
  drawDefinition().structures.find((structure: any) => structure.structureName === 'Main').structureId;

function prepare(drawProfile: any, seed: number) {
  setSubscriptions({ subscriptions: {} });
  const result: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, alternatesCount: 2, automated: true, ...drawProfile }],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: seed,
    setState: true,
  });
  expect(result.drawIds).toEqual([drawId]);
  // every qualifying matchUp decided for its first side, so the qualifiers are known but not yet placed
  for (const matchUp of drawMatchUps().filter((matchUp: any) => matchUp.stage === 'QUALIFYING')) {
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(scored.success).toEqual(true);
  }
}

function participant(who: Who): string {
  if (who === 'alternate') {
    return record().events[0].entries.find((entry: any) => entry.entryStatus === ALTERNATE).participantId;
  }
  const qualifying = find('Qualifying|1|2');
  const side = who === 'qualifyingWinner' ? qualifying.winningSide : 3 - qualifying.winningSide;
  return qualifying.sides.find((candidate: any) => candidate.sideNumber === side).participantId;
}

function issues(): string[] {
  const inconsistencies: any = tournamentEngine.getStructureInconsistencies({ drawId });
  return [
    ...(inconsistencies.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

function apply(step: Step) {
  const structureId = mainStructureId();
  if ('score' in step) {
    return tournamentEngine.setMatchUpStatus({ matchUpId: find(step.score).matchUpId, outcome: step.outcome, drawId });
  }
  if ('withdraw' in step) {
    return tournamentEngine.withdrawParticipantAtDrawPosition({ drawPosition: step.withdraw, structureId, drawId });
  }
  if ('bye' in step) return tournamentEngine.assignDrawPositionBye({ drawPosition: step.bye, structureId, drawId });
  const { method, key, who } = REPLACEMENTS[step.replace];
  return tournamentEngine[method]({ [key]: participant(who), drawPosition: step.drawPosition, structureId, drawId });
}

/** the replacement, observed: what it returned, what it changed and what it announced */
function replaceObserved(step: Extract<Step, { replace: any }>) {
  const offered = tournamentEngine
    .positionActions({ drawPosition: step.drawPosition, structureId: mainStructureId(), drawId })
    .validActions?.map((action: any) => action.type);
  const before = canonicalJson(record());
  deleteNotices();
  const notices: string[] = [];
  const topics = Object.values(topicConstants) as string[];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      topics.map((topic) => [topic, (payloads: any[]) => payloads.forEach(() => notices.push(topic))]),
    ),
  });
  const result: any = apply(step);
  setSubscriptions({ subscriptions: {} });
  return { offered, result, unchanged: canonicalJson(record()) === before, notices };
}

it.each(CASES)('$seed: $label is refused, and the draw stays consistent', ({ drawProfile, seed, schedule }) => {
  prepare(drawProfile, seed);
  expect(issues()).toEqual([]);
  for (const step of schedule) {
    if ('replace' in step) {
      const { offered, result, unchanged, notices } = replaceObserved(step);
      expect(offered).not.toContain(OFFERED[step.replace]);
      expect(result.error?.code).toEqual(DRAW_POSITION_ACTIVE.code);
      expect(unchanged).toEqual(true);
      expect(notices).toEqual([]);
    } else {
      const result: any = apply(step);
      expect(result.error, JSON.stringify(step)).toBeUndefined();
      // a seat left vacant by a withdrawal stalls its opponent until it is filled: that is not this family's defect
      expect(issues().filter((issue) => issue !== 'STALLED_POSITION')).toEqual([]);
    }
  }
  expect(issues()).toEqual([]);
});

it('the qualifier still arrives into the walkover recorded for their seat, and wins it', () => {
  const [{ drawProfile, seed }] = CASES;
  prepare(drawProfile, seed);
  expect(apply(CASES[0].schedule[0]).error).toBeUndefined();
  const result: any = apply({ replace: 'qualifier', drawPosition: 8 });
  expect(result.error).toBeUndefined();
  const walkover = find('Main|1|4');
  expect({ matchUpStatus: walkover.matchUpStatus, winningSide: walkover.winningSide }).toEqual({
    matchUpStatus: WALKOVER,
    winningSide: 2,
  });
  expect(find('Main|2|2').sides.map((side: any) => side.participantId)).toContain(participant('qualifyingWinner'));
  expect(issues()).toEqual([]);
});

const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const CLEARED = [
  { label: 'against a qualifier seat', at: 0, exit: 'Main|1|4', replace: 'alternate', drawPosition: 7 },
  { label: 'waiting for its opponent', at: 3, exit: 'Main|2|1', replace: 'alternate', drawPosition: 1 },
] as const;

it.each(CLEARED)('an exit $label, once cleared, gives the seat back to a replacement', (cleared) => {
  const { drawProfile, seed, schedule } = CASES[cleared.at];
  prepare(drawProfile, seed);
  expect(apply(schedule[0]).error).toBeUndefined();
  const step = { replace: cleared.replace, drawPosition: cleared.drawPosition };
  expect(replaceObserved(step).result.error?.code).toEqual(DRAW_POSITION_ACTIVE.code);

  expect(apply({ score: cleared.exit, outcome: CLEAR }).error).toBeUndefined();
  const { offered, result } = replaceObserved(step);
  expect(offered).toContain(OFFERED[cleared.replace]);
  expect(result.error).toBeUndefined();
  const seat = find(cleared.exit).sides.find((side: any) => side.drawPosition === cleared.drawPosition);
  expect(seat.participantId).toEqual(participant('alternate'));
  expect(find(cleared.exit).matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(issues()).toEqual([]);
});
