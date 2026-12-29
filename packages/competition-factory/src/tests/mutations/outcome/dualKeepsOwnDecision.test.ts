import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';

import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as legacy from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as decision from '@Mutate/matchUps/outcome/decide';
import * as whole from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expectBlockedClear } from './clearRecord';
import { describe, expect, it, vi } from 'vitest';

// constants
import { CONSOLATION, FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_OUTCOME, CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * CLASS 4, both rules, in every pipeline mode.
 *
 * 1. A TEAM dual decided by its own exit (WALKOVER, DEFAULTED, ...) or by its own call keeps its winner while its lines
 *    project none (`dualKeepsOwnDecision`): the line is written, the dual is not un-decided, its team stays in the next
 *    dual and the result there stands. It used to go IN_PROGRESS with no winner, its team taken back out of a decided
 *    next dual and that dual's result reset.
 * 2. A LINE-DECIDED dual whose winner a line write would change or remove, with the dual's downstream active, is
 *    refused before any write (§ 2 row 14, `lineTakesPlayedOnDualWinner`). A dual scored by hand is exempt. The
 *    alternative, accepting such a line by turning the dual into a manually declared winner, was rejected.
 *
 * SINGLE_ELIMINATION 4, DOMINANT_DUO (two singles and a doubles, two rubbers win the dual), line-ups attached.
 */

const matchUps = () => tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps as any[];
const find = (matchUpId: string) => matchUps().find((m) => m.matchUpId === matchUpId);
const set = (matchUpId: string, outcome: any, extra: Record<string, unknown> = {}) =>
  playFixtureResult({ drawId: 'd', matchUpId, outcome, ...extra });
const standing = () =>
  matchUps().map(({ matchUpId, matchUpStatus, winningSide, drawPositions, sideExitProvenance }) => ({
    sideExitProvenance,
    matchUpStatus,
    drawPositions,
    winningSide,
    matchUpId,
  }));
const lineOutcome = (line: any, winningSide: number, matchUpStatus?: string) => {
  const scoreString = line.matchUpFormat.startsWith('SET3') ? '6-1 6-1' : '8-1';
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide });
  return matchUpStatus ? { ...outcome, matchUpStatus } : outcome;
};

function playedNatively<T>(call: () => T): T {
  const recorder = vi.spyOn(whole, 'recordWholeCall');
  const oldWriter = vi.spyOn(legacy, 'setMatchUpState');
  try {
    const result = call();
    expect(recorder).not.toHaveBeenCalled();
    expect(oldWriter).not.toHaveBeenCalled();
    expect(drawInvariants(storedRecord())).toEqual([]);
    return result;
  } finally {
    recorder.mockRestore();
    oldWriter.mockRestore();
  }
}

function setup() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: SINGLE_ELIMINATION,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
        eventType: TEAM_EVENT,
        drawSize: 4,
        drawId: 'd',
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  expect(
    generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd', eventId }).success,
  ).toEqual(true);
  const duals = matchUps().filter((m) => m.matchUpType === TEAM_MATCHUP);
  const [A, B] = duals.filter((m) => m.roundNumber === 1);
  const final = duals.find((m) => m.roundNumber === 2);
  const lines = matchUps().filter((m) => m.matchUpTieId === A.matchUpId);
  const decideRest = () => {
    expect(set(B.matchUpId, { winningSide: 1 }).success).toEqual(true);
    expect(set(final.matchUpId, { winningSide: 1 }).success).toEqual(true);
    expect(find(final.matchUpId).matchUpStatus).toEqual(COMPLETED);
  };
  const begin = () => undefined;
  return { A, final, lines, decideRest, begin };
}

/** the dual and the final as they stand: the dual keeps its winner, the final its two teams and its result */
function expectKept(A: any, final: any, status: string) {
  const dual = find(A.matchUpId);
  expect([dual.matchUpStatus, dual.winningSide]).toEqual([status, 1]);
  const next = find(final.matchUpId);
  expect([next.matchUpStatus, next.winningSide, next.drawPositions.filter(Boolean).length]).toEqual([COMPLETED, 1, 2]);
  expect(next.sides.some((side: any) => side.participantId === dual.sides[0].participantId)).toEqual(true);
}

