import { describeOutcome } from '@Query/outcomeAccount/describeOutcome';
import { outcomeAccount } from '@Query/outcomeAccount/outcomeAccount';
import { expect, it } from 'vitest';

// constants and types
import { BYE, COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpState, OutcomeSnapshot } from '@Query/outcomeAccount/outcomeAccountTypes';

const request = { matchUpId: 'source' };
const open: MatchUpState = {
  ...request,
  structureId: 'main',
  roundNumber: 1,
  matchUpStatus: TO_BE_PLAYED,
  sides: [
    { sideNumber: 1, participantId: 'a' },
    { sideNumber: 2, participantId: 'b' },
  ],
};

function account(before: OutcomeSnapshot, after: OutcomeSnapshot) {
  const result = outcomeAccount({ before, after, request });
  const text = describeOutcome({ outcomeAccount: result }).statements?.map((s) => s.text);
  return { events: result.events, text };
}

// The loser's position becomes a BYE beside a standing BYE. Only the
// newly placed BYE and the one it sends forward should be reported.
function reservation(closed: boolean): OutcomeSnapshot {
  const source: MatchUpState = {
    ...open,
    loserMatchUpId: 'relay',
    matchUpStatus: closed ? DOUBLE_WALKOVER : TO_BE_PLAYED,
  };
  const relay: MatchUpState = {
    matchUpId: 'relay',
    structureId: 'consolation',
    roundNumber: 1,
    matchUpStatus: BYE,
    sides: [
      { sideNumber: 1, bye: closed },
      { sideNumber: 2, bye: true },
    ],
    winnerMatchUpId: 'next',
  };
  const next: MatchUpState = {
    matchUpId: 'next',
    structureId: 'consolation',
    roundNumber: 2,
    matchUpStatus: closed ? BYE : TO_BE_PLAYED,
    sides: [{ sideNumber: 1, bye: closed }, { sideNumber: 2 }],
  };
  return { matchUps: { source, relay, next }, groups: {}, teamOf: {} };
}

it('traces a pair of BYEs to the double exit and the other BYE to their meeting', () => {
  const { events, text } = account(reservation(false), reservation(true));
  const [entered, placed, passed] = events;
  expect(events).toHaveLength(3);
  expect(entered).toMatchObject({ type: 'resultEntered', cause: { kind: 'request' } });
  expect(placed).toMatchObject({
    type: 'byePlaced',
    link: 'loser',
    sideNumber: 1,
    place: { matchUpId: 'relay' },
    cause: { kind: 'event', eventId: entered.id, rule: 'exit' },
  });
  expect(passed).toMatchObject({
    type: 'byePlaced',
    place: { matchUpId: 'next' },
    cause: { kind: 'event', eventId: placed.id, rule: 'bye' },
  });
  expect(text?.[2]).toContain('With only a BYE to come');
});

it('traces each removed BYE to its immediate cause on clear', () => {
  const { events, text } = account(reservation(true), reservation(false));
  const [cleared, removed, withdrawn] = events;
  expect(events).toHaveLength(3);
  expect(cleared.type).toBe('resultCleared');
  expect(removed).toMatchObject({
    type: 'byeRemoved',
    place: { matchUpId: 'relay' },
    sideNumber: 1,
    cause: { kind: 'event', eventId: cleared.id, rule: 'withdrawal' },
  });
  expect(withdrawn).toMatchObject({
    type: 'byeRemoved',
    place: { matchUpId: 'next' },
    cause: { kind: 'event', eventId: removed.id, rule: 'withdrawal' },
  });
  expect(text?.filter((line) => line.startsWith('The BYE in ') && line.endsWith('was removed.'))).toHaveLength(2);
});

it('explains the withdrawal of a qualifier when the deciding group match reopens', () => {
  const source = { ...open, structureId: 'group', winnerMatchUpId: 'mainDraw' };
  const mainDraw = { ...open, matchUpId: 'mainDraw', sides: [{ sideNumber: 1, qualifier: true }, { sideNumber: 2 }] };
  const group = { structureId: 'group', structureName: 'Qualifying group', standing: [] };
  const { events, text } = account(
    {
      matchUps: {
        source: { ...source, matchUpStatus: COMPLETED, winningSide: 1 },
        mainDraw: { ...mainDraw, sides: [{ sideNumber: 1, participantId: 'a' }, { sideNumber: 2 }] },
      },
      groups: { group: { ...group, complete: true } },
      teamOf: {},
    },
    { matchUps: { source, mainDraw }, groups: { group: { ...group, complete: false } }, teamOf: {} },
  );
  const [cleared, removed, reopened] = events;
  expect(cleared.type).toBe('resultCleared');
  expect(removed).toMatchObject({
    type: 'participantRemoved',
    participantId: 'a',
    cause: { kind: 'event', eventId: cleared.id, rule: 'withdrawal' },
  });
  expect(reopened).toMatchObject({
    type: 'groupReopened',
    cause: { kind: 'event', eventId: cleared.id, rule: 'group' },
  });
  expect(text).toContain('Qualifying group is no longer complete.');
});
