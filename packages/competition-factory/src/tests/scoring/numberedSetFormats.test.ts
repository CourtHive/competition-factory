import { keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';
import { parseScoreString } from '@Scoring/parse/parseScoreStringTool';
import { getFormatDescription } from '@Helpers/matchUpFormatCode/formatUtilities';
import { ScoringEngine } from '@Scoring/engine/ScoringEngine';
import { matchUpConfigFor, retainScoreForFormat } from '../../scoreEntryState';
import { isValidMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { stringify } from '@Helpers/matchUpFormatCode/stringify';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { validateMatchUpScore, validateSetScore } from '@Scoring/analysis/validateMatchUpScore';
import { expect, it } from 'vitest';

const mixed = 'SET3-S:6/TB7-S2:T20/TB7-F:TB10';
const valid = (matchUpFormat: string) => isValidMatchUpFormat({ matchUpFormat });

it('round trips sparse one-based overrides and canonicalizes aliases', () => {
  const code = 'SET5-S:6/TB7-S2:TB5-S4:4/TB7-S5:TB10';
  const canonical = code.replace('S5:', 'F:');
  const parsed = parse(code)!;
  expect(Object.keys(parsed.numberedSetFormats!)).toEqual(['2', '4']);
  expect(parsed.finalSetFormat).toEqual({ tiebreakSet: { tiebreakTo: 10 } });
  expect(stringify(parsed)).toBe(canonical);
  expect(parse(canonical)).toEqual(parsed);
  expect(valid(code)).toBe(true);
  expect(parse(code + '-F:TB10')).toEqual(parsed);
  expect(parse(code.replace('S2:TB5', 'S2:6/TB7@6'))?.numberedSetFormats).toEqual({ 4: parsed.numberedSetFormats![4] });
  expect(stringify(parse(mixed))).toBe(mixed);
});

it.each([
  'SET3-S:6/TB7-S1:TB7',
  'SET3-S:6/TB7-S02:TB7',
  'SET3-S:6/TB7-S4:TB7',
  'SET3-S:6-S2:TB7-S2:TB9',
  'SET5-S:6-S4:TB7-S2:TB7',
  'SET5-S:6-S5:TB7-F:6',
  'SET3-S:6-G:TN-S2:TB7',
  'SET3-S:6-S2:',
  'SET3-S:6-S2:TB7junk',
  'SET2-S:6-S2:TB7',
  'SET3X-S:6-S2:TB7',
  'SET3A-S:6-S2:TB7',
  'HAL3-S:6-S2:TB7',
  'SET3-S:T20-S2:6',
  'SET3-S:6-S2:T20',
  'SET3-S:6-S2:T20P',
  'SET3-S:T20P-S2:6/TB7-F:TB1',
  'SET3-S:6-S2:TB7-F:T20P',
  'SET3-S:6-S2:O3',
  'SET3-S:6-S2:P32',
  'SET3-S:6-S2:TB7-M:T60',
  'SET3-S:6-S2:TB7-F:T10',
])('rejects %s', (code) => {
  expect(parse(code)).toBeUndefined();
  expect(valid(code)).toBe(false);
});

it.each(['SET3-S:T20P/TB1-S2:6/TB7-F:TB1', 'SET3-S:6/TB7-S2:T20P/TB7-F:TB10'])(
  'accepts and round trips %s with points counted at time',
  (code) => {
    expect(valid(code)).toBe(true);
    expect(stringify(parse(code))).toBe(code);
  },
);

it('applies new-use restrictions to each override', () => {
  const code = 'SET5-S:6-S2:6/TB7@2';
  expect(parse(code)).toBeDefined();
  expect(valid(code)).toBe(false);
});

it('uses the set position when validating a saved score, including sets without numbers', () => {
  const first = { side1Score: 6, side2Score: 4, winningSide: 1 };
  const second = { side1Score: 4, side2Score: 3, winningSide: 1 };
  expect(validateMatchUpScore([first, second], mixed, 'COMPLETED').isValid).toBe(true);
  expect(validateSetScore({ ...second, setNumber: 1 }, mixed).isValid).toBe(false);
  expect(validateSetScore({ ...second, setNumber: 2 }, mixed).isValid).toBe(true);
  expect(validateSetScore(second, mixed).isValid).toBe(false);
});

it('rejects conflicting and out-of-range overrides supplied as an object', () => {
  const parsed = parse(mixed)!;
  const segment = parsed.numberedSetFormats![2];
  expect(stringify({ ...parsed, numberedSetFormats: { 3: segment } })).toBeUndefined();
  expect(stringify({ ...parsed, numberedSetFormats: { 4: segment } })).toBeUndefined();
  expect(stringify({ ...parsed, numberedSetFormats: { '02': segment } })).toBeUndefined();
  expect(stringify({ ...parsed, exactly: 3 })).toBeUndefined();
  expect(stringify({ ...parse('T20'), numberedSetFormats: { 2: segment } })).toBeUndefined();
  expect(stringify({ ...parsed, numberedSetFormats: { 3: parsed.finalSetFormat, 2: segment } })).toBe(mixed);
  expect(parse(mixed)).toEqual(parsed);
});

it('uses the same numbered rules for free-score parsing and format corrections', () => {
  const sets = parseScoreString('6-4 3-4(0) [10-8]', { matchUpFormat: mixed, strict: true });
  expect(sets).toMatchObject([
    { winningSide: 1 },
    { winningSide: 2, side1TiebreakScore: 0, side2TiebreakScore: 7 },
    { winningSide: 1, side1TiebreakScore: 10 },
  ]);
  if (!Array.isArray(sets)) throw new Error('Expected a parsed score');
  const previous = structuredClone(sets);
  const retained = retainScoreForFormat({ sets, previousMatchUpFormat: mixed, matchUpFormat: 'SET3-S:6/TB7-F:TB10' });
  expect(retained.sets).toEqual(sets.slice(0, 1));
  expect(retained.discarded).toEqual(sets.slice(1));
  expect(sets).toEqual(previous);
});

it('preserves match-level game rules with a numbered segment', () => {
  const code = mixed.replace('-F:', '-G:3C-F:');
  expect(stringify(matchUpConfigFor(code))).toBe(code);
  expect(getFormatDescription(code)).toContain('set 2 T20/TB7');
  const engine = new ScoringEngine({ matchUpFormat: code });
  engine.addSet({ side1Score: 6, side2Score: 4 });
  for (let i = 0; i < 3; i++) engine.addPoint({ winner: 0 });
  expect(engine.getState().score.sets[1].side1Score).toBe(1);
});

it('directs timed mixed formats to the score dialog before keyed entry changes the score', () => {
  const sets = [{ setNumber: 1, side1Score: 6, side2Score: 4, winningSide: 1 }];
  expect(keyValueScore({ matchUpFormat: mixed, sets, value: '3' })).toMatchObject({
    updated: false,
    info: expect.stringContaining('score dialog'),
  });
  expect(sets).toHaveLength(1);
});

it('refuses to score a malformed numbered format as ordinary tennis', () => {
  const code = 'SET3-S:6-S2:T20';
  const sets = [{ setNumber: 1, side1Score: 6, side2Score: 4, winningSide: 1 }];
  expect(validateMatchUpScore(sets, code).isValid).toBe(false);
  expect(validateSetScore(sets[0], code).isValid).toBe(false);
  expect(keyValueScore({ matchUpFormat: code, sets, value: '3' })).toMatchObject({
    updated: false,
    info: 'Invalid numbered set format',
  });
});
