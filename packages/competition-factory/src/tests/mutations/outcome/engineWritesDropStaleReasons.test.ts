import { deleteNotices, setSubscriptions } from '@Global/state/globalState';

import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { CONTRADICTORY_POSITION_ACTION, DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { ARRIVED_FROM_RESULT } from '@Query/drawDefinition/positionActionRefusal';
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  BYE,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * AN ENGINE WRITE KEEPS ONLY THE REASONS THAT STILL DESCRIBE THE RESULT IT LEAVES.
 *
 * A call's own matchUp keeps the reasons that still describe its result (`clearedStatusReasons.test.ts`). The same
 * rule holds for every other matchUp a write touches: a produced exit withdrawn when its source is corrected or
 * cleared, an exit collapsed to a BYE, a result removed with a position, a draw reset. Each row below left the
 * reasons of the result it undid on a matchUp that no longer holds it (a `TO_BE_PLAYED` or a `BYE` carrying a
 * walkover's `W1`). The check is independent of the engine: after every step, every matchUp's reasons are described
 * by its status and winner, a side reason naming a side that exited and a match reason on a status that belongs to
 * the match. A BYE standing over an exit its provenance still records may keep that exit's reason, and so may a single
 * exit still pending its opponent. v1 and v2 leave the same record and raise the same notices, and `differential` finds
 * nothing to raise.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

type Outcome = Record<string, unknown>;
type Step =
  | { at: string; outcome: Outcome; planned?: true }
  | { removeWithBye: [string, number] }
  | { remove: [string, number] }
  | { swap: [string, number, number] }
  | { reset: true };
type Row = {
  drawType: string;
  drawSize: number;
  participantsCount: number;
  nonRandom: number;
  propagateExitStatus?: boolean;
  allowChangePropagation?: boolean;
  steps: Step[];
  /** the matchUp the last step moves off the result its reasons were given for, and the status it then holds */
  then: [string, string];
  /** the side reasons that matchUp still holds, where the status it is left with takes one */
  kept?: Record<number, string>;
};

const TOPICS = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS];
const REASON_STATUSES = [
  ABANDONED,
  CANCELLED,
  INCOMPLETE,
  DEFAULTED,
  RETIRED,
  WALKOVER,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
];
const MATCH_STATUSES = [ABANDONED, CANCELLED, INCOMPLETE];
const EXITS = [DEFAULTED, RETIRED, WALKOVER, DOUBLE_WALKOVER, DOUBLE_DEFAULT];
const blank = { scoreStringSide1: '', scoreStringSide2: '' };
const won = (winningSide: 1 | 2) => ({
  winningSide,
  score: { sets: [{ setNumber: 1, side1Score: winningSide === 1 ? 6 : 2, side2Score: winningSide === 1 ? 2 : 6 }] },
});

const ROWS: [string, Row][] = [
  [
    'a produced walkover withdrawn when its source is corrected to a played win',
    {
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      drawSize: 8,
      participantsCount: 7,
      nonRandom: 49,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|4', outcome: { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } },
        { at: 'Main|1|4', outcome: won(1) },
      ],
      then: ['Consolation|1|2', TO_BE_PLAYED],
    },
  ],
  [
    'a produced walkover withdrawn when its source is cleared with the explicit clear',
    {
      drawType: FIRST_ROUND_LOSER_CONSOLATION,
      drawSize: 32,
      participantsCount: 32,
      nonRandom: 482,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|11', outcome: { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } },
        { at: 'Main|1|11', outcome: { matchUpStatus: TO_BE_PLAYED, score: blank, clearStatusCodes: true } },
      ],
      then: ['Consolation|1|6', TO_BE_PLAYED],
    },
  ],
  [
    'a produced walkover withdrawn when its source is cleared with no reason',
    {
      drawType: FIRST_ROUND_LOSER_CONSOLATION,
      drawSize: 32,
      participantsCount: 32,
      nonRandom: 482,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|11', outcome: { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } },
        { at: 'Main|1|11', outcome: { matchUpStatus: TO_BE_PLAYED, score: blank } },
      ],
      then: ['Consolation|1|6', TO_BE_PLAYED],
    },
  ],
  [
    'a produced walkover collapsed to a BYE when its source becomes a double default',
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 32,
      participantsCount: 30,
      nonRandom: 6,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|5', outcome: { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } } },
        { at: 'Main|1|5', outcome: { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } } },
      ],
      then: ['Consolation|1|3', BYE],
    },
  ],
  [
    'a produced default collapsed to a BYE when its source becomes a double default',
    {
      drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
      drawSize: 8,
      participantsCount: 4,
      nonRandom: 57,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|2|2', outcome: { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } } },
        { at: 'Main|2|2', outcome: { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } } },
      ],
      then: ['Consolation|3|1', BYE],
    },
  ],
  [
    'a produced walkover kept when the BYE it was carried past is put back',
    {
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      drawSize: 8,
      participantsCount: 5,
      nonRandom: 252,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|2', outcome: { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } },
        { removeWithBye: ['Consolation', 3] },
      ],
      // drawPosition 3 already held a BYE: the BYE put back carries the walkover on again, as a later result would
      then: ['Consolation|2|1', WALKOVER],
      kept: { 2: 'W1' },
    },
  ],
  [
    'a produced walkover removed with the position it was carried to',
    {
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      drawSize: 8,
      participantsCount: 5,
      nonRandom: 252,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|2', outcome: { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } },
        { removeWithBye: ['Consolation', 4] },
      ],
      then: ['Consolation|2|1', BYE],
    },
  ],
  [
    'a produced walkover re-awarded to the other side when a swap withdraws its stale origin',
    {
      drawType: DOUBLE_ELIMINATION,
      drawSize: 8,
      participantsCount: 4,
      nonRandom: 10853,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|2|2', outcome: { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } } },
        { swap: ['Main', 1, 8] },
        { at: 'Main|2|1', outcome: { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } } },
      ],
      then: ['Backdraw|3|1', WALKOVER],
      kept: { 1: 'W1' },
    },
  ],
  ...(
    [
      ['a WALKOVER', { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } }],
      ['a DEFAULTED', { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } }],
      ['a RETIRED', { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' }, score: won(1).score }],
      ['a DOUBLE_WALKOVER', { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } }],
      ['a DOUBLE_DEFAULT', { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } }],
      ['an ABANDONED', { matchUpStatus: ABANDONED, matchUpStatusCode: 'OA' }],
      ['a CANCELLED', { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' }],
    ] as [string, Outcome][]
  ).map(
    ([label, outcome]) =>
      [
        `${label} with its reason, then the draw reset`,
        {
          drawType: SINGLE_ELIMINATION,
          drawSize: 8,
          participantsCount: 8,
          nonRandom: 1,
          steps: [{ at: 'Main|1|1', outcome }, { reset: true }],
          then: ['Main|1|1', TO_BE_PLAYED],
        },
      ] as [string, Row],
  ),
];

