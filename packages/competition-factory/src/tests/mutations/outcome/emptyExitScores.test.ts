import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { noScoreSubmitted } from '@Mutate/matchUps/outcome/noScoreSubmitted';
import { toEngineOutcome } from '../../../scoreEntryState/engineOutcome';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'empty-exit-scores';
const draws = [SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, TEAM] as const;
const statuses = [DOUBLE_WALKOVER, DOUBLE_DEFAULT, DEFAULTED, WALKOVER] as const;

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const storedDraw = () => storedRecord().events![0].drawDefinitions![0];

function stored(matchUpId: string) {
  const matches = storedDraw().structures!.flatMap((structure) => matchUpsOf(structure) ?? []);
  return matches.flatMap((match) => [match, ...(match.tieMatchUps ?? [])]).find((m) => m.matchUpId === matchUpId)!;
}

function apply(matchUpId: string, outcome: object, propagateExitStatus = false) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  return stored(matchUpId);
}

function opening(draw: (typeof draws)[number]): MatchUp {
  const profile =
    draw === TEAM
      ? { eventType: TEAM, drawType: SINGLE_ELIMINATION, drawSize: 4 }
      : { drawType: draw, drawSize: 16, participantsCount: 16 };
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, ...profile }],
    nonRandom: 11,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (draw === TEAM) {
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  }
  const main = storedDraw().structures!.find((s) => s.structureName === 'Main')!;
  const first = matchUpsOf(main)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  expect(first.matchUpStatus).toBe(TO_BE_PLAYED);
  if (draw === FIRST_MATCH_LOSER_CONSOLATION) expect(first.loserMatchUpId).toBeTruthy();
  return draw === TEAM ? first.tieMatchUps![0] : first;
}

function targetFor(draw: (typeof draws)[number], status: MatchUpStatusUnion) {
  const first = opening(draw);
  if (status === DOUBLE_DEFAULT || status === DOUBLE_WALKOVER) return { target: first, winningSide: undefined };
  // A line has both players. A pending award waits for the other feeder on a draw match.
  if (draw === TEAM) return { target: first, winningSide: 1 };
  apply(first.matchUpId, { winningSide: 1 });
  const target = stored(first.winnerMatchUpId!);
  const sides = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((m) => m.matchUpId === target.matchUpId)!.sides!;
  const occupied = sides.filter((side) => side.participantId);
  expect(occupied).toHaveLength(1);
  const winningSide = occupied[0].sideNumber === 1 ? 2 : 1;
  return { target, winningSide };
}

// A comparison must actually reach the old writer on storage. A rehearsal on a copy does not count.
function watchWriter(writer: 'native' | 'old') {
  const live = storedDraw();
  const state = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  if (writer === 'old') vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  return () => {
    expect(whole).not.toHaveBeenCalled();
    if (writer === 'old') expect(state.mock.calls.some(([args]) => args.drawDefinition === live)).toBe(true);
    else expect(state).not.toHaveBeenCalled();
  };
}

for (const writer of ['native', 'old'] as const) {
  describe.each(draws)(`${writer} writer on %s`, (draw) => {
    for (const matchUpStatus of statuses) {
      it.each(['dialog', 'absent', 'strings'] as const)(
        `${matchUpStatus} leaves no score key with %s input`,
        (input) => {
          const { target, winningSide } = targetFor(draw, matchUpStatus);
          expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
          expect(target).not.toHaveProperty('score');
          const result = { matchUpStatus, winningSide };
          const outcome = {
            dialog: toEngineOutcome(result),
            strings: { ...result, score: { scoreStringSide1: '', scoreStringSide2: '' } },
            absent: result,
          }[input];
          const checkWriter = watchWriter(writer);
          const written = apply(target.matchUpId, outcome);
          checkWriter();
          expect(written.matchUpStatus).toBe(matchUpStatus);
          expect(written).not.toHaveProperty('score');
          if (draw === TEAM && winningSide) expect(written.winningSide).toBe(winningSide);
          else expect(written).not.toHaveProperty('winningSide');
          if (draw !== TEAM && winningSide) {
            expect(Object.values(written.sideExitProvenance ?? {})).toEqual([
              expect.objectContaining({ sourceMatchUpId: target.matchUpId, previousMatchUpStatus: matchUpStatus }),
            ]);
          }
        },
      );
    }
  });

  describe.each(draws)(`${writer} on a stored %s result with undefined keys`, (draw) => {
    it.each(statuses)('removes empty result keys when entering %s', (matchUpStatus) => {
      const { target, winningSide } = targetFor(draw, matchUpStatus);
      const fields = ['winningSide', 'matchUpFormat', 'score'] as const;
      Object.assign(target, { winningSide: undefined, matchUpFormat: undefined, score: undefined });
      for (const key of fields) expect(Object.hasOwn(stored(target.matchUpId), key)).toBe(true);
      const checkWriter = watchWriter(writer);
      const written = apply(target.matchUpId, { matchUpStatus, winningSide });
      checkWriter();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      for (const key of fields) {
        if (key === 'winningSide' && draw === TEAM && winningSide) expect(written.winningSide).toBe(winningSide);
        else expect(Object.hasOwn(written, key), key).toBe(false);
      }
    });
  });

  it.each([DEFAULTED, WALKOVER] as const)(
    `${writer} leaves a pending %s unscored when propagation is enabled`,
    (matchUpStatus) => {
      const { target, winningSide } = targetFor(SINGLE_ELIMINATION, matchUpStatus);
      const checkWriter = watchWriter(writer);
      const written = apply(target.matchUpId, toEngineOutcome({ matchUpStatus, winningSide }), true);
      checkWriter();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expect(written).not.toHaveProperty('winningSide');
      expect(written).not.toHaveProperty('score');
    },
  );

  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    `${writer} keeps an older blank on a dialog %s`,
    (matchUpStatus) => {
      const target = opening(SINGLE_ELIMINATION);
      const blank = { scoreStringSide1: '', scoreStringSide2: '' };
      target.score = { ...blank };
      const checkWriter = watchWriter(writer);
      const written = apply(target.matchUpId, toEngineOutcome({ matchUpStatus }));
      checkWriter();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expect(written.score).toStrictEqual(blank);
    },
  );
}

