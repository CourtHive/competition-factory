import {
  clear,
  drawId,
  enter,
  generateTeams,
  lines,
  loserGoesTo,
  matches,
  played,
  players,
  standing,
  win,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPASS, OLYMPIC, PLAYOFF, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  PROPAGATED_EXITS_DOWNSTREAM,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const draws = [
  ...[COMPASS, OLYMPIC, PLAYOFF].map((drawType) => ({ drawType, drawSize: 16, participantsCount: 13, position: 3 })),
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8, position: 1 },
];

function start({ position, ...profile }: (typeof draws)[number]) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams(profile);
  const feeder = (p: number) =>
    defined(
      matches().find(
        (m) =>
          m.roundNumber === 1 && m.roundPosition === p && m.loserMatchUpId && players(m).filter(Boolean).length === 2,
      ),
    );
  const first = feeder(position);
  const other = feeder(position + 1);
  const receiver = loserGoesTo(first);
  expect(loserGoesTo(other).matchUpId).toBe(receiver.matchUpId);
  return { first, other, receiver };
}

function remove(matchUpId: string, prepared = structuredClone(storedRecord()), outcome: object = clear) {
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect.soft(rec.mock.calls.length).toBe(0);
  expect.soft(old.mock.calls.length).toBe(0);
  return call;
}

// A placement can prepare the feeder's line-ups and empty seats one link
// further. Check those explicitly and compare every other stored field.
function state({ first, other, receiver }: ReturnType<typeof start>, bye: boolean) {
  const { record, entities } = snapshot();
  const match = (id: string) => defined(entities.get('match ' + id)).content;
  for (const feeder of [first, other]) {
    const entry = match(feeder.matchUpId);
    if ('sides' in entry) delete entry.sides;
  }
  if (!bye) {
    for (const id of [receiver.matchUpId, receiver.winnerMatchUpId]) {
      if (!id) continue;
      const entry = match(id);
      if (!('sides' in entry) || !entry.sides) continue;
      expect(entry.sides.map((side) => side.sideNumber)).toStrictEqual([1, 2]);
      for (const side of entry.sides) {
        expect(
          Object.keys(side).filter((key) => !['sideNumber', 'displaySideNumber', 'drawPosition'].includes(key)),
        ).toStrictEqual([]);
      }
      delete entry.sides;
    }
  }
  return { record, positions: standing() };
}
const situations = ['waiting', 'carry cleared', 'double cleared', 'carried', 'played', 'double'] as const;

function enterOther(
  other: ReturnType<typeof start>['other'],
  situation: (typeof situations)[number],
  award: typeof WALKOVER | typeof DEFAULTED,
  double: typeof DOUBLE_WALKOVER | typeof DOUBLE_DEFAULT,
) {
  if (situation === 'carried' || situation === 'carry cleared')
    enter(other, { matchUpStatus: award, winningSide: 1 }, { propagateExitStatus: true });
  if (situation === 'double' || situation === 'double cleared') enter(other, { matchUpStatus: double });
  if (situation === 'played') enter(other, { matchUpStatus: COMPLETED, winningSide: 1 }, { disableAutoCalc: true });
  if (situation.endsWith('cleared')) enter(other, clear);
}