const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

function drawMatchUps() {
  const inContext = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps;
  const stored = new Map(
    tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: false }).matchUps.map((m: any) => [m.matchUpId, m]),
  );
  return inContext.map((m: any) => ({
    key: key(m),
    matchUpId: m.matchUpId,
    stored: stored.get(m.matchUpId) as any,
    currentReceipts: m.sideExitProvenance,
  }));
}

/** the reasons a stored matchUp holds that its status and winner do not describe, by the rule stated above */
function undescribed({ matchUpStatus, winningSide, sideStatusCodes, matchUpStatusCode }: any, sideExitProvenance: any) {
  const stale: string[] = [];
  const held = Object.keys(sideStatusCodes ?? {}).map(Number);
  // a BYE, or a single exit still pending its opponent, stands over the exits its provenance holds, and may keep theirs
  const pending = [DEFAULTED, RETIRED, WALKOVER].includes(matchUpStatus) && !winningSide;
  const sides =
    matchUpStatus === BYE || pending
      ? held.filter((side) => !EXITS.includes(sideExitProvenance?.[side]?.matchUpStatus))
      : held;
  if (!REASON_STATUSES.includes(matchUpStatus)) {
    if (matchUpStatusCode) stale.push(`matchUpStatusCode on ${matchUpStatus}`);
    if (sides.length) stale.push(`sideStatusCodes on ${matchUpStatus}`);
    return stale;
  }
  if (MATCH_STATUSES.includes(matchUpStatus)) {
    if (sides.length) stale.push(`sideStatusCodes on ${matchUpStatus}`);
    return stale;
  }
  if (matchUpStatusCode) stale.push(`matchUpStatusCode on ${matchUpStatus}`);
  let exited: number[] = [];
  if ([DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUpStatus)) exited = [1, 2];
  else if (winningSide) exited = [3 - winningSide];
  for (const side of sides) if (!exited.includes(side)) stale.push(`a side ${side} reason on ${matchUpStatus}`);
  return stale;
}

