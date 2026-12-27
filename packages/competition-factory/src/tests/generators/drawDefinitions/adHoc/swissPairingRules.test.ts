import { generateSwissPairings } from '@Generators/drawDefinitions/drawTypes/adHoc/swiss/swissPairing';
import { expect, it } from 'vitest';

// constants
import { COMPLETED } from '@Constants/matchUpStatusConstants';

const adHocRatings = { A: 60, B: 50, C: 40, D: 30, E: 20, F: 10 };
const won = (winner: string, loser: string, roundNumber: number): any => ({
  sides: [{ participantId: winner }, { participantId: loser }],
  matchUpId: `${roundNumber}-${winner}-${loser}`,
  matchUpStatus: COMPLETED,
  winningSide: 1,
  roundNumber,
});
const pair = (participantIds: string[], matchUps: any[] = []) => {
  const result = generateSwissPairings({ participantIds, adHocRatings, matchUps });
  return { pairs: result.participantIdPairings.map((pairing) => pairing.participantIds.join('')), result };
};

it('the first round pairs the top half by rating with the bottom half', () => {
  expect(pair(['F', 'B', 'D', 'A', 'C', 'E']).pairs).toEqual(['AD', 'BE', 'CF']);
});

it('an odd field gives its bye to the lowest rated', () => {
  const { pairs, result } = pair(['A', 'B', 'C', 'D', 'E']);
  expect(result.byeParticipantId).toBe('E');
  expect(pairs).toEqual(['AC', 'BD']);
});

it('later rounds pair players with the same score, and the lowest rated of an odd group moves down', () => {
  // A, B and C have won. C is the lowest rated of them.
  const { pairs } = pair(['A', 'B', 'C', 'D', 'E', 'F'], [won('A', 'D', 1), won('B', 'E', 1), won('C', 'F', 1)]);
  expect(pairs[0]).toBe('AB');
  expect(
    pairs
      .slice(1)
      .join('')
      .split('')
      .sort((a, b) => a.localeCompare(b)),
  ).toEqual(['C', 'D', 'E', 'F']);
  expect(pairs).not.toContain('CF');
});

it('a later bye goes to the lowest rated of those with the fewest points', () => {
  const { result } = pair(['A', 'B', 'C', 'D', 'E'], [won('A', 'C', 1), won('B', 'D', 1), won('E', 'D', 2)]);
  expect(['C', 'D']).toContain(result.byeParticipantId);
  expect(result.participantIdPairings.flatMap((pairing) => pairing.participantIds)).not.toContain(
    result.byeParticipantId,
  );
});

it('players who have met are paired again only when nobody else is left', () => {
  const { pairs } = pair(['A', 'B'], [won('A', 'B', 1)]);
  expect(pairs).toHaveLength(1);
  expect(pairs[0].split('').sort((a, b) => a.localeCompare(b))).toEqual(['A', 'B']);

  // everyone has one win and one loss, so all four are in one group
  const { pairs: fresh } = pair(
    ['A', 'B', 'C', 'D'],
    [won('A', 'C', 1), won('D', 'B', 1), won('B', 'A', 2), won('C', 'D', 2)],
  );
  const met = ['AC', 'BD', 'AB', 'CD'];
  const again = fresh.filter((ids) =>
    met.includes(
      ids
        .split('')
        .sort((a, b) => a.localeCompare(b))
        .join(''),
    ),
  );
  expect(again).toHaveLength(0);
});
