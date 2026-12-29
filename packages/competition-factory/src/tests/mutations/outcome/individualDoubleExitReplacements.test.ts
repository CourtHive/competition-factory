import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDeepStrictEqual } from 'node:util';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, drawId, expectRestored, frozenInstant, snapshot, stored } from './clearRecord';

// constants and types
import {
  ABANDONED,
  BYE,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { INVALID_VALUES, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { DrawTypeUnion, MatchUp } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function submit(doubleExitPropagateBye: boolean, propagateExitStatus?: boolean, allowChangePropagation = false) {
  return (matchUpId: string, result: MatchUpOutcome) => {
    const { stack, ...answer } = engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome: structuredClone(result),
      ...(propagateExitStatus !== undefined && { propagateExitStatus }),
      ...(allowChangePropagation && { allowChangePropagation }),
      policyDefinitions: { progression: { doubleExitPropagateBye } },
    });
    expect(answer.success, JSON.stringify(answer.error)).toBe(true);
    return answer;
  };
}

function checkCorrection(standing: ReturnType<typeof snapshot>, expected: unknown, apply: () => unknown) {
  checkChange(expected, apply);
  expectRestored(standing);
}

function checkChange(expected: unknown, apply: () => unknown) {
  const prior = snapshot();
  const changed = new Set<string>();
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_DRAW_DEFINITION]: () => changed.add('draw'),
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
    },
  });
  const old = vi.spyOn(writer, 'setMatchUpState');
  const copied = vi.spyOn(recording, 'recordWholeCall');
  expect(apply()).toStrictEqual(expected);
  expect(changed.has('draw')).toBe(true);
  for (const [key, { content }] of snapshot().entities) {
    if (key.startsWith('match ') && !isDeepStrictEqual(content, prior.entities.get(key)?.content))
      expect(changed.has(key.slice(6)), key).toBe(true);
  }
  expect(copied).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
}