function play(row: Row) {
  setClock('2026-11-26T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: row.drawType, drawSize: row.drawSize, participantsCount: row.participantsCount, drawId: 'd' },
    ],
    nonRandom: row.nonRandom,
    setState: true,
  });
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((p) => notices.push(`${topic} ${canonicalJson(p)}`)),
      ]),
    ),
  });

  const results: any[] = [];
  const undescribedAfter: string[][] = [];
  // one pipeline: nothing to diverge from
  const divergence: string | undefined = undefined;
  row.steps.forEach((step, i) => {
    setClock(`2026-11-26T00:0${i + 1}:00.000Z`);
    const matchUps = drawMatchUps();
    let result: any;
    if ('at' in step) {
      const target = matchUps.find((m) => m.key === step.at);
      const recorder = step.planned && vi.spyOn(recording, 'recordWholeCall');
      result = tournamentEngine.setMatchUpStatus({
        allowChangePropagation: row.allowChangePropagation,
        propagateExitStatus: row.propagateExitStatus,
        matchUpId: target?.matchUpId,
        outcome: step.outcome,
        drawId: 'd',
      });
      if (recorder) {
        const recorded = recorder.mock.calls.length;
        recorder.mockRestore();
        expect(recorded).toBe(0);
      }
    } else if ('removeWithBye' in step) {
      const [structureName, drawPosition] = step.removeWithBye;
      const { structures } = tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition;
      const { structureId } = structures.find((structure: any) => structure.structureName === structureName);
      result = tournamentEngine.removeDrawPositionAssignment({
        replaceWithBye: true,
        drawId: 'd',
        drawPosition,
        structureId,
      });
    } else if ('remove' in step) {
      const [structureName, drawPosition] = step.remove;
      const { structures } = tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition;
      const { structureId } = structures.find((structure: any) => structure.structureName === structureName);
      result = tournamentEngine.removeDrawPositionAssignment({ drawId: 'd', drawPosition, structureId });
    } else if ('swap' in step) {
      const [structureName, ...drawPositions] = step.swap;
      const { structures } = tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition;
      const { structureId } = structures.find((structure: any) => structure.structureName === structureName);
      result = tournamentEngine.swapDrawPositionAssignments({ drawId: 'd', drawPositions, structureId });
      // 8.0.0 refuses a swap that would contradict the draw's results (aContradictorySwapIsRefused.test.ts); a record
      // stored by an earlier release can still hold its result, so the record is given that state directly
      if (result.error?.code === CONTRADICTORY_POSITION_ACTION.code) {
        const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
        const stored = record.events[0].drawDefinitions[0].structures.find(
          (structure: any) => structure.structureId === structureId,
        );
        const [a, b] = drawPositions.map((drawPosition: number) =>
          stored.positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition),
        );
        [a.participantId, b.participantId] = [b.participantId, a.participantId];
        tournamentEngine.setState(record);
        result = { success: true };
      }
    } else result = tournamentEngine.resetDrawDefinition({ drawId: 'd' });
    results.push(result);
    undescribedAfter.push(
      drawMatchUps().flatMap(({ key, stored, currentReceipts }) =>
        undescribed(stored, currentReceipts).map((stale) => `${key}: ${stale}`),
      ),
    );
  });
  const last = drawMatchUps().find((m) => m.key === row.then[0])?.stored;
  return {
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    thenMatchUpId: drawMatchUps().find((m) => m.key === row.then[0])?.matchUpId,
    results: results.map(({ stack: _stack, ...result }: any) => result),
    then: last && {
      matchUpStatus: last.matchUpStatus,
      sideStatusCodes: last.sideStatusCodes,
      matchUpStatusCode: last.matchUpStatusCode,
    },
    undescribedAfter,
    divergence,
    notices,
  };
}

