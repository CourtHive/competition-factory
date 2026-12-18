import { compareSavedDraws, savedDrawVariants } from './compareSavedDraws';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { expect, it } from 'vitest';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition, MatchUp, Tournament } from '@Types/tournamentTypes';

function fixture() {
  const m: MatchUp = {
    matchUpId: 'source',
    drawPositions: [1, 2],
    matchUpStatus: TO_BE_PLAYED,
    winnerMatchUpId: 'landing',
    schedule: { scoredTime: '2026-01-01T00:00:00.000Z' },
  };
  const drawDefinition: DrawDefinition = {
    drawId: 'draw',
    structures: [{ structureId: 'main', matchUps: [m, { matchUpId: 'landing', matchUpStatus: TO_BE_PLAYED }] }],
  };
  const record: Tournament = {
    tournamentId: 'tournament',
    events: [{ eventId: 'event', drawDefinitions: [drawDefinition] }],
  };
  return { record, drawDefinition, params: { matchUpId: m.matchUpId } };
}
type Call = ReturnType<typeof fixture>;
const source = (call: Call) => matchUpsOf(call.drawDefinition.structures?.[0])![0];
const seen = (call: Call) => ({ record: call.record, result: source(call), notices: ['first', 'second', 'second'] });

it('replays each edit independently and keeps the call, return and stored draw bound', () => {
  const call = fixture();
  const original = structuredClone(call);
  const run = (copy: Call) => {
    expect(copy.record.events?.[0].drawDefinitions?.[0]).toBe(copy.drawDefinition);
    expect(source(copy).notes).toBeUndefined();
    source(copy).notes = 'played';
    return seen(copy);
  };
  const results = [...compareSavedDraws({ call, reference: run, candidate: run })];
  expect(results.map((x) => x.name)).toEqual([
    'original',
    'source/winnerMatchUpId',
    'source/matchUpStatus',
    'source/scoredTime',
    'landing/matchUpStatus',
  ]);
  expect(results.every((x) => !x.differences.length)).toBe(true);
  expect(results[1].before.result).not.toHaveProperty('winnerMatchUpId');
  expect(results[2].before.result).toHaveProperty('winnerMatchUpId', 'landing');
  expect(call).toStrictEqual(original);
});

it('finds record differences beyond the invariant reports, including an own empty key', () => {
  const call = fixture();
  const candidate = (copy: Call) => {
    const match = source(copy);
    Object.defineProperty(match, 'winningSide', { enumerable: true });
    match.drawPositions = [1];
    match.score = { sets: [] };
    delete match.schedule?.scoredTime;
    return seen(copy);
  };
  const [check] = compareSavedDraws({ call, reference: seen, candidate });
  expect(check.differences.map((d) => d.kind)).toEqual(
    expect.arrayContaining(['position', 'time', 'result', 'undefined-added', 'return', 'invariant']),
  );
  expect(check.after.violations.some(({ rule }) => rule === 'undefined-key')).toBe(true);
});

it('checks a return alias, delivery order and repeated notices without sorting the actual notices', () => {
  const call = fixture();
  const variants = [...savedDrawVariants(call)].slice(0, 1);
  const probe = (notices: string[]) =>
    [
      ...compareSavedDraws({
        call,
        variants,
        reference: seen,
        candidate: (copy) => ({ record: copy.record, result: structuredClone(source(copy)), notices }),
      }),
    ][0].differences.map((d) => d.kind);
  expect(probe(['second', 'first', 'second'])).toEqual(['sharing', 'notice-order']);
  expect(probe(['first', 'second', 'first'])).toEqual(['sharing', 'notice-payload']);
  expect(probe(['first', 'second'])).toEqual(['sharing', 'notice-count']);
});

it('rejects a detached draw before either adapter plays a different record', () => {
  const call = fixture();
  call.drawDefinition = structuredClone(call.drawDefinition);
  expect(() => compareSavedDraws({ call, reference: seen, candidate: seen }).next()).toThrow(
    'draw in the stored record',
  );
});

it('accepts a custom set of edits and compares the presence of an empty field on a saved side', () => {
  const call = fixture();
  const variants = [
    {
      name: 'empty-side',
      change: (copy: Call) => {
        source(copy).sides = [{ sideNumber: 1 }];
        Object.defineProperty(source(copy).sides![0], 'lineUp', { enumerable: true });
      },
    },
  ];
  const candidate = (copy: Call) => {
    delete source(copy).sides![0].lineUp;
    return seen(copy);
  };
  const [check] = compareSavedDraws({ call, variants, reference: seen, candidate });
  expect(check.differences).toContainEqual({
    kind: 'undefined-removed',
    path: 'record.events.0.drawDefinitions.0.structures.0.matchUps.0.sides.0.lineUp',
  });
});
