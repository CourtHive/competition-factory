import { keyValueSetScore } from '@Scoring/entry/keyValueScore/keyValueSetScore';
import { expect, it } from 'vitest';

it('produces no set from a numeric key when the set format has no setTo', () => {
  // every parseable format without setTo is routed to another helper first; this pins the helper's own contract
  const result: any = keyValueSetScore({ analysis: { setFormat: {} }, lowSide: 1, scoreString: '6-3 ', value: 4 });
  expect(result.set).toBeUndefined();
  expect(result.scoreString).toEqual('6-3 ');
});

it('still completes a set when setTo is present', () => {
  const result: any = keyValueSetScore({
    analysis: { setFormat: { setTo: 6, tiebreakAt: 6, tiebreakFormat: { tiebreakTo: 7 } } },
    scoreString: '',
    lowSide: 2,
    value: 3,
  });
  expect(result.set).toMatchObject({ side1Score: 6, side2Score: 3 });
});