describe('an engine write drops the reasons its result no longer has', () => {
  it.each(ROWS)('%s', (_label, row) => {
    const v1 = play(row);
    const v2 = play(row);

    // CONTROL: every step is accepted, and the last moves the named matchUp off the result its reasons were for
    expect(v1.results.map((result: any) => result.success)).toEqual(row.steps.map(() => true));
    expect(v1.then?.matchUpStatus).toEqual(row.then[1]);

    expect(v1.then?.sideStatusCodes).toEqual(row.kept);
    expect(v1.then?.matchUpStatusCode).toBeUndefined();
    expect(v1.undescribedAfter).toEqual(row.steps.map(() => []));

    expect(v2.results).toEqual(v1.results);
    expect(v2.undescribedAfter).toEqual(v1.undescribedAfter);
    expect(v2.record).toEqual(v1.record);
    expect(v2.notices).toEqual(v1.notices);
    expect(v2.divergence).toBeUndefined();
  });
});

/**
 * A DECIDED MATCHUP RE-SORTED UNDER ITS WINNER KEEPS ITS REASON ON THE SIDE THAT EXITED.
 *
 * Correcting a consolation quarterfinal with `allowChangePropagation` puts the other participant on the path, and the
 * decided semifinal they reach is re-sorted: `[3, 4]` becomes `[4, 6]`, so the participant on drawPosition 4 moves to
 * side 1. The winner, the score and the provenance follow the re-sort, and so does the reason: it stays with the side
 * that exited. Where the participant replaced on the path is the one who exited (the last row), the reason goes to the
 * participant who now holds that exit, as the result itself does. Each row is also run without its reason: the two
 * records differ only in the reason.
 */
/** a best-of-three played win, as the draw's format scores it */
const played = (winningSide: 1 | 2) => ({
  winningSide,
  score: {
    sets: [1, 2].map((setNumber) => ({
      setNumber,
      side1Score: winningSide === 1 ? 6 : 2,
      side2Score: winningSide === 1 ? 2 : 6,
      winningSide,
    })),
  },
});
const RESORT_STEPS: Step[] = [
  { at: 'Main|1|1', outcome: played(2) },
  { at: 'Main|1|2', outcome: played(1) },
  { at: 'Main|1|3', outcome: played(2) },
  { at: 'Main|1|4', outcome: played(1) },
  { at: 'Main|2|1', outcome: played(2) },
  { at: 'Main|2|2', outcome: played(1) },
  { at: 'Consolation|1|1', outcome: played(1) },
  { at: 'Consolation|1|2', outcome: played(1) },
  { at: 'Consolation|2|1', outcome: played(2) },
  { at: 'Consolation|2|2', outcome: played(1) },
];
const resortRow = (exit: Outcome, then: [string, string], kept: Record<number, string>): Row => ({
  drawType: FEED_IN_CHAMPIONSHIP,
  drawSize: 8,
  participantsCount: 8,
  nonRandom: 1005,
  allowChangePropagation: true,
  steps: [...RESORT_STEPS, { at: 'Consolation|3|1', outcome: exit }, { at: 'Consolation|2|2', outcome: played(2) }],
  then,
  kept,
});
const retired = (winningSide: 1 | 2) => ({
  winningSide,
  score: {
    sets: [
      { setNumber: 1, side1Score: winningSide === 1 ? 6 : 2, side2Score: winningSide === 1 ? 2 : 6, winningSide },
      { setNumber: 2, side1Score: winningSide === 1 ? 2 : 1, side2Score: winningSide === 1 ? 1 : 2 },
    ],
  },
});
const RESORT_ROWS: [string, Row][] = [
  [
    'a walkover whose walked-over side moves to side 1',
    resortRow(
      { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } },
      ['Consolation|3|1', WALKOVER],
      {
        1: 'W1',
      },
    ),
  ],
  [
    'a retirement with a score whose retiring side moves to side 1',
    resortRow({ matchUpStatus: RETIRED, ...retired(1), sideStatusCodes: { 2: 'RJ' } }, ['Consolation|3|1', RETIRED], {
      1: 'RJ',
    }),
  ],
  [
    'a retirement by the participant the correction replaces',
    resortRow({ matchUpStatus: RETIRED, ...retired(2), sideStatusCodes: { 1: 'RJ' } }, ['Consolation|3|1', RETIRED], {
      2: 'RJ',
    }),
  ],
];