describe('a dual decided by its own exit or call keeps its winner while its lines project none', () => {
  it('a line of a WALKOVER dual, its winner played on', () => {
    const { A, final, lines, decideRest, begin } = setup();
    expect(set(A.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toEqual(true);
    decideRest();
    begin();
    const draw = storedRecord().events![0].drawDefinitions![0];
    const held = matchUpsOf(draw.structures![0])!.find((m) => m.matchUpId === A.matchUpId)!;
    Object.defineProperty(held, 'tieFormat', {
      value: undefined,
      configurable: true,
      enumerable: true,
      writable: true,
    });
    const score = structuredClone(held.score);
    const result = playedNatively(() => set(lines[1].matchUpId, lineOutcome(lines[1], 2)));
    expect(result.tieMatchUpResult?.score).toStrictEqual(score);
    expect(held.score).toStrictEqual(score);
    expect(Object.hasOwn(held, 'tieFormat')).toBe(false);
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    expect(find(lines[1].matchUpId).winningSide).toEqual(2);
    expectKept(A, final, WALKOVER);
  });

  it.each([
    { matchUpStatus: WALKOVER, winningSide: 2 },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
  ])('writes no blank line score for $matchUpStatus under a held winner', (request) => {
    const { A, lines } = setup();
    expect(set(A.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toBe(true);
    const line = lines[1];
    if (request.matchUpStatus === TO_BE_PLAYED) {
      expect(set(line.matchUpId, lineOutcome(line, 1)).success).toBe(true);
    }
    expect(playedNatively(() => set(line.matchUpId, request)).success).toBe(true);
    const draw = storedRecord().events![0].drawDefinitions![0];
    const dual = matchUpsOf(draw.structures![0])!.find((m) => m.matchUpId === A.matchUpId)!;
    const stored = dual.tieMatchUps!.find((m) => m.matchUpId === line.matchUpId)!;
    expect(stored.matchUpStatus).toBe(request.matchUpStatus);
    expect(Object.hasOwn(stored, 'score')).toBe(false);
    expect([dual.matchUpStatus, dual.winningSide]).toEqual([WALKOVER, 1]);
  });

  it('omits unassigned line-ups on a saved dual and returns a detached copy of its score', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, eventType: TEAM_EVENT, drawId: 'd' }],
      policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
      nonRandom: 1,
      setState: true,
    });
    const dual = matchUps().find((m) => m.matchUpType === TEAM_MATCHUP && m.roundNumber === 1);
    const lines = matchUps().filter((m) => m.matchUpTieId === dual.matchUpId && m.matchUpFormat.startsWith('SET3'));
    const outcome = lineOutcome(lines[0], 1);
    expect(set(lines[0].matchUpId, outcome).success).toBe(true);
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: dual.matchUpId, outcome }).success).toBe(true);
    const draw = storedRecord().events![0].drawDefinitions![0];
    const held = matchUpsOf(draw.structures![0])!.find((m) => m.matchUpId === dual.matchUpId)!;
    expect(held.sides).toHaveLength(2);
    for (const side of held.sides!) {
      Object.defineProperty(side, 'lineUp', { value: undefined, configurable: true, writable: true, enumerable: true });
    }
    const result = playedNatively(() => set(lines[1].matchUpId, outcome));
    expect(result.success).toBe(true);
    expect(result.tieMatchUpResult?.score).toStrictEqual(held.score);
    expect(result.tieMatchUpResult?.score).not.toBe(held.score);
    for (const side of held.sides!) expect(Object.hasOwn(side, 'lineUp')).toBe(false);
  });

  it('preserves a one-seat default recorded against the declared winner', () => {
    const { A, final, lines, begin } = setup();
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: A.matchUpId, outcome: { winningSide: 1 } }).success,
    ).toBe(true);
    expect(set(final.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 }).success).toBe(true);
    expect(set(lines[1].matchUpId, lineOutcome(lines[1], 2)).success).toBe(true);
    begin();
    const before = JSON.stringify(tournamentEngine.getTournament());
    expect(set(lines[2].matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }).error).toEqual(
      CANNOT_CHANGE_WINNING_SIDE,
    );
    expect(JSON.stringify(tournamentEngine.getTournament())).toBe(before);
  });

  it('a line of a dual decided by its own call, its winner played on', () => {
    const { A, final, lines, decideRest, begin } = setup();
    expect(set(lines[0].matchUpId, lineOutcome(lines[0], 1)).success).toEqual(true);
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: A.matchUpId, outcome: { winningSide: 1 } }).success,
    ).toEqual(true);
    decideRest();
    begin();
    let result: any = set(lines[1].matchUpId, lineOutcome(lines[1], 2));
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    expectKept(A, final, COMPLETED);
  });

  // generated repro B of the 2026-11-19 closeout: the line's own exit used to take team 1 out of the decided final
  it('a line DEFAULTED on a dual decided by its own call', () => {
    const { A, final, lines, decideRest, begin } = setup();
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: A.matchUpId, outcome: { winningSide: 1 } }).success,
    ).toEqual(true);
    decideRest();
    begin();
    let result: any = set(lines[0].matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    expectKept(A, final, COMPLETED);
  });

  // generated repro A: a line re-entered RETIRED by its own winner, the dual decided by its own call
  it('a line re-entered RETIRED on a dual decided by its own call', () => {
    const { A, final, lines, decideRest, begin } = setup();
    expect(set(lines[0].matchUpId, lineOutcome(lines[0], 1)).success).toEqual(true);
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: A.matchUpId, outcome: { winningSide: 1 } }).success,
    ).toEqual(true);
    decideRest();
    begin();
    let result: any = set(lines[0].matchUpId, lineOutcome(lines[0], 1, RETIRED));
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    expectKept(A, final, COMPLETED);
    // the dual's own call handing it to the other side stays refused, its winner played on
    expect(set(A.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }).error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expectKept(A, final, COMPLETED);
  });

  it('CONTROL, nothing played on: the dual keeps its winner and its lines decide it later', () => {
    const { A, final, lines, begin } = setup();
    expect(set(A.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toEqual(true);
    begin();
    expect(set(lines[1].matchUpId, lineOutcome(lines[1], 2)).success).toEqual(true);
    expect([find(A.matchUpId).matchUpStatus, find(A.matchUpId).winningSide]).toEqual([WALKOVER, 1]);
    expect(find(final.matchUpId).drawPositions.filter(Boolean).length).toEqual(1);
    // the lines then name the other side: the tally takes over, and the final follows
    expect(set(lines[2].matchUpId, lineOutcome(lines[2], 2)).success).toEqual(true);
    expect([find(A.matchUpId).matchUpStatus, find(A.matchUpId).winningSide]).toEqual([COMPLETED, 2]);
    expect(find(final.matchUpId).matchUpStatus).toEqual(TO_BE_PLAYED);
  });
});

