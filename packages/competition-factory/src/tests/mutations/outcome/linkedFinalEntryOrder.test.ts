import { usePreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { clear, draw, drawId, frozenInstant, snapshot } from './clearRecord';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import {
  BYE,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

function permutations(ids: string[]): string[][] {
  if (!ids.length) return [[]];
  return ids.flatMap((id) => permutations(ids.filter((other) => other !== id)).map((rest) => [id, ...rest]));
}

function orders(ids: string[]) {
  if (ids.length === 4) return permutations(ids);
  // Each opening is last once per rotation set. Include adjacent and separated double exits.
  const sequences = ['12345678', '87654321', '24531867', '67152483'];
  return sequences.flatMap((sequence) => {
    const order = [...sequence].map((digit) => ids[Number(digit) - 1]);
    return order.map((_, i) => [...order.slice(i), ...order.slice(0, i)]);
  });
}

function prepare(drawSize: number) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize, drawId }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  return defined(matchUpsOf(draw().structures?.[0]))
    .filter((m) => m.roundNumber === 1)
    .sort((a, b) => defined(a.roundPosition) - defined(b.roundPosition))
    .map((m) => m.matchUpId);
}

// The final and Decider are compared in full. Earlier matches can advance either of two
// empty BYE positions and can record a winner's arrival without a carried exit.
function state() {
  const structures = defined(snapshot().record.events?.[0]?.drawDefinitions?.[0]?.structures);
  const [main, backdraw, decider] = structures;
  const finals = defined(matchUpsOf(main));
  const lastRound = Math.max(...finals.map((m) => defined(m.roundNumber)));
  const final = defined(finals.find((m) => m.roundNumber === lastRound));
  const play = structures.map((structure) => {
    const seats = defined(positionAssignmentsOf(structure));
    const byes = new Set(seats.filter((a) => a.bye).map((a) => a.drawPosition));
    const matches = defined(matchUpsOf(structure)).map((m) => ({
      id: m.matchUpId,
      status: m.matchUpStatus,
      winner: m.winningSide,
      score: m.score,
      codes: m.sideStatusCodes,
      positions: m.drawPositions?.map((p) => (p && byes.has(p) ? 0 : p)).sort((a, b) => (a ?? 0) - (b ?? 0)),
      exits: Object.fromEntries(Object.entries(m.sideExitProvenance ?? {}).filter(([, entry]) => entry.matchUpStatus)),
    }));
    return { seats, matches };
  });
  const relays = defined(matchUpsOf(backdraw)).filter((m) => m.sideExitProvenance);
  return { final, decider, play, relays };
}

function checkFinal(
  { final, decider, relays }: ReturnType<typeof state>,
  size: number,
  source: string,
  carry: boolean,
  status: string,
  side: number,
) {
  expect(final.drawPositions).toStrictEqual([size - 1, size]);
  expect(final.matchUpStatus).toBe(carry ? status : TO_BE_PLAYED);
  expect(final.winningSide).toBe(carry ? side : undefined);
  const last = defined(matchUpsOf(decider)?.[0]);
  expect(last.matchUpStatus).toBe(carry ? DEAD_RUBBER : TO_BE_PLAYED);
  expect(last.winningSide).toBeUndefined();
  expect(defined(positionAssignmentsOf(decider)).filter((p) => p.participantId)).toHaveLength(carry ? 2 : 0);
  const rounds = size === 8 ? 4 : 6;
  expect(relays).toHaveLength(carry ? rounds : 0);
  for (const relay of relays) expect(relay.matchUpStatus).toBe(BYE);
  const entry = { sourceMatchUpId: source, matchUpStatus: status, previousMatchUpStatus: status };
  for (const m of [...relays, final]) {
    expect(Object.values(m.sideExitProvenance ?? {})).toStrictEqual(carry ? [entry] : []);
  }
}

const offered = (matchUpId: string) =>
  !!engine.matchUpActions({ drawId, matchUpId }).validActions?.some((a) => a.type === CLEAR_SCORE);

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

describe.each(['normal', 'previous'])('a late BYE crosses a winner link on the %s path', (path) => {
  beforeEach(() => {
    setClock(frozenInstant);
    if (path === 'previous') {
      usePreviousExitWriter();
      vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    }
  });

  describe.each([8, 16])('%i players', (size) => {
    describe.each([true, false])('propagateExitStatus %s', (propagateExitStatus) => {
      it.each([
        [WALKOVER, 1],
        [WALKOVER, 2],
        [DEFAULTED, 1],
        [DEFAULTED, 2],
      ] as const)(
        '%s won by side %i gives the same final in every order',
        (matchUpStatus, winningSide) => {
          const openings = prepare(size);
          const source = defined(openings.at(-1));
          const initial = structuredClone(storedRecord());
          const restore = (record: typeof initial) => {
            expect(engine.setState(structuredClone(record), false).success).toBe(true);
          };
          const write = (matchUpId: string, undo = false) => {
            const entry = matchUpId === source ? { matchUpStatus, winningSide } : { matchUpStatus: DOUBLE_WALKOVER };
            const outcome = undo ? structuredClone(clear) : entry;
            const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
            expect(result.error, matchUpId).toBeUndefined();
            expect(result.success).toBe(true);
          };
          let reference: Pick<ReturnType<typeof state>, 'final' | 'decider' | 'play'> | undefined;
          for (const order of orders(openings)) {
            restore(initial);
            for (const id of order) {
              const carriedWin = path === 'normal' && propagateExitStatus && id === source;
              const recorder = carriedWin ? vi.spyOn(recording, 'recordWholeCall').mockClear() : undefined;
              write(id);
              if (recorder) expect(recorder).not.toHaveBeenCalled();
            }
            const current = state();
            checkFinal(current, size, source, propagateExitStatus, matchUpStatus, winningSide);
            const { final, decider, play } = current;
            reference ??= { final, decider, play };
            expect({ final, decider, play }).toStrictEqual(reference);
            if (size !== 8) continue;

            // Withdraw each source separately. Nothing was entered below the first round.
            const full = structuredClone(storedRecord());
            for (const id of [source, openings[0]]) {
              restore(initial);
              for (const other of order) if (other !== id) write(other);
              const omitted = state();
              restore(full);
              expect(offered(id)).toBe(true);
              const record = path === 'normal' ? vi.spyOn(recording, 'recordWholeCall').mockClear() : undefined;
              write(id, true);
              if (record) expect(record).not.toHaveBeenCalled();
              expect(state().play).toStrictEqual(omitted.play);
              write(id);
              const reentered = state();
              expect(reentered.play).toStrictEqual(reference.play);
              expect(reentered.final).toStrictEqual(reference.final);
              expect(reentered.decider).toStrictEqual(reference.decider);
            }
          }
        },
        60000,
      );
    });
  });
});