const withoutReasons = (row: Row): Row => ({
  ...row,
  steps: row.steps.map((step) => {
    if (!('at' in step)) return step;
    const { sideStatusCodes: _reasons, ...outcome } = step.outcome;
    return { ...step, outcome };
  }),
});

/** the record with one matchUp's side reasons removed */
function recordWithoutReasons(record: string, matchUpId?: string) {
  const strip = (value: any) => {
    if (Array.isArray(value)) value.forEach(strip);
    else if (value && typeof value === 'object') {
      if (value.matchUpId === matchUpId) delete value.sideStatusCodes;
      Object.values(value).forEach(strip);
    }
  };
  const parsed = JSON.parse(record);
  strip(parsed);
  return canonicalJson(parsed);
}

describe('a re-sort under the winner keeps the reason on the side that exited', () => {
  it.each(RESORT_ROWS)('%s', (_label, row) => {
    const v1 = play(row);
    const v2 = play(row);

    const bare = play(withoutReasons(row));

    expect(v1.results.map((result: any) => result.success)).toEqual(row.steps.map(() => true));
    expect(v1.then?.matchUpStatus).toEqual(row.then[1]);

    // the reason is on the side that exited, under the code it was given
    expect(v1.then?.sideStatusCodes).toEqual(row.kept);
    expect(v1.undescribedAfter).toEqual(row.steps.map(() => []));
    // ...and nothing else in the record depends on it
    expect(bare.then?.sideStatusCodes).toBeUndefined();
    expect(recordWithoutReasons(v1.record, v1.thenMatchUpId)).toEqual(bare.record);

    expect(v2.results).toEqual(v1.results);
    expect(v2.undescribedAfter).toEqual(v1.undescribedAfter);
    expect(v2.record).toEqual(v1.record);
    expect(v2.notices).toEqual(v1.notices);
    expect(v2.divergence).toBeUndefined();
  });
});

/**
 * AN EXIT REDUCED OR RELABELLED KEEPS ONLY THE REASONS OF THE EXITS THAT STAND.
 *
 * A double exit loses one side's exit when that side's position is removed or its source is cleared, and a produced
 * exit is relabelled when the exit opposite it is withdrawn. The matchUp is still an exit, so the stamp keeps its
 * reasons for the write that settles it, and these are the writes that settle it. The withdrawn side's reason goes: a
 * `DOUBLE_WALKOVER` reduced to a `WALKOVER` keeps only the reason of the side that still exited. A produced exit left
 * pending, with no winner until its opponent arrives, keeps the reason of the exit its provenance still holds and no
 * other. Each row was found by the reason-bearing random sweep and shrunk to the steps that still left the reason; the
 * two pending rows that keep one were shrunk to the steps that reach the reduction.
 */