it('keeps the played set on a pending default submitted by the dialog', () => {
  const { target, winningSide } = targetFor(SINGLE_ELIMINATION, DEFAULTED);
  const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
  const checkWriter = watchWriter('native');
  const outcome = toEngineOutcome({ matchUpStatus: DEFAULTED, winningSide, sets: structuredClone(sets) });
  const written = apply(target.matchUpId, outcome);
  checkWriter();
  expect(written.matchUpStatus).toBe(DEFAULTED);
  expect(written).not.toHaveProperty('winningSide');
  expect(written.score?.sets).toStrictEqual(sets);
  expect(written.score?.scoreStringSide1).toBe('3-1');
  expect(written.score?.scoreStringSide2).toBe('1-3');
});

function played(status: typeof COMPLETED | typeof IN_PROGRESS) {
  const { matchUpId } = opening(SINGLE_ELIMINATION);
  const complete = status === COMPLETED;
  const sets = complete
    ? [
        { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 },
        { setNumber: 2, side1Score: 6, side2Score: 1, winningSide: 1 },
      ]
    : [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
  const outcome = toEngineOutcome({ matchUpStatus: status, winningSide: complete ? 1 : undefined, sets });
  const target = apply(matchUpId, outcome);
  expect(target.matchUpStatus).toBe(status);
  expect(target.score?.scoreStringSide1).toBe(complete ? '6-1 6-1' : '3-1');
  return target;
}

for (const status of [COMPLETED, IN_PROGRESS] as const) {
  it.each(['clear', DOUBLE_WALKOVER] as const)(`removes the played score on ${status} via a dialog %s`, (action) => {
    const { matchUpId } = played(status);
    const clear = action === 'clear';
    const outcome = toEngineOutcome(clear ? { cleared: true } : { matchUpStatus: DOUBLE_WALKOVER });
    if (clear) expect(outcome).toStrictEqual({ score: { sets: [] }, clearStatusCodes: true });
    const target = apply(matchUpId, outcome);
    expect(target.matchUpStatus).toBe(clear ? TO_BE_PLAYED : DOUBLE_WALKOVER);
    expect(target.winningSide).toBeUndefined();
    expect(target.score?.sets ?? []).toEqual([]);
    expect(target.score?.scoreStringSide1 ?? '').toBe('');
    expect(target.score?.scoreStringSide2 ?? '').toBe('');
    expect(target.score?.side1PointScore).toBeUndefined();
    expect(target.score?.side2PointScore).toBeUndefined();
  });
}

it.each(['native', 'old'] as const)(
  '%s keeps the completed score on a double default with no replacement score',
  (writer) => {
    const target = played(COMPLETED);
    const before = structuredClone(target.score);
    const checkWriter = watchWriter(writer);
    const written = apply(target.matchUpId, toEngineOutcome({ matchUpStatus: DOUBLE_DEFAULT }));
    checkWriter();
    expect(written.matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(written.winningSide).toBeUndefined();
    expect(written.score).toStrictEqual(before);
  },
);

it('distinguishes empty input from sets, points including zero and either nonempty string', () => {
  expect(noScoreSubmitted()).toBe(true);
  expect(noScoreSubmitted({})).toBe(true);
  expect(noScoreSubmitted({ sets: [], scoreStringSide1: '', scoreStringSide2: '' })).toBe(true);
  expect(noScoreSubmitted({ sets: [{ side1Score: 0, side2Score: 0 }] })).toBe(false);
  expect(noScoreSubmitted({ side1PointScore: 0 })).toBe(false);
  expect(noScoreSubmitted({ sets: [], side2PointScore: '15' })).toBe(false);
  expect(noScoreSubmitted({ scoreStringSide1: '2-1' })).toBe(false);
  expect(noScoreSubmitted({ scoreStringSide2: '1-2' })).toBe(false);
});