describe('a line-decided dual: a line taking its winner away beneath a played-on downstream is refused (rows 10 and 14)', () => {
  function lineDecided(handScored = false) {
    const context = setup();
    const { A, lines } = context;
    if (handScored) {
      expect(set(A.matchUpId, { winningSide: 1 }, { disableAutoCalc: true }).success).toEqual(true);
    } else {
      expect(set(lines[0].matchUpId, lineOutcome(lines[0], 1)).success).toEqual(true);
      expect(set(lines[1].matchUpId, lineOutcome(lines[1], 1)).success).toEqual(true);
      expect([find(A.matchUpId).matchUpStatus, find(A.matchUpId).winningSide]).toEqual([COMPLETED, 1]);
    }
    context.decideRest();
    context.begin();
    return context;
  }

  it('a deciding line handed to the other side', () => {
    const { A, final, lines } = lineDecided();
    expect(set(lines[1].matchUpId, lineOutcome(lines[1], 2)).error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(find(lines[1].matchUpId).winningSide).toEqual(1);
    expectKept(A, final, COMPLETED);
  });

  it('a deciding line cleared', () => {
    const { A, final, lines } = lineDecided();
    const cleared = set(lines[0].matchUpId, { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined });
    expectBlockedClear(cleared, final.matchUpId);
    expectKept(A, final, COMPLETED);
  });

  it('CONTROL, a line that leaves the winner standing is written', () => {
    const { A, final, lines } = lineDecided();
    expect(set(lines[2].matchUpId, lineOutcome(lines[2], 2)).success).toEqual(true);
    expectKept(A, final, COMPLETED);
  });

  it('CONTROL, a dual scored by hand is not tallied, so its lines are written', () => {
    const { A, final, lines } = lineDecided(true);
    let result: any = set(lines[0].matchUpId, lineOutcome(lines[0], 2));
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    expectKept(A, final, COMPLETED);
    expect(find(A.matchUpId).matchUpStatus).not.toEqual(IN_PROGRESS);
  });
});

// the tally relabels the dual's own DEFAULTED a played result by the same winner, its default carried to the loser
// (`propagateExitStatus`): the carry is withdrawn, as the dual's own relabel withdraws it (`relabelDualExitByTally`;
// walk FIC8 duo seed 16, 2026-11-20)
describe("a line whose tally relabels its dual's carried exit settles the carry", () => {
  it.each([
    {
      state: 'pending',
      propagate: true,
      name: 'the consolation matchUp the default was carried to is left to be played',
    },
    { state: 'pending', propagate: false, name: 'a pending default ends with propagation off on the deciding line' },
    { state: 'pending', propagate: undefined, name: 'a pending default ends when the deciding line omits propagation' },
    { state: 'awarded', propagate: false, name: 'an unplayed advance is released when the lines decide the dual' },
    {
      state: 'played on',
      propagate: undefined,
      name: 'a line cannot withdraw an award once the opponent has played on',
    },
  ])('$name', ({ state, propagate }) => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawType: FEED_IN_CHAMPIONSHIP,
          tieFormat: resolveTieFormat(DOMINANT_DUO),
          eventType: TEAM_EVENT,
          drawSize: 8,
          drawId: 'd',
        },
      ],
      nonRandom: 1,
      setState: true,
    });
    expect(
      generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd', eventId }).success,
    ).toEqual(true);
    const dual = matchUps().find(
      (m) => m.matchUpType === TEAM_MATCHUP && m.roundNumber === 1 && m.stage !== CONSOLATION,
    );
    expect(
      set(dual.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true }).success,
    ).toEqual(true);
    const loser = find(dual.matchUpId).sides.find((side: any) => side.sideNumber === 2).participantId;
    const carried = () =>
      matchUps().find(
        (m) =>
          m.matchUpType === TEAM_MATCHUP &&
          m.stage === CONSOLATION &&
          m.sides?.some((side: any) => side.participantId === loser),
      );
    const { matchUpId: carriedId } = carried();
    // the seat opposite the carrier is still to be fed: the carried default waits there, pending, with no winner
    expect(find(carriedId).sides.filter((side: any) => side.participantId).length).toEqual(1);
    expect([find(carriedId).matchUpStatus, find(carriedId).winningSide]).toEqual([DEFAULTED, undefined]);
    const lines = matchUps().filter((m) => m.matchUpTieId === dual.matchUpId);
    const singles = lines.find((line) => line.matchUpFormat.startsWith('SET3'));
    const doubles = lines.find((line) => !line.matchUpFormat.startsWith('SET3'));
    expect(set(singles.matchUpId, lineOutcome(singles, 1)).success).toEqual(true);
    expect(find(dual.matchUpId).matchUpStatus).toEqual(DEFAULTED);

    const main = (roundNumber: number, roundPosition: number) =>
      matchUps().find(
        (m) =>
          m.matchUpType === TEAM_MATCHUP &&
          m.stage !== CONSOLATION &&
          m.roundNumber === roundNumber &&
          m.roundPosition === roundPosition,
      );
    const advance = () => find(find(carriedId).winnerMatchUpId);
    const reserved = advance().drawPositions.filter(Boolean);
    if (state !== 'pending') {
      expect(set(main(1, 2).matchUpId, { winningSide: 1 }).success).toBe(true);
      expect(find(carriedId).winningSide).toBeTruthy();
      expect(advance().drawPositions.filter(Boolean)).toHaveLength(reserved.length + 1);
    }
    if (state === 'played on') {
      for (const match of [main(1, 3), main(1, 4), main(2, 2)]) {
        expect(set(match.matchUpId, { winningSide: 1 }).success).toBe(true);
      }
      const started = matchUps().find((m) => m.matchUpTieId === advance().matchUpId);
      expect(set(started.matchUpId, { winningSide: 1 }).success).toBe(true);
      expect(advance().matchUpStatus).toBe(IN_PROGRESS);
    }

    const flags = propagate === undefined ? {} : { propagateExitStatus: propagate };
    const before = structuredClone(storedRecord());
    const result = playedNatively(() => set(doubles.matchUpId, { winningSide: 1 }, flags));
    if (state === 'played on') {
      expect(result.error).toEqual(CANNOT_CHANGE_OUTCOME);
      expect(result.context).toMatchObject({ blockingMatchUpId: carriedId });
      expect(storedRecord()).toStrictEqual(before);
      expect(find(carriedId).matchUpStatus).toBe(DEFAULTED);
      expect(find(carriedId).winningSide).toBeTruthy();
      expect(advance().matchUpStatus).toBe(IN_PROGRESS);
      expect(advance().drawPositions.filter(Boolean)).toHaveLength(2);
    } else {
      expect(result.success, JSON.stringify(result.error)).toEqual(true);
      expect([find(dual.matchUpId).matchUpStatus, find(dual.matchUpId).winningSide]).toEqual([COMPLETED, 1]);
      expect([find(carriedId).matchUpStatus, find(carriedId).winningSide]).toEqual([TO_BE_PLAYED, undefined]);
      expect(find(carriedId).sideExitProvenance).toBeUndefined();
      expect(advance().drawPositions.filter(Boolean)).toEqual(reserved);
    }
    if (!propagate) return;

    // the older writer settles the same draw where the call carries exits
    const planned = standing();
    tournamentEngine.setState(before);
    const held = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const replayed = set(doubles.matchUpId, { winningSide: 1 }, flags);
    held.mockRestore();
    expect(replayed.success, JSON.stringify(replayed.error)).toEqual(true);
    expect(standing()).toEqual(planned);
  });
});