// The semifinal already has a result. The other side of the draw
// still has to lose the old exit, including its copy beyond the BYE.
for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const matchUpStatus of [DEFAULTED, WALKOVER] as const) {
    it(`${eventType} withdraws a carried ${matchUpStatus} past a BYE when the semifinal holds the winner`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: DOUBLE_ELIMINATION, drawId, drawSize: 8, participantsCount: 6 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 79000022, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (stage: typeof main, round: number, position: number) =>
        matchUpsOf(stage)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
      const source = at(main, 1, 3);
      const held = at(main, 2, 2);
      const next = at(main, 1, 2);
      const bye = at(back, 1, 1);
      const waiting = at(back, 2, 1);
      const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome!;
      const award = () => submit(true, false)(held, { matchUpStatus: DEFAULTED, winningSide: 2 });
      const finish = () => submit(true)(next, { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } });
      const start = structuredClone(storedRecord());
      expect(submit(true)(source, played)).toStrictEqual({ success: true, context: {} });
      award();
      const standing = snapshot();
      const last = finish();
      const final = snapshot();

      expect(engine.setState(start).success).toBe(true);
      const code = matchUpStatus === DEFAULTED ? 'DM' : 'W1';
      submit(true, true)(source, { matchUpStatus, winningSide: 2, sideStatusCodes: { 1: code } });
      award();
      expect(stored(bye).matchUpStatus).toBe(BYE);
      expect(stored(waiting).matchUpStatus).toBe(matchUpStatus);
      expect(stored(waiting).sideStatusCodes).toStrictEqual({ 2: code });
      // A local update of the same winner returns success without placement context.
      checkCorrection(standing, { success: true }, () => submit(true)(source, played));
      expect(stored(bye)).not.toHaveProperty('sideExitProvenance');
      expect(stored(waiting)).not.toHaveProperty('sideExitProvenance');
      expect(stored(waiting)).not.toHaveProperty('sideStatusCodes');
      checkCorrection(final, last, finish);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it(`${eventType} removes the earlier award in the loser draw when the winner has already played again`, () => {
    setClock(frozenInstant);
    const drawProfiles = [{ eventType, drawType: DOUBLE_ELIMINATION, drawId, drawSize: 8, participantsCount: 8 }];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 85000006, setState: true }).success).toBe(true);
    const [main, back] = draw().structures!;
    const at = (round: number, position: number) =>
      matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
    const source = at(1, 4);
    const other = at(1, 3);
    const semi = at(2, 2);
    const loser = matchUpsOf(back)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!.matchUpId;
    const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome!;
    const finish = () => {
      submit(true, false)(other, { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } });
      submit(true, true)(at(1, 2), { matchUpStatus: DOUBLE_WALKOVER });
      submit(true)(semi, { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } });
    };
    const start = structuredClone(storedRecord());
    submit(true, true)(source, played);
    finish();
    const standing = snapshot();
    expect(stored(loser).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(engine.setState(start).success).toBe(true);
    submit(true, true)(source, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
    finish();
    expect(stored(loser).matchUpStatus).toBe(DEFAULTED);
    expect(stored(loser).winningSide).toBe(1);
    checkCorrection(standing, { success: true }, () => submit(true, true)(source, played));
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const retire of [false, true]) {
    it(`${eventType} keeps the opposite default after a ${retire ? 'retirement' : 'played score'} takes back a carried walkover`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: DOUBLE_ELIMINATION, drawId, drawSize: 8, participantsCount: 8 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 79000747, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (r: number, p: number) =>
        matchUpsOf(main)!.find((m) => m.roundNumber === r && m.roundPosition === p)!.matchUpId;
      const source = at(1, 3);
      const peer = at(1, 4);
      const semi = at(2, 2);
      const loser = matchUpsOf(back)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!.matchUpId;
      const replacement: MatchUpOutcome = retire
        ? { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' }, score: { sets: [] } }
        : mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome!;
      const enter = () => submit(true, retire ? undefined : false)(source, replacement);
      const finish = () => {
        submit(true, true)(peer, { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
        submit(true)(semi, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
      };
      const start = structuredClone(storedRecord());
      enter();
      finish();
      const standing = snapshot();
      expect(stored(loser).sideStatusCodes).toStrictEqual({ 2: 'DM' });
      expect(engine.setState(start).success).toBe(true);
      submit(true, true)(source, { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
      finish();
      expect(stored(loser).matchUpStatus).toBe(DOUBLE_WALKOVER);
      checkCorrection(standing, { success: true }, enter);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const empty of [false, true]) {
    it(`${eventType} replaces played points with a carried walkover beside another walkover, empty score ${empty}`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: DOUBLE_ELIMINATION, drawId, drawSize: 8, participantsCount: 8 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 79000369, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (r: number, p: number) =>
        matchUpsOf(main)!.find((m) => m.roundNumber === r && m.roundPosition === p)!.matchUpId;
      const source = at(1, 3);
      const peer = at(1, 4);
      const semi = at(2, 2);
      const loser = matchUpsOf(back)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!.matchUpId;
      const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome!;
      const enter = () =>
        submit(true, true)(source, {
          matchUpStatus: WALKOVER,
          winningSide: 1,
          sideStatusCodes: { 2: 'W1' },
          ...(empty && { score: { sets: [] } }),
        });
      submit(true, true)(peer, { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } });
      const start = structuredClone(storedRecord());
      const expected = enter();
      submit(true)(semi, played);
      const standing = snapshot();
      expect(stored(loser).matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(stored(source)).not.toHaveProperty('score');
      expect(engine.setState(start).success).toBe(true);
      submit(true)(source, played);
      submit(true)(semi, played);
      expect(stored(loser).matchUpStatus).toBe(WALKOVER);
      checkCorrection(standing, expected, enter);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const matchUpStatus of [CANCELLED, ABANDONED] as const) {
    it(`${eventType} takes back a carried walkover past two BYEs when the next award led to ${matchUpStatus}`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: FEED_IN_CHAMPIONSHIP, drawId, drawSize: 8, participantsCount: 6 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 85000224, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (stage: typeof main, r: number, p = 1) =>
        matchUpsOf(stage)!.find((m) => m.roundNumber === r && m.roundPosition === p)!.matchUpId;
      const source = at(main, 1, 2);
      const award = at(back, 3);
      const final = at(back, 4);
      const replace = () =>
        submit(false, false)(source, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      const finish = () => {
        submit(false, false)(at(main, 2), { matchUpStatus: WALKOVER, winningSide: 2 });
        submit(false, true)(at(main, 1, 3), { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } });
        submit(false)(at(main, 3), { matchUpStatus: WALKOVER, winningSide: 2 });
      };
      const start = structuredClone(storedRecord());
      replace();
      finish();
      const standing = snapshot();
      expect(stored(award).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(engine.setState(start).success).toBe(true);
      submit(false, true)(source, { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
      finish();
      expect(stored(award).matchUpStatus).toBe(WALKOVER);
      submit(false)(final, { matchUpStatus });
      checkCorrection(standing, { success: true }, replace);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const matchUpStatus of [CANCELLED, ABANDONED] as const) {
    it(`${eventType} reopens the final after ${matchUpStatus} when a second exit removes its finalist`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: COMPASS, drawId, drawSize: 8, participantsCount: 8 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 85000800, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (stage: typeof main, r: number, p = 1) =>
        matchUpsOf(stage)!.find((m) => m.roundNumber === r && m.roundPosition === p)!.matchUpId;
      const source = at(main, 1, 4);
      const award = at(back, 1, 2);
      const final = at(back, 2);
      const played = (winningSide: number) =>
        mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome!;
      const replace = (first = false) =>
        submit(true, true)(source, {
          matchUpStatus: DEFAULTED,
          winningSide: 2,
          sideStatusCodes: { 1: 'DM' },
          ...(first && { score: played(2).score }),
        });
      const finish = () => {
        submit(true, false)(at(main, 2, 2), { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } });
        submit(true)(at(main, 1, 2), played(2));
        submit(true, true)(at(back, 1), { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
      };
      submit(true)(at(main, 1), played(1));
      submit(true, true)(at(main, 1, 3), { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } });
      const start = structuredClone(storedRecord());
      // A default with no new score retains the points already played.
      const expected = replace(true);
      finish();
      const standing = snapshot();
      expect(stored(award).matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(engine.setState(start).success).toBe(true);
      submit(true)(source, played(2));
      finish();
      expect(stored(award).matchUpStatus).toBe(WALKOVER);
      submit(true)(final, { matchUpStatus });
      checkCorrection(standing, expected, replace);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const matchUpStatus of [CANCELLED, ABANDONED] as const) {
    it(`${eventType} clears a walkover that sent the other player to a final marked ${matchUpStatus}`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: COMPASS, drawId, drawSize: 8, participantsCount: 8 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 87000736, setState: true }).success).toBe(true);
      const [main, back] = draw().structures!;
      const at = (stage: typeof main, r: number, p = 1) =>
        matchUpsOf(stage)!.find((m) => m.roundNumber === r && m.roundPosition === p)!.matchUpId;
      const source = at(main, 1);
      const final = at(back, 2);
      const match = at(back, 1);
      for (const p of [2, 3, 4]) submit(true)(at(main, 1, p), { winningSide: 2 });
      submit(true, true)(at(back, 1, 2), { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
      const standing = snapshot();
      submit(true, true)(source, {
        matchUpStatus: WALKOVER,
        winningSide: 2,
        sideStatusCodes: { 1: 'W1' },
        score: { sets: [] },
      });
      expect(stored(match).matchUpStatus).toBe(WALKOVER);
      submit(true, true)(final, { matchUpStatus });
      checkCorrection(standing, { success: true, connectedStructures: undefined }, () => submit(true)(source, clear));
    });
  }
}

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

const replacements: MatchUpOutcome[] = [
  clear,
  { winningSide: 1 },
  { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } },
  { matchUpStatus: ABANDONED },
  { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } },
];

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const drawType of [SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION] as const) {
    for (const status of [CANCELLED, ABANDONED] as const) {
      it.each(replacements)(
        `${eventType} ${drawType} with a ${status} final after an award, replace the double default with %j`,
        (outcome) => {
          setClock(frozenInstant);
          const drawProfiles = [{ eventType, drawType, drawId, drawSize: 8, participantsCount: 5 }];
          expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 12, setState: true }).success).toBe(true);
          const start = structuredClone(storedRecord());
          const main = matchUpsOf(draw().structures![0])!;
          const at = (round: number, position: number) =>
            main.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
          const source = at(1, 2),
            semifinal = at(2, 1),
            final = at(3, 1);
          const enter = submit(status === ABANDONED);
          const calledOff = { matchUpStatus: status, matchUpStatusCode: 'OA' };
          const stays = outcome.matchUpStatus === DOUBLE_WALKOVER;
          const expected = outcome.matchUpStatus === TO_BE_PLAYED ? { success: true } : enter(source, outcome);
          if (stays) enter(final, calledOff);
          const standing = snapshot();

          expect(engine.setState(start).success).toBe(true);
          enter(source, { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } });
          expect(stored(semifinal)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1, drawPositions: [1] });
          expect(Object.values(stored(semifinal).sideExitProvenance ?? {})).toContainEqual({
            sourceMatchUpId: source,
            previousMatchUpStatus: DOUBLE_DEFAULT,
            matchUpStatus: DEFAULTED,
          });
          enter(final, calledOff);
          expect(stored(final)).toMatchObject({ ...calledOff, drawPositions: [1] });
          checkCorrection(standing, expected, () => enter(source, outcome));
        },
      );
    }
  }
}

const corrections: MatchUpOutcome[] = [
  clear,
  { winningSide: 1 },
  { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } },
];

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const doubleExitPropagateBye of [true, false]) {
    for (const fromBackdraw of [false, true]) {
      it.each(corrections)(
        `${eventType} replaces a coded double walkover with %j before the final, from ${fromBackdraw ? 'the backdraw' : 'the main draw'}, BYE ${doubleExitPropagateBye}`,
        (outcome) => {
          setClock(frozenInstant);
          const drawProfiles = [{ eventType, drawType: DOUBLE_ELIMINATION, drawId, drawSize: 4, participantsCount: 3 }];
          expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 12, setState: true }).success).toBe(true);
          const main = matchUpsOf(draw().structures![0])!;
          const opening = main.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!.matchUpId;
          const lastMain = main.find((m) => m.roundNumber === 2)!.matchUpId;
          const back = draw().structures!.find((s) => s.structureName === 'Backdraw')!;
          const source = fromBackdraw ? matchUpsOf(back)!.find((m) => m.roundNumber === 2)!.matchUpId : lastMain;
          const award = main.find((m) => m.roundNumber === 3)!.matchUpId;
          const enter = submit(doubleExitPropagateBye, true);
          enter(opening, { winningSide: 1 });
          if (fromBackdraw) enter(lastMain, { winningSide: 1 });
          const start = structuredClone(storedRecord());
          const expected = outcome.matchUpStatus === TO_BE_PLAYED ? { success: true } : enter(source, outcome);
          const standing = snapshot();
          expect(engine.setState(start).success).toBe(true);
          enter(source, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
          expect(stored(award)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: fromBackdraw ? 2 : 1 });
          expect(stored(source).sideStatusCodes).toStrictEqual({ 1: 'WOWO', 2: 'WOWO' });
          checkCorrection(standing, expected, () => enter(source, outcome));
        },
      );
    }
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it(`${eventType} leaves a hand BYE in place when the loser comes to its other seat`, () => {
    setClock(frozenInstant);
    const drawProfiles = [{ eventType, drawType: COMPASS, drawId, drawSize: 8, participantsCount: 7 }];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 12, setState: true }).success).toBe(true);
    const east = draw().structures!.find((s) => s.structureName === 'East')!;
    const north = draw().structures!.find((s) => s.structureName === 'North')!;
    const at = (round: number, position: number) =>
      matchUpsOf(east)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
    const place = () =>
      expect(engine.assignDrawPositionBye({ drawId, structureId: north.structureId, drawPosition: 2 }).success).toBe(
        true,
      );
    const source = at(2, 2);
    submit(false)(at(1, 3), { winningSide: 1 });
    submit(false, true)(at(1, 4), { winningSide: 2 });
    const start = structuredClone(storedRecord());
    // The seat opens for a hand placement once play is called off.
    submit(false, false)(source, { matchUpStatus: CANCELLED });
    place();
    submit(false, false)(source, clear);
    const win = () => submit(false, false)(source, { winningSide: 1 });
    const expected = win();
    const standing = snapshot();
    expect(engine.setState(start).success).toBe(true);
    submit(false, true)(source, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
    place();
    checkCorrection(standing, expected, win);
  });

  it(`${eventType} clears a double exit beside a hand BYE without withdrawing the other loser`, () => {
    setClock(frozenInstant);
    const drawProfiles = [{ eventType, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawId, drawSize: 8 }];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 12, setState: true }).success).toBe(true);
    const [main, consolation] = draw().structures!;
    const at = (pos: number) =>
      matchUpsOf(main)!.find((m) => m.roundNumber === 1 && m.roundPosition === pos)!.matchUpId;
    const source = at(2),
      neighbor = at(1);
    submit(true, true)(neighbor, { matchUpStatus: ABANDONED });
    expect(
      engine.assignDrawPositionBye({ drawId, structureId: consolation.structureId, drawPosition: 1 }).success,
    ).toBe(true);
    const start = structuredClone(storedRecord());
    const opposite = () =>
      submit(true)(neighbor, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
    opposite();
    const standing = snapshot();
    expect(engine.setState(start).success).toBe(true);
    submit(true, true)(source, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
    opposite();
    checkCorrection(standing, { success: true }, () => submit(true)(source, clear));
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each([false, true])(
    `${eventType} keeps a hand BYE when a double exit changes label, opposite player present %s`,
    (occupied) => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: CURTIS_CONSOLATION, drawId, drawSize: 8, participantsCount: 5 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 12, setState: true }).success).toBe(true);
      const main = matchUpsOf(draw().structures![0])!;
      const at = (round: number, pos: number) =>
        main.find((m) => m.roundNumber === round && m.roundPosition === pos)!.matchUpId;
      const source = at(2, 1),
        peer = at(2, 2);
      const playOff = draw().structures!.find((s) => s.structureName === 'Play Off')!;
      submit(false, false)(at(1, 2), { winningSide: 2 });
      const start = structuredClone(storedRecord());
      const receiver = matchUpsOf(playOff)![0].matchUpId;
      const place = () => {
        expect(
          engine.assignDrawPositionBye({ drawId, structureId: playOff.structureId, drawPosition: 1 }).success,
        ).toBe(true);
        if (!occupied) return;
        const receipt = structuredClone(stored(receiver).sideExitProvenance);
        expect(stored(receiver).matchUpStatus).toBe(BYE);
        expect(Object.values(receipt ?? {})).toContainEqual(expect.objectContaining({ sourceMatchUpId: source }));
        const losingPosition = stored(peer).drawPositions![1];
        const player = positionAssignmentsOf(draw().structures![0])!.find(
          (p) => p.drawPosition === losingPosition,
        )!.participantId;
        expect(player).toBeTruthy();
        checkChange({ success: true, context: {} }, () => submit(false, false)(peer, { winningSide: 1 }));
        const placed = draw().structures!.find((s) => s.structureId === playOff.structureId)!;
        expect(positionAssignmentsOf(placed)).toStrictEqual([
          { drawPosition: 1, bye: true },
          { drawPosition: 2, participantId: player },
        ]);
        expect(stored(receiver)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1, 2] });
        expect(stored(receiver).sideExitProvenance).toStrictEqual(receipt);
        expect(stored(receiver)).not.toHaveProperty('winningSide');
        expect(stored(receiver)).not.toHaveProperty('score');
      };
      const walkover = () => submit(false)(source, { matchUpStatus: DOUBLE_WALKOVER });
      const expected = walkover();
      place();
      // Placing the BYE alone leaves the former walkover's scoredTime.
      // Saving a standing result settles that time even with no opponent.
      if (!occupied) submit(false, false)(at(1, 2), { winningSide: 2 });
      expect(stored(receiver).matchUpStatus).toBe(BYE);
      expect(stored(receiver).schedule?.scoredTime).toBeUndefined();
      const standing = snapshot();
      expect(engine.setState(start).success).toBe(true);
      submit(false, true)(source, { matchUpStatus: DOUBLE_DEFAULT });
      place();
      expect(stored(receiver).matchUpStatus).toBe(BYE);
      expect(Object.values(stored(receiver).sideExitProvenance ?? {})).toContainEqual({
        sourceMatchUpId: source,
        previousMatchUpStatus: DOUBLE_DEFAULT,
        matchUpStatus: DEFAULTED,
      });
      checkCorrection(standing, expected, walkover);
    },
  );

  it(`${eventType} removes both propagated BYEs when cancelling an exit with a second award`, () => {
    setClock(frozenInstant);
    const drawProfiles = [
      { eventType, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawId, drawSize: 16, participantsCount: 10 },
    ];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 79000126, setState: true }).success).toBe(true);
    const main = matchUpsOf(draw().structures![0])!;
    const at = (round: number, pos: number) =>
      main.find((m) => m.roundNumber === round && m.roundPosition === pos)!.matchUpId;
    const start = structuredClone(storedRecord());
    const enter = submit(true, true);
    const source = at(1, 2),
      peer = at(2, 2);
    const cancel = () => enter(source, { matchUpStatus: CANCELLED });
    const expected = cancel();
    enter(peer, { matchUpStatus: DOUBLE_DEFAULT });
    const standing = snapshot();
    expect(engine.setState(start).success).toBe(true);
    enter(source, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
    enter(peer, { matchUpStatus: DOUBLE_DEFAULT });
    expect(stored(at(3, 1))).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
    checkCorrection(standing, expected, cancel);
  });
}
for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const status of [CANCELLED, ABANDONED] as const) {
    it(`${eventType} keeps the other semifinal's default code when the final reopens after ${status}`, () => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType: OLYMPIC, drawId, drawSize: 8, participantsCount: 7 }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 87000841, setState: true }).success).toBe(true);
      const east = draw().structures!.find((s) => s.structureName === 'East')!;
      const at = (round: number, position: number) =>
        matchUpsOf(east)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
      const source = at(1, 2),
        peer = at(2, 2),
        final = at(3, 1);
      const north = matchUpsOf(draw().structures!.find((s) => s.structureName === 'North')!)![0].matchUpId;
      const start = structuredClone(storedRecord());
      const enter = submit(true, true, true);
      const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome!;
      const advance = () => enter(source, played);
      const otherHalf = () => {
        submit(true)(at(1, 3), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(true)(at(1, 4), { matchUpStatus: WALKOVER, winningSide: 2 });
        enter(peer, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      };
      otherHalf();
      const expected = advance();
      expect(stored(north).sideStatusCodes).toStrictEqual({ 2: 'DM' });
      const standing = snapshot();
      expect(engine.setState(start).success).toBe(true);
      submit(true)(source, {
        matchUpStatus: DOUBLE_WALKOVER,
        sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' },
        score: { sets: [] },
      });
      otherHalf();
      submit(true, true)(final, { matchUpStatus: status });
      expect(stored(final)).toMatchObject({ matchUpStatus: status, drawPositions: [1, 5] });
      // The BYE relays the loss. Its reason belongs on North only after the BYE leaves.
      expect(stored(peer).sideStatusCodes).toStrictEqual({ 2: 'DM' });
      expect(stored(north).matchUpStatus).toBe(BYE);
      expect(stored(north)).not.toHaveProperty('sideStatusCodes');
      checkCorrection(standing, expected, advance);
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it(`${eventType} keeps the other walkover reason when retirement replaces a double default`, () => {
    setClock(frozenInstant);
    const drawProfiles = [
      { eventType, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawId, drawSize: 8, participantsCount: 6 },
    ];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 87000427, setState: true }).success).toBe(true);
    const [main, consolation] = draw().structures!;
    const at = (round: number, pos: number) =>
      matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === pos)!.matchUpId;
    const source = at(1, 2),
      other = at(1, 3),
      last = at(3, 1);
    const receiver = matchUpsOf(consolation)!.find((m) => m.roundNumber === 2)!.matchUpId;
    const start = structuredClone(storedRecord());
    const enter = submit(true, true);
    const retire: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2, score: { sets: [] } };
    const sibling = () => {
      enter(other, { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' }, score: { sets: [] } });
      submit(true)(at(2, 2), mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome!);
    };
    sibling();
    // The player who still exits keeps the original default reason.
    const expected = enter(source, { ...retire, sideStatusCodes: { 1: 'DM' } });
    expect(stored(receiver).sideStatusCodes).toStrictEqual({ 2: 'W1' });
    const standing = snapshot();
    expect(engine.setState(start).success).toBe(true);
    submit(
      true,
      true,
      true,
    )(source, { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' }, score: { sets: [] } });
    sibling();
    submit(true)(last, { matchUpStatus: CANCELLED, score: { sets: [] } });
    checkCorrection(standing, expected, () => enter(source, retire));
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  const feedSeed = eventType === DOUBLES ? 79000683 : 85000954;
  for (const [drawType, byes, nonRandom] of [
    [FEED_IN_CHAMPIONSHIP_TO_SF, true, feedSeed],
    [COMPASS, false, 85000385],
  ] as const) {
    it(`${eventType} carries a change of reason when the award winner has played on in ${drawType}`, () => {
      const participantsCount = byes ? 5 : 7;
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawType, drawId, drawSize: 8, participantsCount }];
      expect(
        mocks.generateTournamentRecord({
          drawProfiles,
          nonRandom,
          setState: true,
        }).success,
      ).toBe(true);
      const [main, back] = draw().structures!;
      const at = (structure: typeof main, round: number, position = 1) =>
        matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
      const source = at(main, 1, 3);
      const award = at(back, byes ? 2 : 1, 2);
      const final = at(back, byes ? 3 : 2);
      const played = (winningSide: number) =>
        mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome!;
      const finish = () => {
        if (byes) {
          submit(true)(at(main, 2), played(2));
          submit(true)(at(main, 2, 2), played(1));
          submit(true)(final, { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
        } else {
          submit(true)(at(main, 1, 2), played(1));
          submit(true, false)(at(main, 1, 4), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
          submit(true, false)(at(main, 2, 2), {
            matchUpStatus: DEFAULTED,
            winningSide: 1,
            sideStatusCodes: { 2: 'DM' },
          });
          submit(true)(final, { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
        }
      };
      const def: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
      const wo: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
      // Build each standing record independently, then change the first result in both directions.
      const start = structuredClone(storedRecord());
      submit(true, true)(source, def);
      finish();
      expect(stored(award).matchUpStatus).toBe(DEFAULTED);
      const standing = snapshot();
      expect(engine.setState(start).success).toBe(true);
      submit(true, true)(source, wo);
      finish();
      expect(stored(award).matchUpStatus).toBe(WALKOVER);
      const opposite = snapshot();
      checkCorrection(standing, { success: true }, () => submit(true)(source, def));
      checkCorrection(opposite, { success: true }, () => submit(true)(source, wo));
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  const wo1: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
  const wo2: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } };
  const played = (winningSide: number) =>
    mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome!;

  function heldDraw(drawType: DrawTypeUnion, participantsCount: number, nonRandom: number, drawSize = 8) {
    setClock(frozenInstant);
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ eventType, drawType, drawId, drawSize, participantsCount }],
        nonRandom,
        setState: true,
      }).success,
    ).toBe(true);
    const start = structuredClone(storedRecord());
    const [main, back] = draw().structures!;
    const at =
      (structure: typeof main) =>
      (round: number, position = 1) =>
        matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
    return { main: at(main), back: at(back), restart: () => expect(engine.setState(start, false).success).toBe(true) };
  }

  const defaults: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } };
  describe('a player arrives beside the BYE after a double exit', () => {
    for (const settled of [false, true]) {
      it(`${eventType} keeps the final open ${settled ? 'after' : 'before'} an unrelated result settles the exit`, () => {
        const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 109000828);
        const exit = () => submit(false, true)(main(1, 4), { matchUpStatus: DOUBLE_WALKOVER });
        const arrive = () => submit(false, false)(main(1, 3), played(2));
        const prepare = () => {
          exit();
          placeBye(6);
          expect(stored(back(3)).matchUpStatus).toBe(TO_BE_PLAYED);
        };
        const other = () => {
          if (settled) submit(false, false)(main(1), played(1));
        };

        // The BYE can be assigned only while the double exit opens the position.
        // Clear that result, then let the player take the open place first.
        prepare();
        submit(false)(main(1, 4), clear);
        other();
        const expected = arrive();
        exit();
        const standing = snapshot();
        for (const id of [back(1, 2), back(2, 2), back(3)]) expect(stored(id)).not.toHaveProperty('sideExitProvenance');
        const final = stored(back(3));
        expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(final.drawPositions).toContain(5);
        expect(final).not.toHaveProperty('winningSide');
        expect(final).not.toHaveProperty('score');

        restart();
        prepare();
        other();
        expect(stored(back(3)).matchUpStatus).toBe(settled ? WALKOVER : TO_BE_PLAYED);
        checkCorrection(standing, expected, arrive);
      });
    }
  });

  const walkovers: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } };
  function placeBye(drawPosition: number, name?: string) {
    const structures = draw().structures!;
    const structureId = (name ? structures.find((s) => s.structureName === name)! : structures[1]).structureId;
    const result = engine.assignDrawPositionBye({ drawId, structureId, drawPosition });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  }

  it(`${eventType} carries an earlier default past a hand-placed BYE when a separate match ends`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 15, 79000306, 16);
    const first = () => submit(false, false)(main(1, 2), defaults);
    const last = () => submit(false, true)(main(1, 7), defaults);
    placeBye(4);
    first();
    const expected = last();
    const standing = snapshot();
    expect(stored(back(3)).matchUpStatus).toBe(DEFAULTED);
    restart();
    first();
    placeBye(4);
    expect(stored(back(2)).matchUpStatus).toBe(BYE);
    expect(stored(back(3)).matchUpStatus).toBe(TO_BE_PLAYED);
    checkCorrection(standing, expected, last);
  });

  it(`${eventType} drops the cancelled score when the loser fills the place beside a hand BYE`, () => {
    const { main, restart } = heldDraw(DOUBLE_ELIMINATION, 5, 740132);
    const source = main(2, 2);
    const last = () => submit(true, false)(source, wo1);
    placeBye(3);
    const expected = last();
    expect(stored(source)).not.toHaveProperty('score');
    const standing = snapshot();
    restart();
    submit(true)(source, { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' });
    placeBye(3);
    checkCorrection(standing, expected, last);
  });

  it(`${eventType} passes the waiting loser and its walkover through the second BYE`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 16, 79000295, 16);
    const enter = submit(false, true);
    const first = () => {
      enter(main(1), walkovers);
      enter(main(1, 2), wo1);
    };
    const last = () => enter(main(1, 7), defaults);
    const expected = last();
    first();
    placeBye(14);
    submit(false, false)(main(1), walkovers);
    const storedFinal = structuredClone(stored(back(3, 2)));
    expect(storedFinal.sideStatusCodes).toStrictEqual({ 2: 'W1' });
    const standing = snapshot();
    expect(stored(back(3, 2)).matchUpStatus).toBe(WALKOVER);
    restart();
    first();
    placeBye(14);
    expect(stored(back(2, 4)).matchUpStatus).toBe(TO_BE_PLAYED);
    checkCorrection(standing, expected, last);

    // The losing player can also be the last arrival, once both BYEs stand.
    restart();
    last();
    enter(main(1), walkovers);
    placeBye(14);
    checkChange({ success: true, context: {} }, () => enter(main(1, 2), wo1));
    expect(stored(back(3, 2))).toStrictEqual(storedFinal);
  });

  it(`${eventType} refuses to reattribute the other loser across a hand BYE before recording`, () => {
    const { main, back } = heldDraw(CURTIS_CONSOLATION, 7, 85000175);
    const enter = submit(false, true);
    enter(main(1, 4), defaults);
    enter(main(1, 3), wo1);
    placeBye(1);
    enter(main(1, 2), wo1);
    submit(false)(main(2), wo1);
    const standing = snapshot();
    const notices = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: notices, [MODIFY_MATCHUP]: notices } });
    const copied = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    const { stack, ...answer } = engine.setMatchUpStatus({
      drawId,
      matchUpId: main(1, 4),
      outcome: structuredClone(walkovers),
      propagateExitStatus: true,
      policyDefinitions: { progression: { doubleExitPropagateBye: false } },
    });
    const feeders = [main(2), main(2, 2)].sort().join(', ');
    expect(answer).toStrictEqual({
      error: INVALID_VALUES,
      info: `The receiving feeder for matchUp ${back(1)} cannot be verified. Incoming feeders: ${feeders}.`,
    });
    expectRestored(standing);
    expect(notices).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });

  it(`${eventType} sends the earlier walkover through both BYEs when the second arrives`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 16, 79000295, 16);
    const first = () => submit(false, true)(main(1), walkovers);
    const last = () => submit(false, true)(main(1, 7), defaults);
    const expected = last();
    first();
    placeBye(14);
    first();
    const standing = snapshot();
    expect(stored(back(3, 2)).matchUpStatus).toBe(WALKOVER);
    restart();
    first();
    placeBye(14);
    expect(stored(back(1, 4)).matchUpStatus).toBe(BYE);
    expect(stored(back(2, 4)).matchUpStatus).toBe(TO_BE_PLAYED);
    checkCorrection(standing, expected, last);
  });

  it(`${eventType} reserves the vacant side without disturbing the player who carried an exit through two BYEs`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 14, 79000049, 16);
    const claim = () => submit(true, true)(main(1, 3), { matchUpStatus: WALKOVER, winningSide: 1 });
    const other = () => submit(true)(main(1, 6), { matchUpStatus: DOUBLE_DEFAULT });
    const last = () => submit(true)(main(1, 7), defaults);
    const prepare = () => {
      submit(true, true)(main(1, 4), { matchUpStatus: DOUBLE_WALKOVER });
      placeBye(12);
      submit(true, false)(main(1, 4), { matchUpStatus: INCOMPLETE });
    };
    prepare();
    other();
    const expected = last();
    claim();
    const standing = snapshot();
    restart();
    prepare();
    claim();
    other();
    const target = back(3, 2);
    const receipt = structuredClone(stored(target).sideExitProvenance);
    expect(stored(target)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [13] });
    checkCorrection(standing, expected, last);
    expect(stored(target)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [13, 15] });
    expect(stored(target).sideExitProvenance).toStrictEqual(receipt);
  });

  it(`${eventType} resolves a BYE and an entrant sent to the same final by the two paths`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 7, 84000069);
    const first = () => {
      const enter = submit(true, true);
      enter(main(1, 3), { winningSide: 1 });
      enter(main(1, 4), { matchUpStatus: RETIRED, winningSide: 2 });
    };
    const earlier = () => submit(true, true)(main(2, 2), defaults);
    const last = () => submit(true, false)(main(1, 2), walkovers);
    first();
    earlier();
    submit(true, true)(back(1, 2), wo1);
    const expected = last();
    const standing = snapshot();
    restart();
    first();
    submit(true, true)(back(1, 2), wo1);
    earlier();
    expect(stored(back(3)).matchUpStatus).toBe(TO_BE_PLAYED);
    checkCorrection(standing, expected, last);
    expect(stored(back(3)).matchUpStatus).toBe(BYE);
    expect(stored(back(3)).drawPositions).toContain(5);
  });

  it(`${eventType} takes the old award winner out of an unfinished match when the other player retires`, () => {
    const { main, back, restart } = heldDraw(OLYMPIC, 11, eventType === SINGLES ? 79000598 : 79000590, 16);
    const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } };
    const first = () => {
      submit(true, false)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      submit(true, true)(main(1, 7), retired);
    };
    const enter = submit(true, true);
    const last = () => enter(main(1, 2), retired);
    first();
    last();
    const standing = snapshot();
    restart();
    first();
    enter(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(back(3), { matchUpStatus: INCOMPLETE });
    expect(stored(back(2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(stored(back(3))).toMatchObject({ matchUpStatus: INCOMPLETE, drawPositions: [4, 7] });
    checkCorrection(standing, { success: true }, last);
    expect(stored(back(2)).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(back(3)).drawPositions).toStrictEqual([7]);
  });

  it(`${eventType} keeps the entered backdraw result and reports the same blocker without a write`, () => {
    const { main, back } = heldDraw(DOUBLE_ELIMINATION, 16, 79000223, 16);
    const matchUpId = main(1, 6);
    const blockingMatchUpId = back(1, 2);
    submit(true, true)(main(1, 5), played(1));
    submit(true, false)(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
    submit(true, true)(blockingMatchUpId, wo1);
    const before = structuredClone(storedRecord());
    const changed = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: changed, [MODIFY_MATCHUP]: changed } });
    const old = vi.spyOn(writer, 'setMatchUpState');
    const copied = vi.spyOn(recording, 'recordWholeCall');
    const { stack, ...answer } = engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome: structuredClone(wo1),
      propagateExitStatus: true,
      policyDefinitions: { progression: { doubleExitPropagateBye: true } },
    });
    expect(answer).toStrictEqual({
      error: { message: 'Cannot change outcome', code: 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME' },
      info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
      context: { blockingMatchUpId, currentMatchUpStatus: DEFAULTED, matchUpStatus: WALKOVER },
    });
    expect(storedRecord()).toStrictEqual(before);
    expect(changed).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });

  it(`${eventType} retains points from an unfinished match when the retirement settles an earlier walkover`, () => {
    const { main, back, restart } = heldDraw(OLYMPIC, 16, 79000394, 16);
    const source = main(1, 7);
    const next = () => submit(false, true)(main(1, 8), wo1);
    const prior = played(2);
    const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 1 };
    next();
    const expected = submit(false)(source, { ...retired, score: prior.score });
    const standing = snapshot();
    restart();
    submit(false, true)(source, prior);
    submit(false, false)(source, { matchUpStatus: INCOMPLETE });
    next();
    expect(stored(back(1, 4)).matchUpStatus).toBe(WALKOVER);
    expect(stored(source).score).toStrictEqual(prior.score);
    checkCorrection(standing, expected, () => submit(false)(source, retired));
  });

  it(`${eventType} keeps the reservation and its independent exit when the two winners both default`, () => {
    const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 79000154);
    const first = () => {
      submit(true)(main(1), { matchUpStatus: RETIRED, winningSide: 1 });
      submit(true, true)(main(1, 2), played(1));
      submit(true)(back(1), { matchUpStatus: DOUBLE_WALKOVER });
    };
    const enter = submit(true, false);
    first();
    const expected = enter(main(2), defaults);
    const standing = snapshot();
    restart();
    first();
    const receipt = structuredClone(stored(back(2)).sideExitProvenance);
    expect(receipt).toBeDefined();
    enter(main(2), walkovers);
    expect(stored(main(3)).matchUpStatus).toBe(WALKOVER);
    checkCorrection(standing, expected, () => enter(main(2), defaults));
    expect(stored(main(3)).matchUpStatus).toBe(DEFAULTED);
    expect(stored(back(2)).sideExitProvenance).toStrictEqual(receipt);
  });

  it(`${eventType} leaves the first-loss BYE when clearing the second-round double walkover`, () => {
    const { main, back } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 85000091);
    const enter = submit(true, true);
    enter(main(1, 2), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
    enter(main(1), { winningSide: 1 });
    submit(true)(back(1), wo1);
    const defaulted: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 2 };
    enter(main(1, 3), defaulted);
    enter(main(1, 4), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(main(2, 2), defaulted);
    const standing = snapshot();
    submit(true)(main(2), walkovers);
    expect(stored(main(3))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(stored(back(2)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, { success: true }, () => enter(main(2), clear));
  });

  it(`${eventType} reopens the rematch when clearing one of two exits that awarded the final`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 8, 84000251);
    const enter = submit(true, true);
    const first = () => {
      enter(main(1), wo1);
      submit(true)(main(1, 3), { winningSide: 1 });
      submit(true)(main(1, 4), { winningSide: 2 });
      enter(main(1, 2), wo1);
    };
    const remaining = () => {
      enter(main(2, 2), defaults);
      enter(back(1), { winningSide: 1 });
    };
    first();
    remaining();
    const standing = snapshot();
    restart();
    first();
    enter(main(2), walkovers);
    remaining();
    expect(stored(main(4))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    expect(stored(back(2)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, { success: true }, () => submit(true)(main(2), clear));
  });

  it(`${eventType} keeps the consolation result on a repeated retirement`, () => {
    const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP, 5, eventType === SINGLES ? 84000397 : 84000401);
    const enter = submit(true, true);
    submit(true)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(main(2), wo2);
    enter(main(2, 2), wo1);
    const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } };
    enter(main(3), retired);
    submit(true)(back(4), { winningSide: 1 });
    const standing = snapshot();
    checkCorrection(standing, { success: true }, () => enter(main(3), retired));
  });

  for (const matchUpStatus of [CANCELLED, ABANDONED, INCOMPLETE] as const) {
    it(`${eventType} seats the first winner beside a waiting player with ${matchUpStatus}`, () => {
      const { main, restart } = heldDraw(SINGLE_ELIMINATION, 8, 740001);
      const enter = submit(true, true);
      const first = () => {
        if (matchUpStatus === INCOMPLETE)
          expect(
            engine.attachPolicies({ policyDefinitions: { scoring: { requireParticipantsForScoring: false } } }).success,
          ).toBe(true);
        enter(main(1, 4), wo1);
      };
      const last = () => enter(main(1, 3), { winningSide: 1 });
      first();
      const expected = last();
      const standing = snapshot();
      restart();
      first();
      const target = main(2, 2);
      const stopped = matchUpStatus === INCOMPLETE ? { matchUpStatus } : { matchUpStatus, matchUpStatusCode: 'OA' };
      enter(target, stopped);
      expect(stored(target)).toMatchObject({ drawPositions: [7], ...stopped });
      if (matchUpStatus === INCOMPLETE) checkCorrection(standing, expected, last);
      else {
        checkChange(expected, last);
        expect(stored(target)).toMatchObject({ drawPositions: [5, 7], ...stopped });
        checkCorrection(standing, { success: true }, () => enter(target, clear));
      }
      expect(stored(target)).toMatchObject({ drawPositions: [5, 7], matchUpStatus: TO_BE_PLAYED });
    });
  }

  for (const matchUpStatus of [ABANDONED, CANCELLED] as const) {
    const stopped = { matchUpStatus, matchUpStatusCode: 'OA' };
    it(`${eventType} keeps ${matchUpStatus} when the first loser comes through a BYE`, () => {
      const { main, back, restart } = heldDraw(OLYMPIC, 6, 740080);
      const target = back(2);
      const last = () => submit(true)(main(1, 2), wo1);
      const expected = last();
      const standing = snapshot();
      restart();
      submit(true, true)(target, stopped);
      expect(stored(target).matchUpStatusCode).toBe('OA');
      checkChange(expected, last);
      expect(stored(target)).toMatchObject(stopped);
      expect(stored(target)).not.toHaveProperty('winningSide');
      checkCorrection(standing, { success: true }, () => submit(true, true)(target, clear));
      expect(stored(target).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(back(1)).matchUpStatus).toBe(BYE);
    });

    it(`${eventType} holds an arriving walkover during ${matchUpStatus}`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 740143);
      const first = () =>
        submit(true)(main(1, 2), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
      const last = () => submit(true, true)(main(1), wo1);
      first();
      const expected = last();
      const standing = snapshot();
      restart();
      first();
      const target = back(1);
      submit(true)(target, stopped);
      submit(true, true)(main(2), { matchUpStatus: ABANDONED, matchUpStatusCode: 'OA' });
      checkChange(expected, last);
      expect(stored(main(2))).toMatchObject({ matchUpStatus: ABANDONED, matchUpStatusCode: 'OA' });
      expect(stored(target)).toMatchObject(stopped);
      expect(stored(target)).not.toHaveProperty('winningSide');
      expect(Object.values(stored(target).sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: main(1), matchUpStatus: WALKOVER },
      ]);
      checkChange({ success: true }, () => submit(true, true)(main(2), clear));
      checkCorrection(standing, { success: true }, () => submit(true, true)(target, clear));
      expect(stored(back(1))).toMatchObject({ matchUpStatus: WALKOVER, sideStatusCodes: { 1: 'W1' } });
      expect(stored(back(1))).not.toHaveProperty('matchUpStatusCode');
    });

    it(`${eventType} during ${matchUpStatus} keeps the waiting player's default reason when the other side exits`, () => {
      const { main, restart } = heldDraw(SINGLE_ELIMINATION, 7, 740120);
      const held = main(2);
      const first = () => {
        submit(false, false)(held, { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
      };
      const last = () => submit(false, false)(main(1, 2), walkovers);
      first();
      const expected = last();
      const standing = snapshot();
      restart();
      first();
      submit(false, true)(main(3), { matchUpStatus, matchUpStatusCode: 'OA' });
      expect(stored(held).sideStatusCodes).toStrictEqual({ 1: 'DM' });
      checkChange(expected, last);
      expect(stored(main(3))).toMatchObject({ matchUpStatus, matchUpStatusCode: 'OA' });
      checkCorrection(standing, { success: true }, () => submit(false, true)(main(3), clear));
      expect(stored(held).sideStatusCodes).toStrictEqual({ 1: 'DM' });
    });

    it(`${eventType} during ${matchUpStatus} sends the waiting player's own walkover reason to the next structure`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 15, 740136, 16);
      const enter = submit(true, true);
      const first = () => {
        submit(true)(main(1, 3), played(1));
        submit(true)(main(2, 2), wo2);
      };
      const last = () => enter(main(1, 4), wo2);
      first();
      const expected = last();
      const standing = snapshot();
      restart();
      first();
      submit(true)(main(3), { matchUpStatus, matchUpStatusCode: 'OA' });
      checkChange(expected, last);
      expect(stored(main(3))).toMatchObject({ matchUpStatus, matchUpStatusCode: 'OA' });
      checkCorrection(standing, { success: true }, () => enter(main(3), clear));
      expect(stored(back(2, 3)).sideStatusCodes).toStrictEqual({ 1: 'W1' });
    });
  }
  it(`${eventType} withdraws the loser opposite a hand-placed BYE and leaves the BYE in place`, () => {
    const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 79000561);
    const id = main(1, 2);
    const enter = submit(true);
    enter(id, { matchUpStatus: CANCELLED });
    placeBye(4);
    enter(id, clear);
    const standing = snapshot();
    enter(id, played(2));
    expect(stored(back(1)).matchUpStatus).toBe(BYE);
    expect(stored(back(2)).drawPositions).toStrictEqual([1, 3]);
    checkCorrection(standing, { success: true, connectedStructures: undefined }, () => enter(id, clear));
  });

  it(`${eventType} releases only the propagated BYE when the loser link holds a hand-placed BYE`, () => {
    const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 79000561);
    const id = main(1, 2);
    const enter = submit(true);
    enter(id, { matchUpStatus: CANCELLED });
    placeBye(4);
    enter(id, clear);
    const standing = snapshot();
    enter(id, defaults);
    expect(stored(back(1)).matchUpStatus).toBe(BYE);
    expect(stored(back(2, 2)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, { success: true }, () => enter(id, clear));
  });

  it(`${eventType} replaces a played winner beside a hand-placed BYE with the same double default as a fresh draw`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 8, 85000952);
    const id = main(1, 4);
    const enter = submit(false, false);
    const start = () => {
      enter(id, { matchUpStatus: CANCELLED });
      placeBye(7);
      enter(id, clear);
    };
    start();
    enter(id, defaults);
    const standing = snapshot();
    expect(stored(back(1, 2)).matchUpStatus).toBe(DEFAULTED);
    restart();
    start();
    enter(id, { winningSide: 1 });
    expect(stored(back(1, 2)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, { success: true }, () => enter(id, defaults));
  });

  it(`${eventType} withdraws a saved default code with its award when the other player has won`, () => {
    const { main } = heldDraw(FIRST_ROUND_LOSER_CONSOLATION, 8, 84000944);
    const id = main(1);
    const enter = submit(true, true);
    enter(main(1, 2), played(2));
    const standing = snapshot();
    enter(id, defaults);
    // An imported award can already carry the code of the double exit.
    const saved = structuredClone(storedRecord());
    const semi = matchUpsOf(saved.events![0].drawDefinitions![0].structures![0])!.find((m) => m.matchUpId === main(2))!;
    semi.sideStatusCodes = { 1: 'DM' };
    expect(engine.setState(saved, false).success).toBe(true);
    expect(stored(main(2)).sideStatusCodes).toStrictEqual({ 1: 'DM' });
    checkCorrection(standing, { success: true }, () => enter(id, clear));
  });

  it(`${eventType} keeps the hand-placed BYE on the next loser link when the award is withdrawn`, () => {
    const { main, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 6, 79000689);
    restart();
    placeBye(1);
    const standing = snapshot();
    const enter = submit(true);
    enter(main(1, 3), { matchUpStatus: DOUBLE_DEFAULT });
    expect(stored(main(2, 2)).matchUpStatus).toBe(DEFAULTED);
    checkCorrection(standing, { success: true }, () => enter(main(1, 3), clear));
  });

  it(`${eventType} removes the walkover past a hand-placed BYE when the same player wins without an exit`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 79000561);
    const id = main(1, 2);
    const enter = submit(false, true);
    const start = () => {
      enter(id, { matchUpStatus: CANCELLED });
      placeBye(4);
      enter(id, clear);
    };
    const win = () => submit(false)(id, { winningSide: 2 });
    start();
    const expected = win();
    const standing = snapshot();
    expect(stored(back(2)).matchUpStatus).toBe(TO_BE_PLAYED);
    restart();
    start();
    enter(id, { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(stored(back(2)).matchUpStatus).toBe(WALKOVER);
    checkCorrection(standing, expected, win);
  });

  it(`${eventType} withdraws an award from an unfinished match and a linked consolation`, () => {
    const { main, back, restart } = heldDraw(COMPASS, 16, 85000830, 16);
    const enter = submit(true, true);
    const source = main(1, 2);
    const last = () => submit(true, false)(source, { winningSide: 1 });
    const others = () => {
      enter(main(1), played(1));
      enter(main(1, 4), wo2);
      enter(main(1, 3), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
    };
    others();
    last();
    const standing = snapshot();
    restart();
    enter(source, wo1);
    others();
    expect(stored(back(1)).matchUpStatus).toBe(WALKOVER);
    submit(true, false)(back(2), { matchUpStatus: INCOMPLETE });
    expect(stored(back(2)).drawPositions).toStrictEqual([1, 3]);
    checkCorrection(standing, { success: true }, last);
  });

  it(`${eventType} keeps a backdraw cancellation when a retirement returns the same two players`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 8, 84000457);
    const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } };
    const finish = (retirement: boolean) => {
      submit(true, true)(main(1, 2), wo1);
      // A retirement entered without a replacement score keeps the games played.
      if (retirement) submit(true, true)(main(1), { ...played(1), ...retired });
      else submit(true)(main(1), played(1));
      submit(true)(main(1, 4), { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });
      submit(true, true)(main(2), wo2);
      submit(true, false)(main(1, 3), wo2);
      submit(true)(back(3), { matchUpStatus: CANCELLED });
      expect(stored(back(3)).matchUpStatus).toBe(CANCELLED);
    };
    finish(true);
    const standing = snapshot();
    restart();
    finish(false);
    checkCorrection(standing, { success: true }, () => submit(true, true)(main(1), retired));
  });

  it(`${eventType} keeps a consolation cancellation when the same player advances on a default`, () => {
    const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 7, 84000901);
    const defaulted: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } };
    const finish = (award: MatchUpOutcome) => {
      submit(true, true)(main(1, 4), wo1);
      submit(true)(main(1, 2), wo1);
      submit(true, true)(main(1, 3), played(2));
      submit(true, true)(main(2, 2), award);
      submit(true)(main(2), wo2);
      submit(true)(back(2, 2), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
      submit(true, false)(back(3), { matchUpStatus: CANCELLED });
      expect(stored(back(3)).matchUpStatus).toBe(CANCELLED);
    };
    finish(defaulted);
    const standing = snapshot();
    restart();
    finish(wo2);
    checkCorrection(standing, { success: true, context: {} }, () => submit(true)(main(2, 2), defaulted));
  });

  it(`${eventType} keeps an abandoned match beyond the award when the same players return`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 8, 85000780);
    const finish = (result: MatchUpOutcome) => {
      submit(false, true)(main(1, 3), result);
      submit(false, true)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
      submit(false, true)(main(1), { matchUpStatus: DOUBLE_WALKOVER });
      submit(false, false)(main(2, 2), played(1));
      submit(false, true)(main(1, 2), wo1);
      submit(false)(back(3), { matchUpStatus: ABANDONED });
      expect(stored(back(3)).matchUpStatus).toBe(ABANDONED);
    };
    finish(played(1));
    const standing = snapshot();
    restart();
    finish({ matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
    checkCorrection(standing, { success: true }, () => submit(false, true)(main(1, 3), played(1)));
  });

  it(`${eventType} repeating a carried double walkover still lets one source withdraw its exit`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 6, 84000879);
    const finish = (carry: boolean) => {
      submit(true, true)(main(1, 3), wo1);
      submit(true, true)(main(2, 2), wo2);
      submit(true, carry)(main(1, 2), wo1);
      submit(true, true)(main(2), played(1));
    };
    finish(false);
    const receiver = back(2, 2);
    expect(stored(receiver)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    const standing = snapshot();
    restart();
    finish(true);
    const carried = structuredClone(stored(receiver));
    expect(carried.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(Object.keys(carried.sideExitProvenance!)).toHaveLength(2);
    submit(true, false)(receiver, { matchUpStatus: DOUBLE_WALKOVER });
    expect(stored(receiver)).toStrictEqual(carried);
    checkCorrection(standing, { success: true }, () => submit(true, false)(main(1, 2), wo1));
  });

  const firstDefault: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
  const secondDefault: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } };

  function optionalPlayers() {
    expect(
      engine.attachPolicies({ policyDefinitions: { scoring: { requireParticipantsForScoring: false } } }).success,
    ).toBe(true);
  }

  it(`${eventType} clears a coded award to a vacant place without withdrawing its opponent`, () => {
    const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 13, 740145, 16);
    const first = () => {
      optionalPlayers();
      submit(true)(main(1, 2), wo2);
    };
    first();
    const standing = snapshot();
    restart();
    first();
    const target = back(2);
    submit(true, false)(target, wo1);
    expect(stored(target)).toMatchObject(wo1);
    expect(stored(back(3))).not.toHaveProperty('winningSide');
    checkCorrection(standing, { success: true, connectedStructures: undefined }, () => submit(true)(target, clear));
  });

  for (const matchUpStatus of [CANCELLED, INCOMPLETE, ABANDONED] as const) {
    it(`${eventType} replaces a pending default here with ${matchUpStatus} and its own reason`, () => {
      const { main, restart } = heldDraw(COMPASS, 7, 740119);
      const target = main(2);
      optionalPlayers();
      const finish = () => submit(false, true)(target, { matchUpStatus, matchUpStatusCode: 'OA' });
      const expected = finish();
      const standing = snapshot();
      restart();
      optionalPlayers();
      submit(false, false)(target, secondDefault);
      expect(stored(target).matchUpStatus).toBe(DEFAULTED);
      expect(stored(target).winningSide).toBeUndefined();
      expect(stored(target).sideExitProvenance).toBeDefined();
      checkCorrection(standing, expected, finish);
      expect(stored(target)).not.toHaveProperty('sideExitProvenance');
    });
  }

  it(`${eventType} honours the award to an empty seat when a linked loser arrives`, () => {
    const { main, back, restart } = heldDraw(COMPASS, 7, 740049);
    const first = () => {
      optionalPlayers();
      submit(true, true)(main(1, 3), played(2));
    };
    const arrive = () => submit(true)(main(1, 4), played(2));
    const award = () => submit(true, false)(back(1, 2), wo2);
    first();
    const expected = arrive();
    award();
    const standing = snapshot();
    restart();
    first();
    award();
    expect(stored(back(1, 2))).toMatchObject(wo2);
    expect(stored(back(2)).drawPositions).not.toContain(4);
    checkCorrection(standing, expected, arrive);
    expect(stored(back(2)).drawPositions).toContain(4);
  });

  it(`${eventType} changes a final with only a loser link beside an independent double exit`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 5, 740047);
    const first = () => {
      submit(true, true)(main(2, 2), secondDefault);
      submit(true)(main(1, 2), firstDefault);
      submit(true, true)(main(2), played(1));
    };
    const opposite = () => submit(true, false)(back(3), walkovers);
    const play = () => submit(true, true)(main(3), { winningSide: 2 });
    first();
    opposite();
    const expected = play();
    expect(stored(back(4))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    const standing = snapshot();
    restart();
    first();
    submit(true)(main(3), walkovers);
    opposite();
    expect(stored(back(4)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, expected, play);
  });

  it(`${eventType} repeats a default awarded by the other feeder without changing either receipt`, () => {
    const { main } = heldDraw(SINGLE_ELIMINATION, 5, 740041);
    optionalPlayers();
    submit(true, true)(main(1, 3), firstDefault);
    submit(true, true)(main(2), wo1);
    submit(true)(main(2, 2), defaults);
    const final = main(3);
    expect(stored(final)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
    const marks = structuredClone(stored(final).sideExitProvenance);
    expect(Object.keys(marks!)).toHaveLength(2);
    checkChange({ success: true, context: {} }, () => submit(true, false)(final, firstDefault));
    expect(stored(final).sideExitProvenance).toStrictEqual(marks);
    expect(stored(final)).toMatchObject(firstDefault);
    checkCorrection(snapshot(), { success: true, context: {} }, () => submit(true, true)(final, firstDefault));
  });

  it(`${eventType} passes a walkover through a hand BYE with an earlier double default`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 6, 740127);
    const first = () => submit(false, true)(main(1, 3), wo1);
    const earlier = () => submit(false)(main(1, 2), defaults);
    const last = () => submit(false, true)(main(2, 2), wo2);
    earlier();
    placeBye(5);
    first();
    const expected = { success: true, context: {} };
    checkChange(expected, last);
    const standing = snapshot();
    restart();
    first();
    earlier();
    placeBye(5);
    expect(stored(back(2)).matchUpStatus).toBe(BYE);
    checkCorrection(standing, expected, last);
  });

  it(`${eventType} resolves a second default with an incomplete match waiting`, () => {
    const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 8, 740055);
    const start = () => {
      optionalPlayers();
      submit(false)(main(1, 3), played(2));
      submit(false, true)(back(1, 2), secondDefault);
    };
    const finish = () => submit(false, true)(main(1, 4), secondDefault);
    start();
    const expected = finish();
    const standing = snapshot();
    restart();
    start();
    submit(false, true)(back(2, 2), { matchUpStatus: INCOMPLETE, matchUpStatusCode: 'OA' });
    checkCorrection(standing, expected, finish);
  });

  it(`${eventType} reconciles a place shared by two feeds when the other entrant arrives through two BYEs`, () => {
    const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 6, 740065);
    const start = () => {
      submit(false, false)(main(1, 3), wo2);
      placeBye(1);
    };
    const earlier = () => submit(false, true)(main(1, 2), walkovers);
    const finish = () => submit(false, true)(main(2, 2), played(1));
    start();
    const expected = finish();
    earlier();
    const standing = snapshot();
    const relays = [back(1), back(2), back(3)];
    expect(stored(back(3)).matchUpStatus).toBe(TO_BE_PLAYED);
    for (const id of relays) expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    restart();
    start();
    earlier();
    for (const id of relays)
      expect(Object.values(stored(id).sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: main(1, 2), previousMatchUpStatus: DOUBLE_WALKOVER },
      ]);
    expect(stored(back(3)).matchUpStatus).toBe(WALKOVER);
    checkCorrection(standing, expected, finish);
  });

  it(`${eventType} releases a carried loss when a different double exit stands behind a hand BYE`, () => {
    const { main, back, restart } = heldDraw(COMPASS, 7, 740119);
    const prepare = () => {
      submit(false, true)(main(1, 3), walkovers);
      placeBye(3);
      submit(false, true)(main(1, 4), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
    };
    const source = main(1, 2);
    const finish = () => submit(false, false)(source, firstDefault);
    const stand = () => {
      submit(false)(main(2), wo2);
      submit(false, true)(main(3), { winningSide: 2 });
    };
    prepare();
    finish();
    stand();
    const standing = snapshot();
    restart();
    prepare();
    submit(false, true)(source, wo1);
    stand();
    expect(stored(back(1)).sideExitProvenance).toBeDefined();
    checkCorrection(standing, { success: true }, finish);
    expect(stored(back(1))).not.toHaveProperty('sideExitProvenance');
  });

  it(`${eventType} sends the held exit on when a hand BYE closes the other place`, () => {
    const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 14, 740133, 16);
    const prepare = () => {
      submit(false, true)(main(1, 5), wo2);
      submit(false, true)(main(1, 6), wo2);
    };
    const finish = () => submit(false, false)(main(2, 3), walkovers);
    placeBye(3);
    prepare();
    const expected = finish();
    const standing = snapshot();
    restart();
    prepare();
    placeBye(3);
    checkCorrection(standing, expected, finish);
    expect(stored(back(2, 3)).matchUpStatus).toBe(BYE);
    expect(stored(back(3, 2)).matchUpStatus).toBe(WALKOVER);
  });

  it(`${eventType} places the new winner beside a walkover carried past the other BYE`, () => {
    const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 5, eventType === SINGLES ? 6 : 1);
    const start = () => {
      submit(true)(main(1, 2), played(2));
      submit(true)(main(2, 2), played(2));
    };
    const carry = () => submit(true, true)(main(2), wo2);
    const last = () => submit(true)(back(2), wo2);
    start();
    const expected = last();
    carry();
    const standing = snapshot();
    restart();
    start();
    carry();
    expect(stored(back(3))).toMatchObject({ matchUpStatus: WALKOVER });
    expect(stored(back(3))).not.toHaveProperty('winningSide');
    checkCorrection(standing, expected, last);
  });

  it(`${eventType} keeps the hand BYE when the same place is closed by a double exit`, () => {
    const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 85000773);
    const source = main(1, 2);
    const start = () => placeBye(1);
    const finish = () => submit(false, true)(source, walkovers);
    start();
    const expected = finish();
    const standing = snapshot();
    restart();
    start();
    submit(false, true)(source, wo1);
    expect(stored(back(1)).matchUpStatus).toBe(WALKOVER);
    checkCorrection(standing, expected, finish);
  });

  it(`${eventType} restores the other walkover when a double exit is cleared beside a hand BYE`, () => {
    const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 84000238);
    const source = main(1, 4);
    const carry = () => submit(false, true)(main(1, 3), wo2);
    submit(false)(main(1, 2), played(1));
    carry();
    submit(false, true)(source, walkovers);
    placeBye(6);
    expect(stored(back(1, 2)).matchUpStatus).toBe(BYE);
    expect(Object.values(stored(back(1, 2)).sideExitProvenance ?? {})).toHaveLength(2);
    checkChange({ success: true }, () => submit(false)(source, clear));
    expect(stored(source)).not.toHaveProperty('score');
    expect(stored(back(1, 2)).matchUpStatus).toBe(BYE);
    expect(stored(back(2, 2)).matchUpStatus).toBe(WALKOVER);
    for (const id of [back(1, 2), back(2, 2)])
      expect(Object.values(stored(id).sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: main(1, 3), matchUpStatus: WALKOVER },
      ]);
  });

  if (eventType === SINGLES)
    it('SINGLES restores the last open place after a claim has crossed three BYEs', () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 5, 84000675);
      const begin = () => placeBye(3);
      const earlier = () => submit(false)(main(1, 3), defaults);
      const finish = () => submit(false, false)(main(2), { matchUpStatus: WALKOVER, winningSide: 1 });
      begin();
      const expected = finish();
      earlier();
      const standing = snapshot();
      restart();
      begin();
      earlier();
      expect(stored(back(4)).matchUpStatus).toBe(DEFAULTED);
      checkCorrection(standing, expected, finish);
    });

  if (eventType === DOUBLES)
    it('DOUBLES keeps a manually closed place when the walkover becomes a double walkover', () => {
      const { main, restart } = heldDraw(DOUBLE_ELIMINATION, 5, 79000395);
      const finish = () => submit(false, false)(main(2, 2), walkovers);
      placeBye(3);
      const expected = finish();
      const standing = snapshot();
      restart();
      placeBye(3);
      submit(false, false)(main(2, 2), { matchUpStatus: WALKOVER, winningSide: 2 });
      checkCorrection(standing, expected, finish);
    });

  it(`${eventType} leaves the Decider BYE alone when an award is changed and then cleared`, () => {
    const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 8, 84000238);
    const source = back(3);
    const begin = () => {
      submit(true, true)(main(1, 4), { winningSide: 1 });
      submit(true, false)(main(1, 3), { matchUpStatus: WALKOVER, winningSide: 1 });
      submit(true, true)(main(2, 2), played(1));
      submit(true, false)(main(1), { winningSide: 1 });
      submit(true)(back(1), wo2);
      submit(true, false)(main(1, 2), wo1);
      submit(true)(back(1, 2), wo1);
      submit(true, false)(back(2, 2), wo1);
      submit(true)(main(2), defaults);
    };
    const close = () => {
      const structureId = draw().structures![2].structureId;
      const res = engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 });
      expect(res.success, JSON.stringify(res.error)).toBe(true);
    };
    const change = () => submit(true)(source, defaults);
    begin();
    const expected = change();
    close();
    const standing = snapshot();
    restart();
    begin();
    submit(true, true)(source, walkovers);
    close();
    checkCorrection(standing, expected, change);
    vi.clearAllMocks();
    checkChange({ success: true }, () => submit(true)(source, clear));
    expect(stored(main(4))).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
    expect(stored(main(4))).not.toHaveProperty('sideExitProvenance');
    expect(matchUpsOf(draw().structures![2])![0].matchUpStatus).toBe(BYE);
  });

  it(`${eventType} keeps the director's default against a player who later carries a default`, () => {
    const { main, back } = heldDraw(DOUBLE_ELIMINATION, 7, 740022);
    optionalPlayers();
    placeBye(3);
    submit(true)(main(1, 2), played(2));
    submit(true, false)(back(3), firstDefault);
    const prior = structuredClone(stored(back(3)));
    const games = structuredClone(stored(main(1, 2)).score);
    expect(prior.matchUpStatus).toBe(DEFAULTED);
    expect(Object.values(prior.sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: back(3) }]);
    checkChange({ success: true }, () => submit(true, true)(main(1, 2), secondDefault));
    expect(stored(back(3))).toStrictEqual(prior);
    expect(stored(main(1, 2)).score).toStrictEqual(games);
  });

  it(`${eventType} keeps the occupied place beside a hand BYE on a double default`, () => {
    const { main, back } = heldDraw(OLYMPIC, 7, 84000356);
    submit(false, false)(main(1, 4), { matchUpStatus: DOUBLE_WALKOVER });
    placeBye(3);
    submit(false, true)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
    submit(false, true)(main(1, 4), { matchUpStatus: RETIRED, winningSide: 1 });
    const receiver = structuredClone(stored(back(1, 2)));
    const final = structuredClone(stored(back(2)));
    expect(receiver.matchUpStatus).toBe(BYE);
    expect(final).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    checkChange({ success: true }, () => submit(false)(main(1, 3), defaults));
    expect(stored(back(1, 2))).toStrictEqual(receiver);
    expect(stored(back(2))).toStrictEqual(final);
  });

  it(`${eventType} passes only the standing exit when the other seat is closed by hand`, () => {
    const { main, back } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 8, 84000783);
    submit(false, true)(main(1), walkovers);
    placeBye(4);
    expect(stored(back(1)).matchUpStatus).toBe(BYE);
    checkChange({ success: true }, () => submit(false)(main(1, 2), { matchUpStatus: DOUBLE_WALKOVER }));
    expect(stored(back(1)).matchUpStatus).toBe(BYE);
    expect(stored(back(2)).matchUpStatus).toBe(WALKOVER);
    for (const id of [back(1), back(2)])
      expect(Object.values(stored(id).sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: main(1), previousMatchUpStatus: DOUBLE_WALKOVER },
      ]);
  });

  describe('released loser positions beside a BYE', () => {
    const reset = (id: string) =>
      submit(true, true)(id, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true });

    for (const clearFirst of [false, true]) {
      const action = clearFirst ? 'clears then replaces' : 'replaces';
      function checkEntry(
        empty: ReturnType<typeof snapshot>,
        standing: ReturnType<typeof snapshot>,
        expected: unknown,
        source: string,
        enter: () => unknown,
      ) {
        if (clearFirst) {
          checkCorrection(empty, { success: true }, () => reset(source));
          expect(stored(source)).not.toHaveProperty('score');
          vi.restoreAllMocks();
        }
        checkCorrection(standing, expected, enter);
      }

      it(`${eventType} ${action} a double default after the other feeder is abandoned`, () => {
        const { main, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 103000003);
        const source = main(1, 2);
        const reserve = () => {
          submit(true, true)(source, { matchUpStatus: DOUBLE_DEFAULT });
          placeBye(3);
        };
        const abandon = () => submit(true, true)(main(1), { matchUpStatus: ABANDONED });
        const enter = () => submit(true, false)(source, played(2));
        // The manual BYE can only be placed while the opposite place is a BYE.
        reserve();
        reset(source);
        abandon();
        const empty = snapshot();
        const expected = enter();
        const standing = snapshot();
        restart();
        reserve();
        submit(true)(main(1), wo1);
        abandon();
        checkEntry(empty, standing, expected, source, enter);
      });

      it(`${eventType} ${action} a double walkover after clearing the opposite feeder`, () => {
        const { main, restart } = heldDraw(FIRST_ROUND_LOSER_CONSOLATION, 16, 103000340, 16);
        const source = main(1, 6);
        const reserve = () => {
          submit(true, true)(source, { matchUpStatus: DOUBLE_WALKOVER });
          placeBye(5);
        };
        const enter = () => submit(true, true)(source, played(1));
        reserve();
        reset(source);
        const empty = snapshot();
        const expected = enter();
        const standing = snapshot();
        restart();
        reserve();
        submit(true, true)(main(1, 5), played(1));
        reset(main(1, 5));
        checkEntry(empty, standing, expected, source, enter);
      });

      it(`${eventType} ${action} a double walkover when the other loss has already reopened its place`, () => {
        const { main, restart } = heldDraw(DOUBLE_ELIMINATION, 13, eventType === SINGLES ? 109000458 : 3, 16);
        const source = main(1, 5);
        const award: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
        const open = () => {
          submit(true, true)(main(1, 4), award);
          placeBye(5);
          submit(true)(main(1, 3), wo1);
        };
        const enter = () => submit(true, true)(source, played(2));
        open();
        const empty = snapshot();
        const expected = enter();
        const standing = snapshot();
        restart();
        open();
        submit(true, false)(main(2, 2), award);
        submit(true)(source, walkovers);
        reset(main(2, 2));
        checkEntry(empty, standing, expected, source, enter);
      });
    }
  });

  describe('linked arrivals and withdrawals', () => {
    it(`${eventType} withdraws a double default when the two reservations have no place in the final`, () => {
      const { main, back, restart } = heldDraw(
        FIRST_MATCH_LOSER_CONSOLATION,
        9,
        eventType === SINGLES ? 91000787 : 5,
        16,
      );
      const win = () => submit(true)(main(2, 2), { winningSide: 2 });
      const other = () => submit(true)(main(1, 2), defaults);
      other();
      const expected = win();
      const standing = snapshot();
      expect(stored(back(4)).drawPositions).toContain(2);
      restart();
      submit(true, true)(main(2, 2), defaults);
      other();
      expect(stored(main(3)).matchUpStatus).toBe(DEFAULTED);
      checkCorrection(standing, expected, win);
    });

    it(`${eventType} stops a carried walkover at the player replacing a hand BYE`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 91000128);
      const open = () => {
        submit(false, true)(main(1), wo2);
        submit(false, true)(main(1, 2), wo2);
      };
      const enter = () => submit(false, false)(main(2), wo2);
      open();
      submit(false, false)(main(1, 4), wo1);
      const expected = enter();
      const standing = snapshot();
      expect(stored(back(2)).matchUpStatus).toBe(WALKOVER);
      expect(stored(back(3))).not.toHaveProperty('sideExitProvenance');
      restart();
      open();
      placeBye(1);
      submit(false, false)(main(1, 4), wo1);
      expect(stored(back(2)).sideExitProvenance).toBeDefined();
      checkCorrection(standing, expected, enter);
    });

    it(`${eventType} keeps the occupied places past two exits meeting on the loser link`, () => {
      const { main, back, restart } = heldDraw(COMPASS, 8, 91000898);
      const first = () => {
        submit(false)(main(1, 3), { matchUpStatus: DOUBLE_WALKOVER });
        submit(false, false)(main(1, 4), { winningSide: 2 });
        placeBye(1, 'South');
        submit(false, false)(main(1, 4), { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true });
      };
      const meet = () =>
        submit(false, true)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      const opposite = () => {
        submit(false, false)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(false, true)(main(1), played(1));
        checkChange({ success: true, context: {} }, () =>
          submit(false, false)(back(1), { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } }),
        );
        vi.restoreAllMocks();
      };
      first();
      const expected = meet();
      opposite();
      const standing = snapshot();
      restart();
      first();
      opposite();
      checkCorrection(standing, expected, meet);
      expect(stored(back(1, 2)).matchUpStatus).toBe(DOUBLE_WALKOVER);
    });

    it(`${eventType} follows the losing player beside a hand BYE through two free passes`, () => {
      const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 14, 79000049, 16);
      const earlier = () => {
        submit(true, true)(main(1, 4), { matchUpStatus: DOUBLE_WALKOVER });
        placeBye(12);
        submit(true, false)(main(1, 4), { matchUpStatus: INCOMPLETE });
        submit(true, true)(main(1, 3), { matchUpStatus: WALKOVER, winningSide: 1 });
      };
      const next = () => submit(true)(main(1, 6), { matchUpStatus: DOUBLE_DEFAULT });
      const other = () => submit(true, true)(main(1, 2), wo2);
      const meet = () => submit(true)(main(1, 7), defaults);
      earlier();
      next();
      const expected = meet();
      other();
      const standing = snapshot();
      restart();
      earlier();
      next();
      other();
      expect(stored(back(3, 2)).matchUpStatus).toBe(WALKOVER);
      checkCorrection(standing, expected, meet);
      expect(stored(back(3, 2)).matchUpStatus).toBe(DOUBLE_WALKOVER);
    });

    it(`${eventType} replaces a reserved first loss when the new loser qualifies after an exchange`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 15, 97385002, 16);
      const open = () => {
        submit(true)(main(1, 2), wo1);
        submit(true, true, true)(main(2), wo2);
        submit(true, undefined, true)(main(1, 4), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(true, false, true)(main(1, 3), played(1));
      };
      const change = () => submit(true, false, true)(main(2, 2), { ...wo1, score: { sets: [] } });
      const later = () => submit(true, undefined, true)(main(3), wo2);
      open();
      change();
      later();
      const standing = snapshot();
      expect(stored(back(2, 2)).matchUpStatus).toBe(TO_BE_PLAYED);
      restart();
      open();
      submit(true, true, true)(main(2, 2), { matchUpStatus: RETIRED, winningSide: 2, score: { sets: [] } });
      later();
      expect(stored(back(2, 2)).matchUpStatus).toBe(BYE);
      checkCorrection(standing, { success: true }, change);
    });
    it(`${eventType} clears a scoreless abandoned rematch with both of its players`, () => {
      const { main } = heldDraw(DOUBLE_ELIMINATION, 6, 97384055);
      const decider = matchUpsOf(draw().structures!.find((s) => s.structureName === 'Decider')!)![0].matchUpId;
      submit(true, true)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 2 });
      submit(true, true)(main(2), walkovers);
      const standing = snapshot();
      submit(true, true)(main(1, 3), walkovers);
      submit(true, true)(decider, { matchUpStatus: ABANDONED });
      expect(stored(decider).matchUpStatus).toBe(ABANDONED);
      checkCorrection(standing, { success: true }, () =>
        submit(true, false)(main(1, 3), { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }),
      );
    });

    it(`${eventType} leaves the entered incomplete result beyond two BYEs in place`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 91000585);
      const other = () => {
        submit(true)(main(1), { winningSide: 1 });
        submit(true, true)(main(1, 4), defaults);
        submit(true, true)(main(1, 2), walkovers);
      };
      const incomplete = () => submit(true, true)(back(3), { matchUpStatus: INCOMPLETE });
      const change: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } };
      other();
      submit(true, false)(main(1, 3), { ...change, score: played(2).score });
      incomplete();
      const standing = snapshot();
      restart();
      other();
      submit(true, false)(main(1, 3), played(2));
      incomplete();
      checkCorrection(standing, { success: true, context: {} }, () => submit(true, true)(main(1, 3), change));
      expect(stored(back(3)).matchUpStatus).toBe(INCOMPLETE);
    });

    it(`${eventType} takes back a carried walkover when the opposite player wins on court`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 12, 98235103, 16);
      const correct = () => submit(true, false, true)(main(1, 5), played(1));
      const opposite = () =>
        submit(true, false)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      const arrive = () => submit(true, false, true)(main(2, 2), { winningSide: 1 });
      correct();
      const before = snapshot();
      opposite();
      const expected = arrive();
      const standing = snapshot();
      restart();
      submit(true, false, true)(main(1, 5), { ...walkovers, score: { sets: [] } });
      submit(true, true, true)(main(1, 5), { matchUpStatus: WALKOVER, winningSide: 2 });
      expect(stored(back(2, 3)).matchUpStatus).toBe(WALKOVER);
      checkCorrection(before, { success: true }, correct);
      opposite();
      vi.restoreAllMocks();
      checkCorrection(standing, expected, arrive);
    });

    it(`${eventType} reopens an automatic final when a first loss replaces the free pass`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 5, eventType === SINGLES ? 98235129 : 1);
      const open = () => {
        submit(true, undefined, true)(main(1, 2), wo1);
        submit(true, true, true)(main(2, 2), { ...wo2, score: { sets: [] } });
      };
      const enter = () =>
        submit(
          true,
          undefined,
          true,
        )(main(2), { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' }, score: { sets: [] } });
      open();
      const expected = enter();
      const standing = snapshot();
      restart();
      placeBye(1);
      open();
      expect(stored(back(3)).winningSide).toBeDefined();
      checkCorrection(standing, expected, enter);
    });
    it(`${eventType} changes the winner when a hand BYE kept the previous loser out`, () => {
      const { main, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 6, 97000156);
      const open = () => {
        submit(true)(main(1, 2), played(2));
        placeBye(1);
      };
      const retire = () =>
        submit(true)(main(2), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
      open();
      retire();
      const standing = snapshot();
      restart();
      open();
      submit(true, true)(main(2), { winningSide: 1 });
      checkCorrection(standing, { success: true, context: {} }, retire);
    });

    it(`${eventType} leaves the final open when both players advance beside the BYEs`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 109000828);
      const exit = () => submit(false, true)(main(1, 4), walkovers);
      const arrive = () => submit(false, false)(main(1, 3), wo2);
      const first = () => submit(false)(main(1), { winningSide: 1 });
      const other = () => submit(false, true)(main(1, 2), defaults);
      exit();
      placeBye(6);
      submit(false)(main(1, 4), clear);
      arrive();
      exit();
      const left = first();
      const right = other();
      const standing = snapshot();
      expect(stored(back(3)).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(back(3)).drawPositions).toStrictEqual([3, 5]);
      for (const [before, last, expected] of [
        [first, other, right],
        [other, first, left],
      ] as const) {
        restart();
        exit();
        placeBye(6);
        arrive();
        before();
        checkCorrection(standing, expected, last);
        vi.restoreAllMocks();
      }
    });

    it(`${eventType} removes the old score but keeps the incomplete match beyond the BYE`, () => {
      const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 6, 98236172);
      const open = (playedFirst: boolean) => {
        submit(true, true)(main(1, 3), wo2);
        if (playedFirst) submit(true, true)(main(1, 2), played(1));
        else submit(true, false)(main(1, 2), wo1);
        submit(true, false)(main(2, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(true)(back(2), { matchUpStatus: INCOMPLETE });
      };
      open(false);
      const standing = snapshot();
      restart();
      open(true);
      checkCorrection(standing, { success: true, context: {} }, () => submit(true, true)(main(1, 2), wo1));
      expect(stored(back(2)).matchUpStatus).toBe(INCOMPLETE);
    });
  });

  describe('protected final and exchanges', () => {
    for (const scored of [false, true]) {
      it(`${eventType} withdraws just the changed carry under a double walkover, scored ${scored}`, () => {
        const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 79000071);
        const id = main(1, 4);
        const first = () => submit(true, true)(main(1, 3), wo1);
        const later = () => submit(true, true)(main(2, 2), walkovers);
        const replacement = { ...firstDefault, score: { sets: [] } };
        const result = scored ? { winningSide: 2, score: played(2).score } : replacement;
        first();
        submit(true, scored)(id, result);
        later();
        const standing = snapshot();
        expect(stored(back(1, 2))).toMatchObject({
          matchUpStatus: WALKOVER,
          winningSide: 2,
          sideStatusCodes: { 1: 'W1' },
        });
        expect(stored(back(2, 2)).drawPositions).toContain(6);
        restart();
        submit(true, true)(id, { ...wo2, score: { sets: [] } });
        first();
        later();
        expect(stored(back(1, 2)).matchUpStatus).toBe(DOUBLE_WALKOVER);
        if (scored) submit(true, false, true)(id, replacement);
        checkCorrection(standing, { success: true }, () => submit(true, scored, true)(id, result));
      });
    }

    it(`${eventType} exchanges players in both finals without taking back an earned place`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 5, 79000084);
      const start = () => {
        submit(true, true)(main(1, 2), wo1);
        submit(true)(main(2, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
      };
      const later = () => submit(true, false)(back(3), { matchUpStatus: WALKOVER, winningSide: 1 });
      const finish = { ...wo1, score: { sets: [] } };
      start();
      submit(true, false)(main(2), finish);
      later();
      const standing = snapshot();
      restart();
      start();
      submit(true, true)(main(2), {
        matchUpStatus: RETIRED,
        winningSide: 2,
        sideStatusCodes: { 1: 'RJ' },
        score: { sets: [] },
      });
      later();
      submit(true, true)(main(2), { winningSide: 2 });
      expect(stored(back(2)).winningSide).toBe(1);
      checkCorrection(standing, { success: true }, () => submit(true, true, true)(main(2), finish));
    });

    it(`${eventType} relabels the carry through the BYE before a played final`, () => {
      const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 5, 79000125);
      const start = (source: MatchUpOutcome) => {
        submit(true)(main(2, 2), { ...secondDefault, score: { sets: [] } });
        submit(true, true)(main(1, 2), source);
        submit(true)(main(2), { ...wo2, score: { sets: [] } });
        submit(true, true)(back(3), wo2);
      };
      start(wo2);
      const standing = snapshot();
      expect(stored(back(2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } });
      restart();
      start(firstDefault);
      expect(stored(back(2))).toMatchObject({ matchUpStatus: DEFAULTED, sideStatusCodes: { 2: 'DM' } });
      checkCorrection(standing, { success: true }, () => submit(true, true, true)(main(1, 2), wo2));
    });

    it(`${eventType} keeps the Decider when the two exchanged players meet again`, () => {
      const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 6, 3);
      const decider = matchUpsOf(draw().structures![2])![0].matchUpId;
      const enter = submit(true);
      const finish = (side: 1 | 2) => {
        enter(main(1, 2), played(2));
        submit(true, true)(main(2), { matchUpStatus: WALKOVER, winningSide: 1 });
        enter(main(1, 3), played(1));
        enter(main(2, 2), played(1));
        enter(main(3), played(side));
        enter(back(2, 2), played(2));
        enter(back(3), played(2));
        submit(true, false)(back(4), { matchUpStatus: DEFAULTED, winningSide: 1 });
        // The same players meet again. Their side numbers follow the sorted positions.
        enter(main(4), played(side));
        enter(decider, played(2));
      };
      finish(1);
      const standing = snapshot();
      restart();
      finish(2);
      checkCorrection(standing, { success: true }, () => submit(true, undefined, true)(main(3), played(1)));
    });

    for (const scored of [false, true]) {
      it(`${eventType} trades both later positions and keeps the deciding match, scored ${scored}`, () => {
        const { main, back } = heldDraw(DOUBLE_ELIMINATION, 5, 84000162);
        const decider = matchUpsOf(draw().structures![2])![0].matchUpId;
        submit(true)(main(1, 2), { matchUpStatus: RETIRED, winningSide: 2 });
        submit(true, true)(main(2), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(true, true)(main(2, 2), wo2);
        submit(true)(main(3), { ...secondDefault, score: { sets: [] } });
        submit(true, true)(back(4), played(2));
        submit(true, false)(main(4), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
        submit(true, true)(decider, scored ? played(2) : { matchUpStatus: INCOMPLETE, score: { sets: [] } });
        const before = structuredClone(stored(decider));
        expect(before).toMatchObject(
          scored
            ? {
                matchUpStatus: COMPLETED,
                winningSide: 2,
                score: { scoreStringSide1: '1-6 1-6' },
              }
            : { matchUpStatus: INCOMPLETE },
        );
        const player = (s: number, p: number) =>
          positionAssignmentsOf(draw().structures![s])!.find((a) => a.drawPosition === p)!.participantId;
        expect(player(2, 1)).toBe(player(0, 8));
        checkChange({ success: true }, () =>
          submit(true, undefined, true)(main(2, 2), { winningSide: 1, score: played(1).score }),
        );
        expect(stored(main(2, 2))).toMatchObject({
          matchUpStatus: COMPLETED,
          winningSide: 1,
          score: { scoreStringSide1: '6-1 6-1' },
        });
        expect(stored(decider)).toStrictEqual(before);
        expect(player(2, 1)).toBe(player(0, 6));
        expect(player(1, 3)).toBe(player(0, 8));
        expect(stored(back(2, 2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
      });
    }

    it(`${eventType} updates the second loss along both linked paths on an exchange`, () => {
      const { main, back, restart } = heldDraw(OLYMPIC, 8, 85000020);
      const start = (source: MatchUpOutcome) => {
        submit(false, true)(main(1), played(2));
        submit(false, true)(main(1, 2), source);
        submit(false, true)(main(1, 3), played(2));
        submit(false, true)(main(1, 4), played(1));
        submit(false, true)(back(1, 2), wo1);
        submit(false, true)(back(2), { ...wo2, score: { sets: [] } });
      };
      start(firstDefault);
      const standing = snapshot();
      expect(stored(back(1))).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
      restart();
      start(wo2);
      expect(stored(back(1)).matchUpStatus).toBe(WALKOVER);
      checkCorrection(standing, { success: true }, () => submit(false, true, true)(main(1, 2), firstDefault));
    });

    it(`${eventType} repeats a retirement above an entered double default`, () => {
      const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP, 5, eventType === SINGLES ? 121000534 : 1);
      const enter = submit(true, true);
      enter(main(2, 2), wo2);
      enter(main(1, 2), wo2);
      enter(main(2), played(2));
      const retirement = { matchUpStatus: RETIRED, winningSide: 1 } as const;
      enter(main(3), { ...retirement, sideStatusCodes: { 2: 'RJ' } });
      enter(back(4), defaults);
      expect(stored(back(4)).matchUpStatus).toBe(DOUBLE_DEFAULT);
      checkCorrection(snapshot(), { success: true }, () => enter(main(3), retirement));
    });

    it(`${eventType} repeats a retirement above an entered rematch`, () => {
      const { main, back } = heldDraw(DOUBLE_ELIMINATION, 6, 127000365);
      const enter = submit(false, false);
      enter(main(1, 2), wo1);
      enter(main(1, 3), played(2));
      enter(main(2), { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
      enter(main(2, 2), played(2));
      enter(main(3), wo1);
      submit(false)(back(2), { matchUpStatus: WALKOVER, winningSide: 2 });
      enter(back(2, 2), { winningSide: 1 });
      enter(back(3), { winningSide: 1 });
      submit(false, true)(back(4), { winningSide: 2 });
      const retirement: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } };
      enter(main(4), retirement);
      const decider = matchUpsOf(draw().structures![2])![0].matchUpId;
      enter(decider, wo2);
      expect(stored(decider)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
      checkCorrection(snapshot(), { success: true }, () => submit(false, true)(main(4), retirement));
    });

    it(`${eventType} protects an entered semifinal beyond a hand BYE`, () => {
      const { main, back } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 10, eventType === SINGLES ? 103000905 : 4, 16);
      submit(true)(main(1, 2), wo1);
      placeBye(1);
      submit(true, false)(main(2, 2), played(2));
      protectFinal(
        back(3),
        () => submit(true)(back(3), { matchUpStatus: WALKOVER, winningSide: 2 }),
        main(2),
        wo2,
        undefined,
        true,
      );
    });

    it(`${eventType} resets the abandoned final when the two automatic advances are withdrawn`, () => {
      const { main, restart } = heldDraw(DOUBLE_ELIMINATION, 8, 103000688);
      const enter = submit(false, true);
      const start = () => {
        enter(main(1, 2), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
        submit(false)(main(1), walkovers);
      };
      const replace = () =>
        enter(main(1, 3), { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
      start();
      submit(false)(main(1, 4), walkovers);
      const expected = replace();
      const standing = snapshot();
      expect(stored(main(4)).matchUpStatus).toBe(TO_BE_PLAYED);
      restart();
      start();
      submit(false, false)(main(1, 3), walkovers);
      submit(false)(main(1, 4), walkovers);
      enter(main(4), { matchUpStatus: ABANDONED });
      expect(stored(main(4)).drawPositions).toStrictEqual([3, 4]);
      checkCorrection(standing, expected, replace);
      expect(stored(main(4))).not.toHaveProperty('score');
    });

    it(`${eventType} carries a default replacing a retirement without dropping points`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 103000560);
      const retire: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } };
      const replace: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } };
      const enter = submit(true, true);
      enter(main(1, 4), retire);
      const expected = enter(main(1, 3), { ...replace, score: played(2).score });
      const standing = snapshot();
      expect(stored(back(3)).drawPositions).toContain(6);
      restart();
      enter(main(1, 4), retire);
      submit(true, false)(main(1, 3), played(2));
      submit(true)(main(1, 3), retire);
      expect(stored(back(1, 2)).matchUpStatus).toBe(TO_BE_PLAYED);
      checkCorrection(standing, expected, () => enter(main(1, 3), replace));
    });

    it(`${eventType} keeps the player beside a hand BYE when the other link sends a BYE`, () => {
      const { main, back, restart } = heldDraw(COMPASS, 8, 103000600);
      const enter = submit(true, true);
      const open = () => {
        submit(true, false)(main(1, 2), walkovers);
        submit(true)(main(1, 3), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
        enter(main(1, 4), { winningSide: 2 });
        placeBye(2, 'South');
        enter(main(1, 2), played(2));
      };
      const send = () => enter(main(1), walkovers);
      const play = () => enter(back(1, 2), { winningSide: 2 });
      open();
      const expected = send();
      play();
      const standing = snapshot();
      restart();
      open();
      play();
      checkCorrection(standing, expected, send);
    });

    it(`${eventType} retains a terminal pair of player and hand BYE on a repeat double default`, () => {
      const { main, restart } = heldDraw(CURTIS_CONSOLATION, 6, 121000804);
      const enter = submit(true, true);
      const source = main(1, 3);
      const send = () => submit(true, false)(source, { matchUpStatus: DOUBLE_DEFAULT });
      const play = () => enter(main(2), played(2));
      send();
      placeBye(1);
      enter(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
      play();
      const standing = snapshot();
      restart();
      enter(source, defaults);
      placeBye(1);
      enter(source, clear);
      enter(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
      play();
      checkCorrection(standing, { success: true }, send);
    });

    it(`${eventType} replaces the BYE position already passed through two rounds`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 103000003);
      const other = () => submit(true, true)(main(1, 3), walkovers);
      const reserve = () => {
        submit(true, true)(main(1, 2), { matchUpStatus: DOUBLE_DEFAULT });
        placeBye(3);
      };
      const arrive = () => submit(true)(main(1), wo1);
      reserve();
      const expected = arrive();
      other();
      const standing = snapshot();
      expect(stored(back(3)).drawPositions).toStrictEqual([4, 6]);
      restart();
      other();
      reserve();
      expect(stored(back(3)).drawPositions).toStrictEqual([3, 6]);
      checkCorrection(standing, expected, arrive);
    });

    it(`${eventType} takes the carried exit back from the final when two BYEs split`, () => {
      const { main, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 8, 127000412);
      const start = () => {
        submit(true, false)(main(1), wo2);
        submit(true, true)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
        submit(true, true)(main(1, 3), defaults);
      };
      const advance = () => submit(true, true)(main(2), { matchUpStatus: WALKOVER, winningSide: 2 });
      const arrive = () => submit(true)(main(1, 4), wo1);
      start();
      placeBye(6);
      const expected = arrive();
      advance();
      const standing = snapshot();
      restart();
      start();
      advance();
      placeBye(6);
      checkCorrection(standing, expected, arrive);
    });

    it(`${eventType} awards a new arrival the opposing exit owed through a BYE`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 109000496);
      const start = () => {
        submit(false, true)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
        submit(false, true)(main(1, 3), wo2);
        submit(false, false)(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
      };
      const arrive = () => submit(false, true)(main(1), walkovers);
      placeBye(2);
      start();
      const expected = arrive();
      const standing = snapshot();
      expect(stored(back(3))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
      restart();
      start();
      placeBye(2);
      checkCorrection(standing, expected, arrive);
    });

    function protectFinal(
      final: string,
      enterFinal: () => unknown,
      id: string,
      outcome: MatchUpOutcome,
      carry: boolean | undefined,
      doubleExitPropagateBye = false,
    ) {
      // Without the final, the loss can go straight into the consolation.
      const unplayed = structuredClone(storedRecord());
      const expected = submit(doubleExitPropagateBye, carry)(id, outcome);
      const standing = snapshot();
      expect(engine.setState(unplayed, false).success).toBe(true);
      enterFinal();
      const before = structuredClone(storedRecord());
      deleteNotices();
      const changed = vi.fn();
      setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: changed, [MODIFY_MATCHUP]: changed } });
      const old = vi.spyOn(writer, 'setMatchUpState');
      const copied = vi.spyOn(recording, 'recordWholeCall');
      const { stack, ...answer } = engine.setMatchUpStatus({
        drawId,
        matchUpId: id,
        outcome: structuredClone(outcome),
        ...(carry !== undefined && { propagateExitStatus: carry }),
        policyDefinitions: { progression: { doubleExitPropagateBye } },
      });
      expect(answer).toStrictEqual({ error: RESULTS_DOWNSTREAM, context: { blockingMatchUpId: final } });
      expect(storedRecord()).toStrictEqual(before);
      expect(changed).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
      expect(copied).not.toHaveBeenCalled();
      vi.restoreAllMocks();
      submit(doubleExitPropagateBye)(final, clear);
      expect(stored(final)).not.toHaveProperty('score');
      checkCorrection(standing, expected, () => submit(doubleExitPropagateBye, carry)(id, outcome));
    }

    it(`${eventType} protects a final scored after the other place was closed by hand`, () => {
      const { main, back } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 8, 79000935);
      const enter = submit(false);
      enter(main(1), played(1));
      enter(main(1, 2), { winningSide: 1 });
      enter(back(1), wo1);
      enter(main(2), played(2));
      submit(false, true)(main(1, 3), wo1);
      enter(main(1, 4), { winningSide: 1 });
      placeBye(2);
      protectFinal(back(3), () => enter(back(3), played(1)), main(2, 2), played(2), true);
    });

    it(`${eventType} protects a walkover entered above a hand BYE`, () => {
      const { main, back } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 7, 85000135);
      submit(true, true)(main(1, 2), played(2));
      submit(true, true)(main(2), clear);
      placeBye(1);
      submit(true)(main(1, 3), { matchUpStatus: RETIRED, winningSide: 1 });
      protectFinal(
        back(3),
        () => submit(true, false)(back(3), wo2),
        main(2),
        { matchUpStatus: WALKOVER, winningSide: 2 },
        true,
        true,
      );
    });

    it(`${eventType} protects a scored final when the first loss sends no exit`, () => {
      const { main, back } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 7, 740003);
      submit(false, true)(main(1, 2), { winningSide: 1 });
      submit(false, true)(main(1, 4), wo1);
      submit(false, false)(main(1, 3), { winningSide: 1 });
      submit(false, false)(main(2), wo2);
      placeBye(2);
      submit(false, true)(back(2), wo1);
      protectFinal(back(3), () => submit(false, false)(back(3), played(2)), main(2, 2), wo1, false);
    });
  });

  describe('standing claims', () => {
    for (const result of [walkovers, defaults]) {
      it(`${eventType} saves the submitted reasons beside an empty score on a repeated ${result.matchUpStatus}`, () => {
        const { main, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 7, 79000014);
        const id = main(1, 4);
        const expected = submit(false)(id, result);
        const standing = snapshot();
        restart();
        submit(false)(id, { matchUpStatus: result.matchUpStatus });
        expect(stored(id)).not.toHaveProperty('sideStatusCodes');
        checkCorrection(standing, expected, () => submit(false)(id, { ...result, score: { sets: [] } }));
      });
    }

    it(`${eventType} removes the place advanced by a double walkover when it is cleared`, () => {
      const { main, restart } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 7, 79000498);
      const play = () => {
        submit(false)(main(1, 2), played(2));
        submit(false)(main(1, 4), { winningSide: 2 });
      };
      const carry = () => submit(false, true)(main(2, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
      play();
      carry();
      const standing = snapshot();
      restart();
      play();
      submit(false)(main(1, 3), walkovers);
      carry();
      checkCorrection(standing, { success: true }, () => submit(false, true)(main(1, 3), clear));
    });

    for (const result of [wo2, { winningSide: 1 }]) {
      it(`${eventType} gives the shared place to the new loser with side ${result.winningSide} winning`, () => {
        const { main, back } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 16, 84000712, 16);
        submit(false, true)(main(1, 4), walkovers);
        placeBye(7);
        const next = back(2, 2);
        expect(stored(back(1, 2)).matchUpStatus).toBe(BYE);
        checkChange({ success: true, context: {} }, () => submit(false, true)(main(1, 3), result));
        expect(stored(back(1, 2)).matchUpStatus).toBe(BYE);
        const [source, consolation] = draw().structures!;
        const position = stored(main(1, 3)).drawPositions![result.winningSide === 1 ? 1 : 0];
        const player = positionAssignmentsOf(source)!.find((s) => s.drawPosition === position)!.participantId;
        expect(player).toBeTruthy();
        expect(positionAssignmentsOf(consolation)!.find((s) => s.drawPosition === 8)?.participantId).toBe(player);
        if (result === wo2) {
          const mark = { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: main(1, 3) };
          expect(stored(next).matchUpStatus).toBe(WALKOVER);
          expect(stored(back(1, 2)).sideExitProvenance).toStrictEqual({
            [JSON.stringify(['loser', source.structureId, main(1, 3)])]: mark,
          });
          expect(stored(next).sideExitProvenance).toStrictEqual({
            [JSON.stringify(['winner', consolation.structureId, back(1, 2)])]: mark,
          });
        } else {
          expect(stored(next).matchUpStatus).toBe(TO_BE_PLAYED);
          for (const id of [back(1, 2), next]) expect(stored(id)).not.toHaveProperty('sideExitProvenance');
        }
        expect(stored(back(3)).drawPositions ?? []).not.toContain(8);
      });
    }

    it(`${eventType} re-enters the award with an explicit empty score`, () => {
      const { main, back } = heldDraw(COMPASS, 8, 85000039);
      submit(false, true)(main(1), wo1);
      submit(false, false)(main(1, 2), played(1));
      const id = back(1);
      expect(stored(id)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
      checkCorrection(snapshot(), { success: true, context: {} }, () =>
        submit(false)(id, { matchUpStatus: WALKOVER, winningSide: 2, score: { sets: [] } }),
      );
    });

    it(`${eventType} withdraws the carry when a walkover is reopened with an empty score`, () => {
      const { main, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 6, 84000116);
      const source = main(1, 3);
      const open = () => submit(true, true)(source, { matchUpStatus: INCOMPLETE, score: { sets: [] } });
      const expected = open();
      const standing = snapshot();
      restart();
      submit(true, true)(source, { matchUpStatus: WALKOVER, winningSide: 1 });
      submit(true, true)(main(2, 2), { matchUpStatus: CANCELLED });
      checkCorrection(standing, expected, open);
    });

    it(`${eventType} releases the cancelled pairing beyond two converging exits`, () => {
      const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 8, 79000004);
      const start = () => submit(false, true)(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 2 });
      const finish = () => submit(false)(main(1, 3), played(2));
      start();
      const expected = finish();
      const standing = snapshot();
      restart();
      submit(false, true)(main(1, 3), walkovers);
      start();
      submit(false, true)(back(3), { matchUpStatus: CANCELLED });
      checkCorrection(standing, expected, finish);
    });

    for (const later of [{ matchUpStatus: ABANDONED }, { matchUpStatus: DOUBLE_WALKOVER }] as MatchUpOutcome[]) {
      it(`${eventType} keeps ${later.matchUpStatus} past a BYE when only the source label changes`, () => {
        const { main, back, restart } = heldDraw(DOUBLE_ELIMINATION, 7, 79000389);
        const start = (exit: MatchUpOutcome) => {
          submit(true, false)(main(1, 2), { winningSide: 1 });
          submit(true, false)(main(1, 4), played(2));
          submit(true, true)(main(1, 3), wo1);
          const response = submit(true, false)(main(2), exit);
          submit(true, true)(main(2, 2), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
          if (later.matchUpStatus === DOUBLE_WALKOVER) submit(true, true)(back(2, 2), played(2));
          submit(true, true)(back(3), later);
          return response;
        };
        const expected = start(walkovers);
        const standing = snapshot();
        restart();
        start(defaults);
        checkCorrection(standing, expected, () => submit(true)(main(2), walkovers));
      });
    }

    it(`${eventType} carries a repeated walkover through a BYE to a scoreless unfinished match`, () => {
      const { main, back, restart } = heldDraw(MODIFIED_FEED_IN_CHAMPIONSHIP, 6, 84000116);
      const source = main(1, 3);
      const others = () => {
        submit(true, false)(main(1, 2), wo1);
        submit(true, false)(main(2), { winningSide: 1 });
      };
      submit(true, true)(source, wo2);
      others();
      const standing = snapshot();
      restart();
      submit(true, false)(main(1, 2), wo1);
      submit(true, false)(source, played(2));
      submit(true, false)(main(2), { winningSide: 1 });
      submit(true, false)(back(2, 2), { matchUpStatus: INCOMPLETE });
      submit(true)(source, wo2);
      checkCorrection(standing, { success: true }, () =>
        submit(true, true)(source, { winningSide: 2, matchUpStatus: WALKOVER }),
      );
    });

    it(`${eventType} restores the opposite exit where two BYEs had met`, () => {
      const { main, restart } = heldDraw(COMPASS, 8, 85000166);
      const start = () => {
        submit(true, false)(main(1), defaults);
        submit(true, true)(main(1, 3), wo2);
        submit(true, true)(main(1, 4), firstDefault);
      };
      start();
      const standing = snapshot();
      restart();
      submit(true, false)(main(1), defaults);
      submit(true, true)(main(1, 3), wo2);
      submit(true, false)(main(1, 2), played(1));
      submit(true, true)(main(1, 4), firstDefault);
      submit(true)(main(1, 2), { matchUpStatus: DOUBLE_DEFAULT });
      checkCorrection(standing, { success: true }, () => submit(true, false)(main(1, 2), clear));
    });

    it(`${eventType} keeps the other loss beside a hand BYE when a retirement replaces a double exit`, () => {
      const { main, restart } = heldDraw(OLYMPIC, 6, 85000459);
      const start = () => {
        submit(true)(main(1, 3), { matchUpStatus: DEFAULTED, winningSide: 2 });
        submit(true, true)(main(2, 2), { matchUpStatus: CANCELLED });
        placeBye(2, 'North');
      };
      const other = () => submit(true, false)(main(2, 2), { matchUpStatus: RETIRED, winningSide: 1 });
      const finish = () =>
        submit(true)(main(1, 2), { matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
      start();
      other();
      const expected = finish();
      const standing = snapshot();
      restart();
      start();
      submit(true, true)(main(1, 2), walkovers);
      other();
      checkCorrection(standing, expected, finish);
    });

    for (const occupied of [true, false]) {
      it(`${eventType} takes back the reservation beyond a double exit with opposite place held ${occupied}`, () => {
        const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 15, 85000563, 16);
        const before = () =>
          submit(true)(main(1, 6), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
        const after = () => {
          submit(true, false)(back(1, 3), { matchUpStatus: DOUBLE_WALKOVER });
          if (occupied) submit(true, true)(main(1, 7), { matchUpStatus: DOUBLE_DEFAULT });
        };
        const id = main(1, 5);
        submit(true)(id, secondDefault);
        before();
        after();
        const standing = snapshot();
        restart();
        before();
        submit(true, false)(id, { matchUpStatus: RETIRED, winningSide: 2 });
        after();
        submit(true, false)(id, { winningSide: 2 });
        checkCorrection(standing, { success: true }, () => submit(true)(id, secondDefault));
      });
    }

    it(`${eventType} retains the hand BYE opposite a BYE after an abandoned match becomes a double exit`, () => {
      const { main, back, restart } = heldDraw(FIRST_MATCH_LOSER_CONSOLATION, 11, 85000695, 16);
      const id = main(1, 7);
      const start = () => {
        submit(false, true)(id, { matchUpStatus: ABANDONED });
        placeBye(11);
      };
      const finish = () => submit(false)(id, walkovers);
      start();
      submit(false)(id, clear);
      const expected = finish();
      const standing = snapshot();
      restart();
      start();
      checkCorrection(standing, expected, finish);
      expect(stored(back(1, 4)).matchUpStatus).toBe(BYE);
      expect(stored(back(1, 4))).not.toHaveProperty('sideExitProvenance');
    });

    it(`${eventType} names the hand BYE blocking a carried loss after a cancellation`, () => {
      const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 11, 127000178, 16);
      submit(true, false)(main(1, 7), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
      placeBye(3);
      submit(true)(main(2, 4), { matchUpStatus: CANCELLED });
      checkRefusal(main(2, 4), wo1, true, {
        error: INVALID_VALUES,
        info: `A hand-placed BYE at draw position 3 blocks the losing player's exit into matchUp ${back(2)}.`,
      });
    });

    it(`${eventType} names the hand BYE blocking a newly carried loss`, () => {
      const { main, back } = heldDraw(DOUBLE_ELIMINATION, 11, eventType === SINGLES ? 91000030 : 5, 16);
      placeBye(4);
      submit(true, false)(main(1, 2), wo1);
      submit(true)(main(2), { matchUpStatus: WALKOVER, winningSide: 1 });
      submit(true, true)(main(3), wo2);
      checkRefusal(main(2), wo1, true, {
        error: INVALID_VALUES,
        info: `A hand-placed BYE at draw position 4 blocks the losing player's exit into matchUp ${back(2)}.`,
      });
    });

    for (const scored of [true, false]) {
      it(`${eventType} reports the entered rematch before relabelling a walkover (scored ${scored})`, () => {
        const { main, back } = heldDraw(DOUBLE_ELIMINATION, 5, scored ? 91000352 : 121000136);
        const decider = matchUpsOf(draw().structures![2])![0].matchUpId;
        if (scored) {
          submit(false)(main(2), { matchUpStatus: WALKOVER, winningSide: 1 });
          submit(false)(main(1, 3), firstDefault);
          submit(false)(back(2), { matchUpStatus: RETIRED, winningSide: 2 });
          submit(false, false)(main(2, 2), { winningSide: 2 });
          submit(false, true)(main(3), wo2);
          submit(false, true)(back(3), { winningSide: 1 });
          submit(false, false)(main(4), wo2);
          submit(false)(decider, played(2));
        } else {
          submit(true, true)(main(2, 2), wo2);
          submit(true)(main(1, 2), walkovers);
          submit(true, false)(main(3), wo2);
          submit(true, true)(main(4), wo2);
          submit(true, true)(decider, { matchUpStatus: WALKOVER, winningSide: 1 });
        }
        checkRefusal(main(4), { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } }, !scored, {
          error: { message: 'Cannot change outcome', code: 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME' },
          info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
          context: { blockingMatchUpId: decider, currentMatchUpStatus: WALKOVER, matchUpStatus: DEFAULTED },
        });
      });
    }

    for (const carry of [true, undefined]) {
      it(`${eventType} awards the coded exit to the arriving finalist (carry ${carry})`, () => {
        const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 5, 135050067);
        const source = main(2, eventType === SINGLES ? 1 : 2);
        const arrive = () => submit(true, carry, !!carry)(main(3), played(1));
        const opposite = () => submit(true, undefined, true)(main(1, eventType === SINGLES ? 3 : 2), walkovers);
        submit(true, true, true)(source, { ...wo2, sideStatusCodes: { 1: 'WOWO' } });
        opposite();
        const expected = arrive();
        const standing = snapshot();
        expect(stored(back(4))).toMatchObject({
          matchUpStatus: WALKOVER,
          winningSide: 1,
          sideStatusCodes: { 2: 'WOWO' },
        });
        restart();
        submit(true)(source, walkovers);
        submit(true, true, true)(source, { matchUpStatus: WALKOVER, winningSide: 2 });
        opposite();
        expect(stored(back(4)).winningSide).toBeUndefined();
        checkCorrection(standing, expected, arrive);
      });
    }

    it(`${eventType} protects a closed seat when an unfinished match becomes a walkover`, () => {
      const { main, back } = heldDraw(COMPASS, 8, 135050143);
      submit(true, false)(main(1), walkovers);
      placeBye(2, 'West');
      submit(true, undefined, true)(main(1, 2), { matchUpStatus: INCOMPLETE, score: { sets: [] } });
      const feeders = [main(1), main(1, 2)].sort().join(', ');
      checkRefusal(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 }, true, {
        error: INVALID_VALUES,
        info: `The receiving feeder for matchUp ${back(1)} cannot be verified. Incoming feeders: ${feeders}.`,
      });
    });

    it(`${eventType} exchanges a winner whose new loss meets an exit after a BYE`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 6, 135050171);
      const enter = submit(false, true, true);
      const source = main(1, 2);
      const other = () => {
        enter(main(1, 3), wo2);
        enter(main(2, 2), { ...wo1, score: { sets: [] } });
      };
      const swap = () => enter(source, { ...wo2, score: { sets: [] } });
      other();
      const expected = swap();
      expect(stored(back(2)).matchUpStatus).toBe(DOUBLE_WALKOVER);
      const standing = snapshot();
      restart();
      submit(false, undefined, true)(source, { ...wo1, score: { sets: [] } });
      other();
      submit(false, undefined, true)(back(3), { matchUpStatus: WALKOVER, winningSide: 2 });
      checkCorrection(standing, expected, swap);
    });

    it(`${eventType} removes the pending walkover on a played exchange before the double default`, () => {
      const { main, back, restart } = heldDraw(FIRST_ROUND_LOSER_CONSOLATION, 7, 135050174);
      const source = main(1, 3);
      const play = () => submit(false, undefined, true)(source, played(1));
      const finish = () => submit(false, true, true)(main(1, 4), { ...defaults, score: { sets: [] } });
      play();
      const playedOnly = snapshot();
      const expected = finish();
      expect(stored(back(1, 2))).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
      const standing = snapshot();
      restart();
      submit(false, true, true)(source, wo2);
      expect(stored(back(1, 2)).matchUpStatus).toBe(WALKOVER);
      checkCorrection(playedOnly, { success: true }, play);
      checkCorrection(standing, expected, finish);
    });

    it(`${eventType} withdraws the default on both links while exchanging the semifinalist`, () => {
      const { main, back, restart } = heldDraw(OLYMPIC, 8, 135050182);
      const enter = submit(false, true, true);
      const other = () => enter(main(1, 4), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
      const semifinal = () => enter(main(2, 2), { matchUpStatus: WALKOVER, winningSide: 1, score: { sets: [] } });
      const source = main(1, 3);
      const swap = () => submit(false, false, true)(source, wo2);
      other();
      swap();
      semifinal();
      const standing = snapshot();
      expect(stored(back(1, 2)).matchUpStatus).toBe(TO_BE_PLAYED);
      restart();
      other();
      enter(source, { matchUpStatus: DEFAULTED, winningSide: 1, score: { sets: [] } });
      semifinal();
      expect(stored(back(1, 2)).matchUpStatus).toBe(DEFAULTED);
      checkCorrection(standing, { success: true }, swap);
    });

    it(`${eventType} clears just one path to the scoreless abandoned final`, () => {
      const { main, restart } = heldDraw(FIRST_ROUND_LOSER_CONSOLATION, 8, 103000688);
      const standing = () => {
        const enter = submit(false);
        enter(main(1, 2), { winningSide: 1 });
        enter(main(1, 3), { winningSide: 1 });
        enter(main(1, 4), { winningSide: 1 });
        enter(main(2, 2), { winningSide: 1 });
      };
      standing();
      const open = snapshot();
      expect(stored(main(3)).drawPositions).toStrictEqual([5]);
      restart();
      submit(false, false)(main(1), { matchUpStatus: DOUBLE_WALKOVER });
      standing();
      submit(false)(main(3), { matchUpStatus: ABANDONED });
      expect(stored(main(3)).drawPositions).toStrictEqual([3, 5]);
      checkCorrection(open, { success: true }, () => submit(false, true)(main(1), clear));
    });

    it(`${eventType} has no loser to send into the closed feed after a double walkover`, () => {
      const { main, back } = heldDraw(FEED_IN_CHAMPIONSHIP_TO_SF, 11, 127000178, 16);
      placeBye(3);
      submit(true, false)(main(1, 7), { matchUpStatus: DOUBLE_WALKOVER });
      expect(stored(back(2))).toMatchObject({ matchUpStatus: BYE, drawPositions: [3, 8] });
      const id = main(2, 4);
      expect(stored(id)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [16] });
      checkCorrection(snapshot(), { success: true, context: {} }, () => {
        const { stack, ...answer } = engine.setMatchUpStatus({
          drawId,
          matchUpId: id,
          outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
          policyDefinitions: {
            progression: { doubleExitPropagateBye: true },
            scoring: { requireParticipantsForScoring: false },
          },
          propagateExitStatus: true,
        });
        return answer;
      });
    });

    it(`${eventType} keeps a later entered walkover when the exchanged loser passed a BYE`, () => {
      const { main, back, restart } = heldDraw(FEED_IN_CHAMPIONSHIP, 6, 135050171);
      const source = main(1, 2);
      const playOn = () => {
        submit(false, true, true)(main(1, 3), wo2);
        submit(false, true, true)(main(2, 2), { ...wo1, score: { sets: [] } });
        submit(false)(main(2), played(1));
        submit(false, undefined, true)(back(3), { matchUpStatus: WALKOVER, winningSide: 2 });
      };
      submit(false, false)(source, wo2);
      playOn();
      const standing = snapshot();
      expect(stored(back(3))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [3, 5] });
      restart();
      submit(false, undefined, true)(source, { ...wo1, score: { sets: [] } });
      playOn();
      checkCorrection(standing, { success: true }, () =>
        submit(false, true, true)(source, { ...wo2, score: { sets: [] } }),
      );
    });

    it(`${eventType} reports the double walkover holding an exchanged player's award`, () => {
      const { main, back } = heldDraw(OLYMPIC, 8, 135050182);
      submit(false, true, true)(main(1, 4), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
      submit(false, true)(main(1), played(2));
      submit(false, false, true)(main(1, 3), wo2);
      submit(false, true)(main(1, 2), wo1);
      submit(false, undefined, true)(back(1, 2), wo1);
      submit(false, false, true)(back(2), walkovers);
      checkRefusal(
        main(1, 2),
        { matchUpStatus: RETIRED, winningSide: 2, score: { sets: [] }, sideStatusCodes: { 1: 'RJ' } },
        false,
        {
          error: { message: 'Cannot change outcome', code: 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME' },
          info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
          context: { currentMatchUpStatus: WALKOVER, blockingMatchUpId: back(2), matchUpStatus: RETIRED },
        },
        true,
      );
    });

    function checkRefusal(
      id: string,
      outcome: MatchUpOutcome,
      doubleExitPropagateBye: boolean,
      expected: unknown,
      exchange = false,
    ) {
      const before = structuredClone(storedRecord());
      const changed = vi.fn();
      deleteNotices();
      setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: changed, [MODIFY_MATCHUP]: changed } });
      const old = vi.spyOn(writer, 'setMatchUpState');
      const copied = vi.spyOn(recording, 'recordWholeCall');
      const { stack, ...answer } = engine.setMatchUpStatus({
        drawId,
        matchUpId: id,
        outcome: structuredClone(outcome),
        propagateExitStatus: !exchange,
        ...(exchange && { allowChangePropagation: true }),
        policyDefinitions: {
          progression: { doubleExitPropagateBye },
          ...(exchange && { scoring: { propagateRetirementAsExit: false } }),
        },
      });
      expect(answer).toStrictEqual(expected);
      expect(storedRecord()).toStrictEqual(before);
      expect(changed).not.toHaveBeenCalled();
      expect(copied).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
    }

    it(`${eventType} reports the played rematch before repeating a walkover`, () => {
      const { main, back } = heldDraw(DOUBLE_ELIMINATION, 5, 79000903);
      const decider = matchUpsOf(draw().structures!.find((s) => s.structureName === 'Decider')!)![0].matchUpId;
      submit(true)(main(1, 3), { winningSide: 2 });
      submit(true)(main(2, 2), played(2));
      submit(true)(main(2), { matchUpStatus: RETIRED, winningSide: 2 });
      submit(true)(back(2), secondDefault);
      submit(true, true)(main(3), wo1);
      submit(true, true)(main(2, 2), wo2);
      submit(true, true)(main(4), wo2);
      submit(true)(decider, { winningSide: 2 });
      checkRefusal(main(4), wo2, true, {
        error: { message: 'Cannot change outcome', code: 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME' },
        info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
        context: { blockingMatchUpId: decider, currentMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER },
      });
    });

    it(`${eventType} reports the closed loser seat when one of two carried walkovers is withdrawn`, () => {
      const { main, back } = heldDraw(OLYMPIC, 16, 85000495, 16);
      submit(false, true)(main(1, 3), wo1);
      submit(false, true)(main(1, 4), wo2);
      placeBye(2, 'South');
      const receiver = matchUpsOf(draw().structures!.find((s) => s.structureName === 'South')!)!.find(
        (m) => m.roundNumber === 1 && m.roundPosition === 1,
      )!;
      const feeders = [back(1), back(1, 2)].sort().join(', ');
      checkRefusal(main(1, 3), played(1), false, {
        error: INVALID_VALUES,
        info: `The receiving feeder for matchUp ${receiver.matchUpId} cannot be verified. Incoming feeders: ${feeders}.`,
        context: { progressExitStatus: true },
      });
    });
  });
}