for (const profile of draws) {
  for (const award of [WALKOVER, DEFAULTED] as const) {
    const double = award === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT;
    it.each(situations)(`${profile.drawType} deciding line under ${award}, other feeder %s`, (situation) => {
      const { first, other, receiver } = start(profile);
      win(first, 1);
      const winningSide = players(loserGoesTo(first)).findIndex((id) => !id) + 1;
      enter(receiver, { matchUpStatus: award, winningSide });
      enterOther(other, situation, award, double);

      const feederSides = () => [first, other].map(({ matchUpId }) => structuredClone(stored(matchUpId).sides));
      const seated = feederSides();
      const target = stored(receiver.matchUpId);
      const carried = situation === 'carried';
      const bye = situation === 'double';
      const expectedAward = carried ? double : award;
      expect(target.matchUpStatus).toBe(bye ? BYE : expectedAward);
      if (situation !== 'played') {
        const receipts = Object.values(target.sideExitProvenance ?? {});
        expect(receipts).toHaveLength(carried ? 2 : 1);
        expect(receipts).toContainEqual(
          expect.objectContaining({ sourceMatchUpId: receiver.matchUpId, matchUpStatus: award }),
        );
        if (carried)
          expect(receipts).toContainEqual(
            expect.objectContaining({ sourceMatchUpId: other.matchUpId, matchUpStatus: award }),
          );
      }
      const decisive = lines(first).slice(0, 2);
      const prepared = structuredClone(storedRecord());
      for (const line of decisive) {
        // Restore the same input for each request. The follow-up below continues
        // from the explicit clear, including when the peer holds a double exit.
        for (const outcome of [{ score: { sets: [] } }, { score: {} }, clear]) {
          const { result, notices } = remove(line.matchUpId, prepared, outcome);
          if (bye) {
            expect(result.success).toBe(true);
            expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
            expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
            continue;
          }
          expect.soft(result.success).toBeUndefined();
          if (situation === 'played' && outcome !== clear) {
            // A played receiver already refuses a score-only change as a change of winner.
            expect.soft(result.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
            expect.soft(result.context).toMatchObject({ blockingMatchUpId: receiver.matchUpId });
          } else {
            expect.soft(result.error).toStrictEqual(carried ? PROPAGATED_EXITS_DOWNSTREAM : RESULTS_DOWNSTREAM);
            expect.soft(result.context).toStrictEqual(carried ? undefined : { blockingMatchUpId: receiver.matchUpId });
          }
          expect.soft(notices.length).toBe(0);
          expect.soft(isDeepStrictEqual(storedRecord(), prepared)).toBe(true);
        }
      }

      if (situation === 'played' || carried) return;
      if (!bye) {
        expect(remove(receiver.matchUpId, prepared).result.success).toBe(true);
        expect(remove(decisive[1].matchUpId).result.success).toBe(true);
      }
      const oneLine = standing();
      expect(remove(decisive[0].matchUpId).result.success).toBe(true);
      expect(feederSides()).toStrictEqual(seated);
      const left = state({ first, other, receiver }, bye);
      const fresh = start(profile);
      if (bye) enter(fresh.other, { matchUpStatus: double });
      expect(left).toStrictEqual(state(fresh, bye));
      enter(lines(fresh.first)[0], played(1));
      expect(oneLine).toStrictEqual(standing());
    });
  }
}

// A direct manual result owns its winner. The ruling concerns a winner
// the lines supplied, so a direct clear still takes the team out.
it('keeps the manual team clear separate from a deciding line clear', () => {
  const { first, receiver } = start(draws[0]);
  enter(first, { matchUpStatus: COMPLETED, winningSide: 1 }, { disableAutoCalc: true });
  const winningSide = players(loserGoesTo(first)).findIndex((id) => !id) + 1;
  enter(receiver, { matchUpStatus: WALKOVER, winningSide });
  expect(remove(first.matchUpId).result.success).toBe(true);
  expect(stored(first.matchUpId)).not.toHaveProperty('winningSide');
});

it('lets a score correction stand when the same two lines still decide the team match', () => {
  const { first, receiver } = start(draws[0]);
  win(first, 1);
  const winningSide = players(loserGoesTo(first)).findIndex((id) => !id) + 1;
  enter(receiver, { matchUpStatus: WALKOVER, winningSide });
  const award = structuredClone(stored(receiver.matchUpId));
  enter(lines(first)[0], played(1, '6-4 6-3'));
  expect(stored(first.matchUpId).winningSide).toBe(1);
  expect(stored(receiver.matchUpId)).toStrictEqual(award);
});