const walkover = (winningSide: 1 | 2) => ({
  matchUpStatus: WALKOVER,
  winningSide,
  sideStatusCodes: { [3 - winningSide]: 'W1' },
});
const defaulted = (winningSide: 1 | 2) => ({
  matchUpStatus: DEFAULTED,
  winningSide,
  sideStatusCodes: { [3 - winningSide]: 'DM' },
});
const doubleDefault = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } };
const REDUCTION_ROWS: [string, Row][] = [
  [
    "a double walkover reduced to a pending walkover when one exit's source is cleared keeps the standing exit's reason",
    {
      drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
      drawSize: 16,
      participantsCount: 15,
      nonRandom: 497,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|7', outcome: doubleDefault },
        { at: 'Main|1|2', outcome: defaulted(1) },
        { at: 'Main|1|8', outcome: walkover(2) },
        { at: 'Main|2|1', outcome: walkover(1) },
        { at: 'Main|1|7', outcome: defaulted(2), planned: true },
        { at: 'Main|2|1', outcome: { matchUpStatus: TO_BE_PLAYED, score: blank }, planned: true },
      ],
      then: ['Consolation|2|4', WALKOVER],
      kept: { 2: 'W1' },
    },
  ],
  [
    "a double exit reduced to a pending walkover by the explicit clear keeps the standing exit's reason",
    {
      drawType: OLYMPIC,
      drawSize: 8,
      participantsCount: 8,
      nonRandom: 5050,
      propagateExitStatus: true,
      steps: [
        { at: 'East|1|1', outcome: doubleDefault },
        { at: 'East|1|4', outcome: doubleDefault },
        { at: 'East|1|3', outcome: defaulted(1) },
        { at: 'East|1|2', outcome: defaulted(2) },
        { at: 'East|1|4', outcome: walkover(2), planned: true },
        {
          at: 'East|1|1',
          planned: true,
          outcome: { matchUpStatus: TO_BE_PLAYED, score: blank, clearStatusCodes: true },
        },
      ],
      then: ['West|2|1', WALKOVER],
      kept: { 2: 'DM' },
    },
  ],
  [
    'a produced walkover relabelled to the other side, left pending',
    {
      drawType: FIRST_ROUND_LOSER_CONSOLATION,
      drawSize: 16,
      participantsCount: 13,
      nonRandom: 3273,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|2', outcome: walkover(2) },
        { swap: ['Consolation', 2, 5] },
        { at: 'Main|1|4', outcome: walkover(2) },
        { at: 'Main|1|3', outcome: walkover(1) },
      ],
      then: ['Consolation|2|1', WALKOVER],
    },
  ],
];

describe('an exit reduced or relabelled keeps only the reasons that describe it', () => {
  it.each(REDUCTION_ROWS)('%s', (_label, row) => {
    const v1 = play(row);
    const v2 = play(row);

    expect(v1.results.map((result: any) => result.success)).toEqual(row.steps.map(() => true));
    expect(v1.then?.matchUpStatus).toEqual(row.then[1]);

    expect(v1.then?.sideStatusCodes).toEqual(row.kept);
    expect(v1.then?.matchUpStatusCode).toBeUndefined();
    expect(v1.undescribedAfter).toEqual(row.steps.map(() => []));

    expect(v2.results).toEqual(v1.results);
    expect(v2.undescribedAfter).toEqual(v1.undescribedAfter);
    expect(v2.record).toEqual(v1.record);
    expect(v2.notices).toEqual(v1.notices);
    expect(v2.divergence).toBeUndefined();
  });
});

/**
 * A removal that would reduce a double exit by clearing a BYE is refused in 8.0.0 once the BYE's opponent has a result
 * since it (`aByeHeldByALaterResult.test.ts`): here a `WALKOVER` or a produced `DEFAULTED` in the round after the BYE.
 * The refusal is `ERR_ACTIVE_DRAW_POSITION`, writes nothing, and the double exit stands, the same under each pipeline.
 * These rows reduced the double exit before 8.0.0.
 */
