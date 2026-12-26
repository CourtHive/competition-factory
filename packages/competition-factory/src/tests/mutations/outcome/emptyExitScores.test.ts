import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { noScoreSubmitted } from '@Mutate/matchUps/outcome/noScoreSubmitted';
import { toEngineOutcome } from '../../../scoreEntryState/engineOutcome';
import { writtenScore } from '@Mutate/matchUps/outcome/plan/resultOps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import * as writes from '@Mutate/matchUps/outcome/write';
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
  RETIRED,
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

const values = ['matchUpValue', 'setValue', 'scoreValue'] as const;
function opening(draw: (typeof draws)[number], value?: (typeof values)[number]): MatchUp {
  const tieFormat = value && {
    winCriteria: { aggregateValue: true },
    collectionDefinitions: [
      {
        collectionId: 'singles',
        collectionName: 'Singles',
        matchUpType: 'SINGLES',
        matchUpCount: 3,
        matchUpFormat: 'SET3-S:6/TB7',
        [value]: 1,
      },
    ],
  };
  const profile =
    draw === TEAM
      ? { eventType: TEAM, drawType: SINGLE_ELIMINATION, drawSize: 4, ...(tieFormat && { tieFormat }) }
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
  return first;
}

function targetFor(draw: (typeof draws)[number], status: MatchUpStatusUnion) {
  const match = opening(draw);
  const first = draw === TEAM ? match.tieMatchUps![0] : match;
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
    `${writer} meets an older blank on a dialog %s`,
    (matchUpStatus) => {
      const target = opening(SINGLE_ELIMINATION);
      const blank = { scoreStringSide1: '', scoreStringSide2: '' };
      target.score = { ...blank };
      const checkWriter = watchWriter(writer);
      const written = apply(target.matchUpId, toEngineOutcome({ matchUpStatus }));
      checkWriter();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expect(written.score).toStrictEqual(emptied(writer, blank));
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
    const { score, ...omitted } = toEngineOutcome({ matchUpStatus: DOUBLE_DEFAULT });
    expect(score).toStrictEqual({ sets: [] });
    const written = apply(target.matchUpId, omitted);
    checkWriter();
    expect(written.matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(written.winningSide).toBeUndefined();
    expect(written.score).toStrictEqual(before);
  },
);

const dialogEmpty = { scoreStringSide1: '', scoreStringSide2: '', sets: [] };
const resetStrings = { scoreStringSide1: '', scoreStringSide2: '' };

const singleExits = [WALKOVER, DEFAULTED, RETIRED] as const;

// The older writer leaves its reset strings on an exit that replaced a score. The planner stores no score there.
const emptied = (writer: string, left: object) => (writer === 'old' ? left : undefined);

function ordinaryMatch() {
  const first = opening(SINGLE_ELIMINATION);
  const sides = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((match) => match.matchUpId === first.matchUpId)!.sides!;
  expect(sides.filter((side) => side.participantId)).toHaveLength(2);
  return first;
}

const resultFields = ['score', 'winningSide', 'matchUpFormat'] as const;

function seedUnsetFields(target: MatchUp) {
  Object.assign(target, { score: target.score, matchUpFormat: undefined, winningSide: target.winningSide });
  const raw = stored(target.matchUpId);
  for (const field of resultFields) expect(Object.hasOwn(raw, field), field).toBe(true);
  expect(raw.matchUpFormat).toBeUndefined();
}

function expectUnscored(target: MatchUp, winner?: number) {
  const raw = stored(target.matchUpId);
  expect(Object.hasOwn(raw, 'score')).toBe(false);
  expect(Object.hasOwn(raw, 'matchUpFormat')).toBe(false);
  expect(Object.hasOwn(raw, 'winningSide')).toBe(winner !== undefined);
  expect(raw.winningSide).toBe(winner);
}

function expectAdvanced(source: MatchUp, winningSide: 1 | 2) {
  expect(source.winningSide).toBe(winningSide);
  const position = source.drawPositions![winningSide - 1];
  expect(position).toBeDefined();
  expect(stored(source.winnerMatchUpId!).drawPositions?.filter(Boolean)).toStrictEqual([position]);
}

for (const writer of ['native', 'old'] as const) {
  describe.each(singleExits)(`${writer} writes an ordinary %s with both players present`, (matchUpStatus) => {
    it.each(['dialog', 'omitted', 'strings'] as const)('advances the winner without a score key for %s', (input) => {
      const first = ordinaryMatch();
      expect(Object.hasOwn(first, 'score')).toBe(false);
      const { score, ...award } = toEngineOutcome({ matchUpStatus, winningSide: 2 });
      expect(score).toStrictEqual({ sets: [] });
      const outcome = {
        dialog: { ...award, score },
        omitted: award,
        strings: { ...award, score: { ...resetStrings } },
      }[input];
      const check = watchWriter(writer);
      const written = apply(first.matchUpId, outcome);
      check();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expect(Object.hasOwn(written, 'score')).toBe(false);
      expectAdvanced(written, 2);
    });

    it('drops inherited undefined keys and writes the new winner', () => {
      const first = ordinaryMatch();
      seedUnsetFields(first);
      const check = watchWriter(writer);
      const written = apply(first.matchUpId, toEngineOutcome({ matchUpStatus, winningSide: 1 }));
      check();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expectUnscored(written, 1);
      expectAdvanced(written, 1);
    });

    it('receives 3–1 on an unplayed match and discards the games only for a walkover', () => {
      const first = ordinaryMatch();
      expect(Object.hasOwn(first, 'score')).toBe(false);
      const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
      const outcome = toEngineOutcome({ matchUpStatus, winningSide: 1, sets: structuredClone(sets) });
      const check = watchWriter(writer);
      const written = apply(first.matchUpId, outcome);
      check();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expectAdvanced(written, 1);
      if (matchUpStatus === WALKOVER) expect(Object.hasOwn(written, 'score')).toBe(false);
      else expect(written.score).toStrictEqual({ sets, scoreStringSide1: '3-1', scoreStringSide2: '1-3' });
    });

    it.each(['empty', 'omitted'] as const)('changes IN_PROGRESS at 3–1 with the score %s', (input) => {
      const target = played(IN_PROGRESS);
      const before = structuredClone(target.score);
      const { score, ...award } = toEngineOutcome({ matchUpStatus, winningSide: 1 });
      expect(score).toStrictEqual({ sets: [] });
      expect(Object.hasOwn(award, 'score')).toBe(false);
      const check = watchWriter(writer);
      const written = apply(target.matchUpId, input === 'empty' ? { ...award, score } : award);
      check();
      expect(written.matchUpStatus).toBe(matchUpStatus);
      expectAdvanced(written, 1);
      const reset = matchUpStatus === WALKOVER ? resetStrings : input === 'empty' && dialogEmpty;
      const expected = reset ? emptied(writer, reset) : before;
      expect(Object.hasOwn(written, 'score')).toBe(!!expected);
      expect(written.score).toStrictEqual(expected);
    });
  });

  it.each([SINGLE_ELIMINATION, TEAM] as const)(
    `${writer} sends 3–1 with a new %s double default and keeps it only on the line`,
    (draw) => {
      const { target } = targetFor(draw, DOUBLE_DEFAULT);
      expect(Object.hasOwn(target, 'score')).toBe(false);
      const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
      const outcome = toEngineOutcome({ matchUpStatus: DOUBLE_DEFAULT, sets: structuredClone(sets) });
      const check = watchWriter(writer);
      const written = apply(target.matchUpId, outcome);
      check();
      expect(written.matchUpStatus).toBe(DOUBLE_DEFAULT);
      expect(Object.hasOwn(written, 'winningSide')).toBe(false);
      if (draw === TEAM)
        expect(written.score).toStrictEqual({ sets, scoreStringSide1: '3-1', scoreStringSide2: '1-3' });
      else expect(Object.hasOwn(written, 'score')).toBe(false);
    },
  );

  it.each([DEFAULTED, RETIRED] as const)(`${writer} meets an older blank with unset sets on %s`, (matchUpStatus) => {
    const first = ordinaryMatch();
    const blank = { ...resetStrings, sets: undefined };
    first.score = { ...blank };
    seedUnsetFields(first);
    const check = watchWriter(writer);
    const written = apply(first.matchUpId, toEngineOutcome({ matchUpStatus, winningSide: 2 }));
    check();
    expect(written.matchUpStatus).toBe(matchUpStatus);
    expect(written.score).toStrictEqual(emptied(writer, blank));
    expect(Object.hasOwn(written, 'matchUpFormat')).toBe(false);
    expectAdvanced(written, 2);
  });

  it(`${writer} repeats an unscored walkover after the winner has played on`, () => {
    const first = ordinaryMatch();
    const main = storedDraw().structures!.find((s) => s.structureName === 'Main')!;
    const second = matchUpsOf(main)!.find(
      (m) => m.matchUpId !== first.matchUpId && m.winnerMatchUpId === first.winnerMatchUpId,
    )!;
    const award = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
    const written = apply(first.matchUpId, award);
    expect(Object.hasOwn(written, 'score')).toBe(false);
    apply(second.matchUpId, { winningSide: 1 });
    const next = apply(first.winnerMatchUpId!, { winningSide: 1 });
    const positions = structuredClone(next.drawPositions);
    seedUnsetFields(stored(first.matchUpId));
    const check = watchWriter(writer);
    const repeated = apply(first.matchUpId, toEngineOutcome(award));
    check();
    expect(repeated.matchUpStatus).toBe(WALKOVER);
    expectUnscored(repeated, 1);
    expect(stored(next.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      drawPositions: positions,
    });
  });

  it.each([SINGLE_ELIMINATION, TEAM] as const)(
    `${writer} discards submitted points on an unplayed %s walkover without storing a blank`,
    (draw) => {
      const { target, winningSide } = targetFor(draw, WALKOVER);
      seedUnsetFields(target);
      const outcome = toEngineOutcome({ matchUpStatus: WALKOVER, winningSide });
      const score = { ...outcome.score, side1PointScore: 0, side2PointScore: '15' };
      const check = watchWriter(writer);
      const written = apply(target.matchUpId, { ...outcome, score });
      check();
      expect(written.matchUpStatus).toBe(WALKOVER);
      expectUnscored(written, draw === TEAM ? winningSide : undefined);
    },
  );

  it(`${writer} records a TEAM retirement without a line score and still counts the win`, () => {
    const dual = opening(TEAM, 'matchUpValue');
    const line = dual.tieMatchUps![0];
    seedUnsetFields(line);
    const check = watchWriter(writer);
    const written = apply(line.matchUpId, toEngineOutcome({ matchUpStatus: RETIRED, winningSide: 1 }));
    check();
    expect(written.matchUpStatus).toBe(RETIRED);
    expectUnscored(written, 1);
    tally(dual, 1, 0);
  });

  it(`${writer} removes unset fields when an unscored walkover decides the dual`, () => {
    const dual = opening(TEAM, 'matchUpValue');
    const [first, second, third] = dual.tieMatchUps!;
    apply(first.matchUpId, twoSets());
    apply(second.matchUpId, twoSets(2));
    tally(dual, 1, 1);
    seedUnsetFields(stored(third.matchUpId));
    const check = watchWriter(writer);
    const line = apply(third.matchUpId, toEngineOutcome({ matchUpStatus: WALKOVER, winningSide: 1 }));
    check();
    expect(line.matchUpStatus).toBe(WALKOVER);
    expectUnscored(line, 1);
    tally(dual, 2, 1, 1);
  });

  describe.each([COMPLETED, IN_PROGRESS] as const)(`${writer} changes %s to a double walkover`, (prior) => {
    it.each(['dialog', 'omitted'] as const)('leaves the unscored source without a score key for %s', (input) => {
      const first = ordinaryMatch();
      const target = apply(first.matchUpId, prior === COMPLETED ? { winningSide: 1 } : { matchUpStatus: prior });
      expect(target.matchUpStatus).toBe(prior);
      expect(Object.hasOwn(target, 'score')).toBe(false);
      if (prior === COMPLETED) expectAdvanced(target, 1);
      seedUnsetFields(target);
      const { score, ...exit } = toEngineOutcome({ matchUpStatus: DOUBLE_WALKOVER });
      const check = watchWriter(writer);
      const written = apply(first.matchUpId, input === 'dialog' ? { ...exit, score } : exit);
      check();
      expect(written.matchUpStatus).toBe(DOUBLE_WALKOVER);
      expectUnscored(written);
      const next = stored(first.winnerMatchUpId!);
      expect(next.matchUpStatus).toBe(WALKOVER);
      expect(next.drawPositions?.filter(Boolean) ?? []).toStrictEqual([]);
      expect(Object.values(next.sideExitProvenance ?? {})).toEqual([
        expect.objectContaining({ sourceMatchUpId: first.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER }),
      ]);
    });

    it('still resets a real score', () => {
      const { matchUpId } = played(prior);
      const check = watchWriter(writer);
      const written = apply(matchUpId, toEngineOutcome({ matchUpStatus: DOUBLE_WALKOVER }));
      check();
      expect(written.matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(Object.hasOwn(written, 'winningSide')).toBe(false);
      expect(written.score).toStrictEqual(emptied(writer, resetStrings));
    });
  });
}

function twoSets(winningSide = 1) {
  const side1Score = winningSide === 1 ? 6 : 4;
  const side2Score = winningSide === 1 ? 4 : 6;
  const sets = [1, 2].map((setNumber) => ({ setNumber, side1Score, side2Score, winningSide }));
  return toEngineOutcome({ matchUpStatus: COMPLETED, winningSide, sets });
}

function tally(dual: MatchUp, side1Score: number, side2Score: number, winningSide?: number) {
  const held = stored(dual.matchUpId);
  expect(held.matchUpStatus).toBe(winningSide ? COMPLETED : IN_PROGRESS);
  expect(held.winningSide).toBe(winningSide);
  expect(held.score).toStrictEqual({
    scoreStringSide1: `${side1Score}-${side2Score}`,
    scoreStringSide2: `${side2Score}-${side1Score}`,
    sets: [{ side1Score, side2Score, ...(winningSide && { winningSide }) }],
  });
  expect(stored(dual.winnerMatchUpId!).drawPositions!.filter(Boolean)).toStrictEqual(
    winningSide ? [dual.drawPositions![winningSide - 1]] : [],
  );
}

// A played line correction can be recorded on a copy. Check the native score plan on the
// actual view as well as the final stored result, and force the old writer on the live draw separately.
function watchCorrection(writer: 'engine' | 'old', matchUpId: string) {
  if (writer === 'old') return watchWriter('old');
  const plans = vi.spyOn(writes, 'planWrite');
  const live = storedDraw();
  const state = vi.spyOn(stateWriter, 'setMatchUpState');
  return (submitted?: MatchUp['score']) => {
    expect(state.mock.calls.some(([args]) => args.drawDefinition === live)).toBe(false);
    const index = plans.mock.calls.findIndex(([request]) => request.matchUpId === matchUpId);
    expect(index).toBeGreaterThanOrEqual(0);
    const [request, view] = plans.mock.calls[index];
    expect(view.existing.score?.scoreStringSide1).toBe('6-4 6-4');
    const write = plans.mock.results[index].value;
    expect(writtenScore(request, write)).toStrictEqual(submitted);
  };
}

for (const writer of ['engine', 'old'] as const) {
  describe.each(values)(`${writer} on a played line under %s`, (value) => {
    for (const matchUpStatus of [DEFAULTED, DOUBLE_DEFAULT] as const) {
      it.each(['empty', 'omitted'] as const)(`${matchUpStatus} with the score %s`, (submission) => {
        const dual = opening(TEAM, value);
        const [first, second] = dual.tieMatchUps!;
        const before = structuredClone(apply(first.matchUpId, twoSets()).score);
        apply(second.matchUpId, twoSets());
        const prior = { matchUpValue: [2, 0], setValue: [4, 0], scoreValue: [24, 16] }[value];
        tally(dual, prior[0], prior[1]);

        const winningSide = matchUpStatus === DEFAULTED ? 1 : undefined;
        const { score, ...bare } = toEngineOutcome({ matchUpStatus, winningSide });
        const empty = submission === 'empty';
        const check = watchCorrection(writer, first.matchUpId);
        const line = apply(first.matchUpId, empty ? { ...bare, score } : bare);
        check(empty ? dialogEmpty : undefined);
        expect(line.matchUpStatus).toBe(matchUpStatus);
        expect(line.winningSide).toBe(winningSide);
        expect(line.score).toStrictEqual(empty ? emptied(writer, dialogEmpty) : before);
        if (value === 'matchUpValue') tally(dual, winningSide ? 2 : 1, 0);
        else if (!empty) tally(dual, prior[0], prior[1]);
        else if (value === 'setValue') tally(dual, 2, 0);
        else tally(dual, 12, 8);
      });
    }
  });

  it(`${writer} replaces the advanced team when a default changes the deciding line`, () => {
    const dual = opening(TEAM, 'matchUpValue');
    const [first, second, third] = dual.tieMatchUps!;
    apply(first.matchUpId, twoSets());
    apply(second.matchUpId, twoSets());
    apply(third.matchUpId, twoSets(2));
    tally(dual, 2, 1, 1);
    const check = watchCorrection(writer, first.matchUpId);
    const line = apply(first.matchUpId, toEngineOutcome({ matchUpStatus: DEFAULTED, winningSide: 2 }));
    check(dialogEmpty);
    expect([line.matchUpStatus, line.winningSide]).toStrictEqual([DEFAULTED, 2]);
    expect(line.score).toStrictEqual(emptied(writer, dialogEmpty));
    tally(dual, 1, 2, 2);
  });
}

for (const writer of ['native', 'old'] as const) {
  it(`${writer} replaces stored games on a pending default with an explicit empty submission`, () => {
    const { target, winningSide } = targetFor(SINGLE_ELIMINATION, DEFAULTED);
    target.score = {
      sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }],
      scoreStringSide1: '3-1',
      scoreStringSide2: '1-3',
    };
    const check = watchWriter(writer);
    const written = apply(target.matchUpId, toEngineOutcome({ matchUpStatus: DEFAULTED, winningSide }));
    check();
    expect(written.matchUpStatus).toBe(DEFAULTED);
    expect(written.score).toStrictEqual(emptied(writer, dialogEmpty));
  });

  it.each([...statuses, TO_BE_PLAYED] as const)(
    `${writer} replaces a completed singles score on an empty dialog %s`,
    (matchUpStatus) => {
      const { matchUpId } = played(COMPLETED);
      const winningSide = matchUpStatus === WALKOVER || matchUpStatus === DEFAULTED ? 1 : undefined;
      const outcome = toEngineOutcome(
        matchUpStatus === TO_BE_PLAYED ? { cleared: true } : { matchUpStatus, winningSide },
      );
      const check = watchWriter(writer);
      const target = apply(matchUpId, outcome);
      check();
      expect(target.matchUpStatus).toBe(matchUpStatus);
      expect(target.winningSide).toBe(winningSide);
      const walkover = matchUpStatus === WALKOVER || matchUpStatus === DOUBLE_WALKOVER;
      const left = walkover ? resetStrings : dialogEmpty;
      expect(target.score).toStrictEqual(matchUpStatus === TO_BE_PLAYED ? left : emptied(writer, left));
    },
  );

  it(`${writer} discards submitted games on a new TEAM double walkover without creating a score`, () => {
    const dual = opening(TEAM, 'matchUpValue');
    const line = dual.tieMatchUps![0];
    const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
    const outcome = toEngineOutcome({ matchUpStatus: DOUBLE_WALKOVER, sets });
    expect(Object.hasOwn(line, 'score')).toBe(false);
    const check = watchWriter(writer);
    const written = apply(line.matchUpId, outcome);
    check();
    expect(written.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(Object.hasOwn(written, 'score')).toBe(false);
    tally(dual, 0, 0);
  });
}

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
