import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { at, drawId, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { afterEach, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { BYE, CANCELLED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

// Side two has already won. Side one either passed a BYE
// or won a match. Only a first loss can send someone down the loser link.
//
// First side   | first side loses          | second side loses
// passed a BYE | named loser in position 1 | BYE, opponent advances
// already won  | BYE in position 1         | same BYE
// A line cannot decide an open dual when one team is missing.
const kinds = [
  { eventType: SINGLES, lines: false },
  { eventType: DOUBLES, lines: false },
  { eventType: TEAM, lines: false },
  { eventType: TEAM, lines: true },
];

for (const kind of kinds) {
  for (const named of [false, true]) {
    for (const beside of [false, true]) {
      const profile = { drawType: FIRST_MATCH_LOSER_CONSOLATION, ...kind, named, byes: beside ? [2] : [] };
      const label = [
        kind.eventType,
        kind.lines ? 'lines' : 'direct',
        named ? 'named' : 'open',
        beside ? 'BYE' : 'win',
      ].join(' ');

      if (kind.lines && !named) {
        it(`${label} needs both teams for the first played line`, () => {
          start(profile);
          const first = stored(main(1, beside ? 2 : 1));
          const matchUpId = defined(first.tieMatchUps?.[0]).matchUpId;
          const prepared = structuredClone(storedRecord());
          const call = playCall({ prepared, params: { drawId, matchUpId, outcome: played(beside ? 2 : 1) } });
          expect(call.result.error).toStrictEqual(MISSING_ASSIGNMENTS);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
        });
        continue;
      }

      it(`${label} leaves the first-loss BYE when the winner changes`, () => {
        function opening() {
          const { score, put } = start(profile);
          if (!beside) score(main(1), 1);
          if (kind.lines) score(main(1, 2), 2);
          else put(main(1, 2), { winningSide: 2 });
          return score;
        }
        const receiver = () => stored(at('Consolation', 2).matchUpId);
        const final = () => stored(at('Consolation', 3).matchUpId);

        const score = opening();
        score(main(2), 2);
        const before = read();
        expect(receiver().matchUpStatus === BYE).toBe(!beside);
        score(main(2), 1, { allowChangePropagation: true });
        const after = read();
        const result = receiver();
        const onward = final().drawPositions;

        const first = opening();
        first(main(2), 2);
        expect(before).toStrictEqual(read());
        const fresh = opening();
        fresh(main(2), 1);
        expect(receiver().matchUpStatus).toBe(BYE);
        expect(result.matchUpStatus).toBe(BYE);
        expect(result).not.toHaveProperty('winningSide');
        expect(result).not.toHaveProperty('score');
        expect(result).not.toHaveProperty('sideExitProvenance');
        if (beside) expect(onward).toEqual([4]);
        expect(after).toStrictEqual(read());
      });
    }
  }
}

// An unassigned opposite position earned through a BYE can advance too.
// For a call-off preserve the existing answer (as dev, not judged).
for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  it.each([
    [TO_BE_PLAYED, BYE],
    [CANCELLED, TO_BE_PLAYED],
  ])(`${eventType} exchanges the loser with the linked match %s, leaving %s`, (status, expected) => {
    const profile = {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      byes: [2],
      keep: (position: number) => position === 1,
      eventType,
    };
    const { score, put } = start(profile);
    put(main(1, 2), { winningSide: 2 });
    score(main(2), 2);
    const target = at('Consolation', 2).matchUpId;
    if (status === CANCELLED) put(target, { matchUpStatus: status });
    expect(stored(target).matchUpStatus).toBe(status);
    score(main(2), 1, { allowChangePropagation: true });
    expect(stored(target).matchUpStatus).toBe(expected);
    expect(stored(target)).not.toHaveProperty('winningSide');
    const final = stored(at('Consolation', 3).matchUpId);
    if (status === CANCELLED) {
      expect(final.drawPositions).toEqual([]);
      return;
    }
    const actual = read();
    const fresh = start(profile);
    fresh.put(main(1, 2), { winningSide: 2 });
    fresh.score(main(2), 1);
    expect(stored(at('Consolation', 3).matchUpId).drawPositions).toEqual([4]);
    expect(actual).toStrictEqual(read());
  });
}