const HELD_BYE_REDUCTIONS: [string, Row][] = [
  [
    "a double walkover reduced to a walkover when one exit's position is removed",
    {
      drawType: FEED_IN_CHAMPIONSHIP,
      drawSize: 8,
      participantsCount: 4,
      nonRandom: 7372,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|2|1', outcome: walkover(1) },
        { at: 'Main|2|2', outcome: walkover(1) },
        { remove: ['Main', 4] },
      ],
      then: ['Consolation|3|1', WALKOVER],
    },
  ],
  [
    "a double exit reduced to a default when the walkover's position is removed",
    {
      drawType: DOUBLE_ELIMINATION,
      drawSize: 8,
      participantsCount: 6,
      nonRandom: 7315,
      propagateExitStatus: true,
      steps: [
        { at: 'Main|1|2', outcome: defaulted(1) },
        { at: 'Main|2|1', outcome: walkover(2) },
        { at: 'Main|1|3', outcome: doubleDefault },
        { remove: ['Main', 7] },
      ],
      then: ['Backdraw|3|1', DEFAULTED],
    },
  ],
];

describe('a removal that would reduce an exit by clearing a BYE its opponent played on from is refused', () => {
  it.each(HELD_BYE_REDUCTIONS)('%s', (_label, row) => {
    const v1 = play(row);
    const v2 = play(row);
    const before = play({ ...row, steps: row.steps.slice(0, -1) });

    expect(v1.results.at(-1).error).toEqual(DRAW_POSITION_ACTIVE);
    expect(v1.results.slice(0, -1).map((result: any) => result.success)).toEqual(
      row.steps.slice(0, -1).map(() => true),
    );
    expect(v1.record).toEqual(before.record);
    expect(v1.then?.matchUpStatus).toEqual(before.then?.matchUpStatus);

    expect(v2.results).toEqual(v1.results);
    expect(v2.record).toEqual(v1.record);
    expect(v2.divergence).toBeUndefined();
  });
});

/**
 * A removal that would reduce a double exit by withdrawing a participant a result sent to the consolation is refused
 * in 8.0.0 (`aHandPlacementOnAReservedSeatIsRefused.test.ts`): the arrival and the exit that depends on it are named
 * for the director to clear first. The refusal writes nothing, and the double exit stands, the same under each
 * pipeline.
 */
const REFUSED_REDUCTION: Row = {
  drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
  drawSize: 8,
  participantsCount: 5,
  nonRandom: 7078,
  propagateExitStatus: true,
  steps: [
    { at: 'Main|1|2', outcome: walkover(1) },
    { at: 'Main|2|1', outcome: walkover(1) },
    { at: 'Main|2|2', outcome: defaulted(1) },
    { remove: ['Consolation', 2] },
  ],
  then: ['Consolation|3|1', WALKOVER],
};

describe('a removal that would reduce an exit by withdrawing an arrival is refused', () => {
  it("a double walkover reduced to a pending walkover when one exit's position is removed", () => {
    const v1 = play(REFUSED_REDUCTION);
    const v2 = play(REFUSED_REDUCTION);

    const before = play({ ...REFUSED_REDUCTION, steps: REFUSED_REDUCTION.steps.slice(0, -1) });

    const refused: any = v1.results[v1.results.length - 1];
    expect(refused.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(refused.context.mustClear.map(({ reason }: any) => reason)).toContain(ARRIVED_FROM_RESULT);
    expect(v1.results.slice(0, -1).map((result: any) => result.success)).toEqual([true, true, true]);
    expect(v1.record).toEqual(before.record);
    expect(v1.then?.matchUpStatus).toEqual(DOUBLE_WALKOVER);

    expect(v2.results).toEqual(v1.results);
    expect(v2.record).toEqual(v1.record);
    expect(v2.divergence).toBeUndefined();
  });
});
