import { describeOutcome } from '@Query/outcomeAccount/describeOutcome';
import { outcomeAccount } from '@Query/outcomeAccount/outcomeAccount';
import { expect, it } from 'vitest';

// constants and types
import type { MatchUpState, OutcomeSnapshot } from '@Query/outcomeAccount/outcomeAccountTypes';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

const matchUpId = 'final';
function reading(result: Partial<MatchUpState>): OutcomeSnapshot {
  const match = {
    matchUpId,
    structureName: 'Main',
    structureId: 'main',
    roundName: 'Final',
    sides: [{ sideNumber: 1, participantId: 'a' }, { sideNumber: 2 }],
    ...result,
  };
  return { matchUps: { [matchUpId]: match }, groups: {}, teamOf: {} };
}

const standing = reading({ matchUpStatus: WALKOVER, winningSide: 1 });
function decision(before: OutcomeSnapshot, after: OutcomeSnapshot) {
  const account = outcomeAccount({ before, after, request: { matchUpId } });
  const event = account.events.find((e) => e.type === 'resultChanged' || e.type === 'resultEntered');
  const text = describeOutcome({ outcomeAccount: account }).statements?.find((s) => s.eventId === event?.id)?.text;
  return { event, text };
}

it('credits the former winner even when someone else now occupies the same side', () => {
  const after = reading({
    matchUpStatus: DEFAULTED,
    winningSide: 1,
    sides: [{ sideNumber: 1, participantId: 'b' }, { sideNumber: 2 }],
  });
  const { event, text } = decision(standing, after);
  expect(event).toMatchObject({ winnerId: 'b', previousWinnerId: 'a' });
  expect(text).toContain('Participant B had won by walkover');
});

it('says that the award was withdrawn when a walkover becomes pending', () => {
  const { text } = decision(standing, reading({ matchUpStatus: WALKOVER }));
  expect(text).toContain('a walkover with no winner');
  expect(text).toContain('Participant A had won by walkover');
});

it('names both rulings when the same participant keeps the award', () => {
  const { text } = decision(standing, reading({ matchUpStatus: DEFAULTED, winningSide: 1 }));
  expect(text).toContain('Participant A wins by default');
  expect(text).toContain('Participant A had won by walkover');
});

it.each([reading({ matchUpStatus: TO_BE_PLAYED }), standing])(
  'identifies a winning side without an assigned participant',
  (before) => {
    const { text } = decision(before, reading({ matchUpStatus: WALKOVER, winningSide: 2 }));
    expect(text).toContain('side 2 is recorded as the winner by walkover');
    expect(text).toContain('no participant is assigned to that side');
    expect(text).not.toContain('no participant won');
  },
);

it('identifies a reserved qualifier instead of implying a missing player', () => {
  const after = reading({
    matchUpStatus: DEFAULTED,
    winningSide: 2,
    sides: [
      { sideNumber: 1, participantId: 'a' },
      { sideNumber: 2, qualifier: true },
    ],
  });
  const { text } = decision(standing, after);
  expect(text).toContain('side 2, reserved for a qualifier, is recorded as the winner by default');
});
